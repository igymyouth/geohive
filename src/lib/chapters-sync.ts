import { fetchFirestoreCollection } from "./firestore";
import { normalizeChapterCode } from "./validation";
import {
  buildDeterministicMemberId,
  buildUniqueMemberSlug,
  findMatchingUserIdForMember,
} from "./members";

export function flagToIso2(flag: string | undefined): string | null {
  if (!flag) return null;
  const chars = Array.from(flag.trim());
  if (chars.length < 2) return null;
  const c1 = chars[0].codePointAt(0) ?? 0;
  const c2 = chars[1].codePointAt(0) ?? 0;
  if (c1 >= 0x1f1e6 && c1 <= 0x1f1ff && c2 >= 0x1f1e6 && c2 <= 0x1f1ff) {
    return (
      String.fromCharCode(65 + (c1 - 0x1f1e6)) + String.fromCharCode(65 + (c2 - 0x1f1e6))
    ).toLowerCase();
  }
  return null;
}

export async function syncChaptersFromFirestore(params: {
  db: D1Database;
  serviceAccountJson: string;
  actorUserId?: string | null;
}): Promise<{
  chaptersImported: number;
  membersCreated: number;
  membersUpdated: number;
  usersCorrelated: number;
}> {
  const docs = await fetchFirestoreCollection(params.serviceAccountJson, "Chapters");

  const existingMembersRes = await params.db
    .prepare("SELECT id, chapter_code, full_name, slug, user_id, bio FROM chapter_members")
    .all<{
      id: string;
      chapter_code: string;
      full_name: string;
      slug: string | null;
      user_id: string | null;
      bio: string;
    }>();

  const existingRows = existingMembersRes.results ?? [];
  const takenIds = new Set<string>(existingRows.map((r) => r.id));
  const takenSlugs = new Set<string>(
    existingRows.map((r) => (r.slug || "").trim()).filter(Boolean),
  );
  const byChapterAndName = new Map<string, (typeof existingRows)[number]>();
  for (const r of existingRows) {
    byChapterAndName.set(`${r.chapter_code.toLowerCase()}::${r.full_name.trim().toLowerCase()}`, r);
  }

  let chaptersImported = 0;
  let membersCreated = 0;
  let membersUpdated = 0;
  let usersCorrelated = 0;
  // Writes are planned against the pre-sync snapshot, then applied via
  // D1 batch at the end in 250-statement chunks (atomic per chunk; a failure
  // in a later chunk leaves earlier chunks committed — re-running the import
  // is idempotent and converges).
  const statements: D1PreparedStatement[] = [];

  for (const doc of docs) {
    const data = doc.data || {};
    const code =
      normalizeChapterCode(typeof data.code === "string" ? data.code : null) ||
      flagToIso2(typeof data.flag === "string" ? data.flag : undefined);
    const name = typeof data.name === "string" ? data.name.trim() : doc.id;
    if (!code || !name) continue;

    statements.push(
      params.db
        .prepare(
          `INSERT INTO chapters (code, name, flag, lat, lng, published, updated_by)
           VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6)
           ON CONFLICT(code) DO UPDATE SET
             name = excluded.name,
             flag = excluded.flag,
             lat = excluded.lat,
             lng = excluded.lng,
             updated_by = excluded.updated_by,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
        )
        .bind(
          code,
          name,
          typeof data.flag === "string" ? data.flag : "",
          typeof data.lat === "number" ? data.lat : null,
          typeof data.lng === "number" ? data.lng : null,
          params.actorUserId ?? null,
        ),
    );
    chaptersImported += 1;

    const rawMembers = Array.isArray(data.memberList) ? data.memberList : [];
    for (let i = 0; i < rawMembers.length; i++) {
      const m = rawMembers[i];
      const fullName =
        typeof m === "string"
          ? m.trim()
          : m && typeof m === "object" && "name" in m
            ? String((m as { name: unknown }).name || "").trim()
            : "";
      if (!fullName) continue;

      const bioFromSheet =
        m && typeof m === "object" && "bio" in m
          ? String((m as { bio?: unknown }).bio || "").trim()
          : "";

      const lookupKey = `${code.toLowerCase()}::${fullName.toLowerCase()}`;
      const existing = byChapterAndName.get(lookupKey);

      if (existing) {
        const nextSlug = existing.slug?.trim() || buildUniqueMemberSlug(code, fullName, takenSlugs);
        const correlatedUserId =
          existing.user_id ||
          (await findMatchingUserIdForMember(params.db, { fullName, chapterCode: code }));

        if (!existing.user_id && correlatedUserId) usersCorrelated += 1;

        statements.push(
          params.db
            .prepare(
              `UPDATE chapter_members
               SET sort_order = ?1,
                   slug = ?2,
                   user_id = COALESCE(user_id, ?3),
                   bio = CASE WHEN bio = '' AND ?4 != '' THEN ?4 ELSE bio END,
                   updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
               WHERE id = ?5`,
            )
            .bind(i, nextSlug, correlatedUserId, bioFromSheet, existing.id),
        );
        membersUpdated += 1;
      } else {
        const slug = buildUniqueMemberSlug(code, fullName, takenSlugs);
        const mid = buildDeterministicMemberId(slug, takenIds);
        const correlatedUserId = await findMatchingUserIdForMember(params.db, {
          fullName,
          chapterCode: code,
        });
        if (correlatedUserId) usersCorrelated += 1;

        statements.push(
          params.db
            .prepare(
              `INSERT INTO chapter_members (
                 id, chapter_code, full_name, role_title, bio, slug, user_id, sort_order, published, updated_by
               ) VALUES (?1, ?2, ?3, 'Youth Leader', ?4, ?5, ?6, ?7, 1, ?8)`,
            )
            .bind(
              mid,
              code,
              fullName,
              bioFromSheet,
              slug,
              correlatedUserId,
              i,
              params.actorUserId ?? null,
            ),
        );

        byChapterAndName.set(lookupKey, {
          id: mid,
          chapter_code: code,
          full_name: fullName,
          slug,
          user_id: correlatedUserId,
          bio: bioFromSheet,
        });
        membersCreated += 1;
      }
    }
  }

  for (let i = 0; i < statements.length; i += 250) {
    await params.db.batch(statements.slice(i, i + 250));
  }

  return { chaptersImported, membersCreated, membersUpdated, usersCorrelated };
}
