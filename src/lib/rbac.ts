import type { SessionUser } from "./types";

export function isActiveUser(user: SessionUser | null): user is SessionUser {
  return Boolean(user && user.status === "active");
}

export function isCoreAdmin(user: SessionUser | null): boolean {
  return isActiveUser(user) && user.role === "core_admin";
}

export function canManageUsers(user: SessionUser | null): boolean {
  return isCoreAdmin(user);
}

export function canManageConfigs(user: SessionUser | null): boolean {
  return isCoreAdmin(user);
}

export function canReadApplications(user: SessionUser | null): boolean {
  return isCoreAdmin(user);
}

export function canManageEvent(user: SessionUser | null, eventChapterCode: string | null): boolean {
  if (!isActiveUser(user)) return false;
  if (user.role === "core_admin") return true;
  if (user.role === "chapter_coordinator") {
    return Boolean(
      user.chapterCode &&
      eventChapterCode &&
      user.chapterCode.toLowerCase() === eventChapterCode.toLowerCase(),
    );
  }
  return false;
}

export function canCreateEvent(user: SessionUser | null, targetChapterCode: string | null): boolean {
  if (!isActiveUser(user)) return false;
  if (user.role === "core_admin") return true;
  if (user.role === "chapter_coordinator") {
    return Boolean(
      user.chapterCode &&
      targetChapterCode &&
      user.chapterCode.toLowerCase() === targetChapterCode.toLowerCase(),
    );
  }
  return false;
}

export function canDispatchDeploy(user: SessionUser | null, scope: "global" | "chapter" = "global"): boolean {
  if (!isActiveUser(user)) return false;
  if (user.role === "core_admin") return true;
  return scope === "chapter" && user.role === "chapter_coordinator" && Boolean(user.chapterCode);
}
