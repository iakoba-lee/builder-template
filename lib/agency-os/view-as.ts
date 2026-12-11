import { cookies } from "next/headers";
import type { TeamMember } from "@/lib/data";

export const VIEW_AS_COOKIE = "agency_os_view_as";

export async function readViewAsCookie(): Promise<string | null> {
  const jar = await cookies();
  const value = jar.get(VIEW_AS_COOKIE)?.value?.trim();
  return value || null;
}

export async function clearViewAsCookie() {
  const jar = await cookies();
  jar.delete(VIEW_AS_COOKIE);
}

export async function setViewAsCookie(memberId: string) {
  const jar = await cookies();
  jar.set(VIEW_AS_COOKIE, memberId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
  });
}

/** Block mutations while an admin is looking around as someone else. */
export function viewAsWriteBlocked(viewAs: TeamMember | null): string | null {
  if (!viewAs) return null;
  return "Exit view before making changes. Look-around only.";
}
