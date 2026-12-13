import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { verifyTurnstileToken } from "../../../../lib/turnstile";
import { isValidEmail, escapeHtml, formatEventDateRange } from "../../../../lib/validation";
import { createTicketToken } from "../../../../lib/tickets";
import { sendEmail } from "../../../../lib/email";
import { writeAuditLog } from "../../../../lib/audit";
import type { EventRecord, RegistrationRecord } from "../../../../lib/types";

export const prerender = false;

export const POST: APIRoute = async ({ params, request, url }) => {
  const slug = params.slug?.trim();
  if (!slug) {
    return Response.json({ error: "Event slug is required" }, { status: 400 });
  }

  const env = await getRuntimeEnv();
  const body = (await request.json().catch(() => ({}))) as {
    fullName?: string;
    email?: string;
    countryOrCity?: string;
    affiliation?: string;
    notes?: string;
    consentAccepted?: boolean;
    turnstileToken?: string;
  };

  const fullName = String(body.fullName ?? "").trim();
  const email = String(body.email ?? "").trim().toLowerCase();
  const countryOrCity = String(body.countryOrCity ?? "").trim().slice(0, 120);
  const affiliation = String(body.affiliation ?? "").trim().slice(0, 160);
  const notes = String(body.notes ?? "").trim().slice(0, 600);

  if (fullName.length < 2 || fullName.length > 120) {
    return Response.json({ error: "Please enter your full name (2–120 characters)." }, { status: 400 });
  }
  if (body.consentAccepted !== true) {
    return Response.json(
      { error: "Please accept the Privacy Policy, Terms of Use, and minor/guardian notice to register." },
      { status: 400 },
    );
  }
  if (!isValidEmail(email)) {
    return Response.json({ error: "Please enter a valid email address." }, { status: 400 });
  }

  const ip = request.headers.get("cf-connecting-ip");
  const turnstile = await verifyTurnstileToken(env, body.turnstileToken, ip);
  if (!turnstile.ok) {
    return Response.json({ error: turnstile.error || "Bot check failed" }, { status: 403 });
  }

  const event = await env.DB.prepare("SELECT * FROM events WHERE slug = ?1 AND published = 1")
    .bind(slug)
    .first<EventRecord>();
  if (!event) {
    return Response.json({ error: "Event not found or not published." }, { status: 404 });
  }
  if (event.registration_required === 0) {
    return Response.json({ error: "Registration is not required for this event." }, { status: 400 });
  }
  if (event.registration_mode === "closed" || event.registration_mode === "external") {
    return Response.json({ error: "Registration is closed on GeoHive for this event." }, { status: 400 });
  }

  const existing = await env.DB.prepare(
    "SELECT id, status, ticket_code FROM registrations WHERE event_id = ?1 AND email = ?2",
  )
    .bind(event.id, email)
    .first<Pick<RegistrationRecord, "id" | "status" | "ticket_code">>();

  if (existing && existing.status !== "cancelled") {
    // Never disclose the existing ticket code: the caller has not proven
    // ownership of the registered email address.
    return Response.json(
      { error: "This email is already registered for this event." },
      { status: 409 },
    );
  }

  // Reserve capacity atomically when mode is open
  let regStatus: RegistrationRecord["status"] = "confirmed";
  let seatReserved = false;
  if (event.registration_mode === "approval") {
    regStatus = "pending";
  } else {
    const capUpdate = await env.DB.prepare(
      `UPDATE events
       SET registered_count = registered_count + 1,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?1 AND (capacity IS NULL OR registered_count < capacity)`,
    )
      .bind(event.id)
      .run();

    if ((capUpdate.meta?.changes ?? 0) === 0) {
      regStatus = "waitlisted";
    } else {
      seatReserved = true;
    }
  }

  const releaseSeat = async () => {
    if (!seatReserved) return;
    seatReserved = false;
    await env.DB.prepare(
      `UPDATE events
       SET registered_count = MAX(0, registered_count - 1),
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?1`,
    )
      .bind(event.id)
      .run();
  };

  const regId = existing?.id || `reg_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const generateTicketCode = () =>
    `GH-${crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
  let ticketCode = existing?.ticket_code || generateTicketCode();

  if (existing) {
    await env.DB.prepare(
      `UPDATE registrations
       SET full_name = ?1, country_or_city = ?2, affiliation = ?3, notes = ?4,
           status = ?5, email_delivery_status = 'pending',
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?6`,
    )
      .bind(fullName, countryOrCity, affiliation, notes, regStatus, regId)
      .run();
  } else {
    const insertRegistration = async (code: string) =>
      env.DB.prepare(
        `INSERT INTO registrations (
           id, event_id, full_name, email, country_or_city, affiliation, notes, status, ticket_code
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
      )
        .bind(regId, event.id, fullName, email, countryOrCity, affiliation, notes, regStatus, code)
        .run();
    try {
      await insertRegistration(ticketCode);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes("unique")) throw err;
      if (msg.toLowerCase().includes("ticket_code")) {
        // 32-bit ticket-code collision: regenerate once.
        ticketCode = generateTicketCode();
        try {
          await insertRegistration(ticketCode);
        } catch (retryErr) {
          const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
          if (!retryMsg.toLowerCase().includes("unique")) throw retryErr;
          await releaseSeat();
          return Response.json(
            { error: "This email is already registered for this event." },
            { status: 409 },
          );
        }
      } else {
        // Concurrent duplicate email won the insert race: give the seat back.
        await releaseSeat();
        return Response.json(
          { error: "This email is already registered for this event." },
          { status: 409 },
        );
      }
    }
  }

  // Generate signed event pass URL if signing secret is present
  let passUrl = `${url.origin}/events/${encodeURIComponent(event.slug)}`;
  if (env.TICKET_SIGNING_SECRET && env.TICKET_SIGNING_SECRET.length >= 16) {
    const token = await createTicketToken(
      { regId, eventId: event.id, ticketCode },
      env.TICKET_SIGNING_SECRET,
    );
    passUrl = `${url.origin}/events/${encodeURIComponent(event.slug)}/pass?t=${encodeURIComponent(token)}`;
  }

  const when = formatEventDateRange(event.starts_at, event.ends_at, event.timezone);
  const statusLabel =
    regStatus === "confirmed"
      ? "Confirmed"
      : regStatus === "waitlisted"
        ? "Waitlisted"
        : "Pending Coordinator Review";

  const emailRes = await sendEmail(
    env,
    {
      to: email,
      toName: fullName,
      category: "events",
      subject: `${statusLabel}: ${event.title}`,
      text: [
        `Hi ${fullName},`,
        "",
        `Your registration status for "${event.title}" is: ${statusLabel}.`,
        `When: ${when}`,
        `Where: ${event.location_text}`,
        `Ticket Code: ${ticketCode}`,
        `View / Manage or Cancel Pass: ${passUrl}`,
        "",
        "— International Geoscience Youth Movement (I-GYM) · Supported by IGEO",
        `Privacy Policy: ${url.origin}/privacy · Contact: igymyouth@gmail.com`,
      ].join("\n"),
      html: `
        <div style="font-family: Figtree, Arial, sans-serif; color: #2B1D12; max-width: 560px; margin: 0 auto; padding: 24px; background: #FFFBF3; border: 1px solid #D8BE9C;">
          <p style="font-family: monospace; font-size: 12px; letter-spacing: 0.1em; color: #B04E17; text-transform: uppercase;">I-GYM GeoHive · Event Registration</p>
          <h2 style="margin: 8px 0 12px; font-weight: 600;">${escapeHtml(event.title)}</h2>
          <p>Hi ${escapeHtml(fullName)},</p>
          <p>Your registration status is: <strong>${escapeHtml(statusLabel)}</strong>.</p>
          <p><strong>When:</strong> ${escapeHtml(when)}<br/>
             <strong>Where:</strong> ${escapeHtml(event.location_text)}<br/>
             <strong>Ticket Code:</strong> <code>${escapeHtml(ticketCode)}</code></p>
          <p style="margin: 20px 0;">
            <a href="${escapeHtml(passUrl)}" style="display: inline-block; padding: 10px 18px; background: #B04E17; color: #fff; text-decoration: none; font-weight: 600;">Open / Manage Event Pass</a>
          </p>
          <p style="font-size: 13px; color: #5F4A38;">
            International Geoscience Youth Movement (I-GYM) · Supported by IGEO.<br/>
            You can cancel your registration anytime via your event pass link. Questions or privacy requests? Write to
            <a href="mailto:igymyouth@gmail.com" style="color: #B04E17;">igymyouth@gmail.com</a> ·
            <a href="${escapeHtml(url.origin)}/privacy" style="color: #B04E17;">Privacy Policy</a>.
          </p>
        </div>
      `,
    },
    "transactional",
    { relatedType: "registration", relatedId: regId },
  );

  await env.DB.prepare(
    `UPDATE registrations
     SET email_delivery_status = ?1,
         email_provider_used = ?2,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?3`,
  )
    .bind(emailRes.ok ? "sent" : "failed", emailRes.provider, regId)
    .run();

  await writeAuditLog(env, {
    actorId: null,
    actorEmail: email,
    action: "registration.created",
    targetType: "registration",
    targetId: regId,
    metadata: { eventSlug: event.slug, status: regStatus, emailSent: emailRes.ok, consentAccepted: true },
  });

  // Never return the signed pass URL or ticket code in the HTTP response:
  // the caller has only typed an email address, not proven ownership of
  // it. The pass link is delivered solely to that inbox by email above.
  return Response.json(
    {
      ok: true,
      registration: {
        id: regId,
        status: regStatus,
        emailSent: emailRes.ok,
        emailProvider: emailRes.provider,
      },
    },
    { status: 201 },
  );
};
