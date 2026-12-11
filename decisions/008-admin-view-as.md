# Decision 008: Admin view-as is look-around only, app-layer

**Date:** 2026-12-10
**Status:** Active

## Context

Admins need to check what each team member sees in Agency OS (menu, pages, client scope,
creator dashboard) without signing in as that person. Spec 003 already said admins can switch
to anyone's view on My Day; the Users page is the entry point.

## Options considered

1. **SQL JWT / `current_member_id()` impersonation.** Pros: RLS and creator RPCs would follow
   the viewed person automatically. Cons: every write (`created_by`, stage history, moves)
   would be attributed to the viewed person unless every write path was specially exempted.
2. **App cookie + effective member (look-around only).** Pros: JWT stays the real admin; audit
   trail stays honest; writes can be refused while viewing as. Cons: pages must filter by the
   viewed person's assignments, and creator reads need an admin-only `p_as_member_id` on the
   read RPCs.

## Decision

Option 2, because forging stage history is worse than a bit of app filtering. Cookie
`agency_os_view_as` holds the target `team_members.id`. Layout and pages use `effective` for
nav and ACL; mutations refuse while the cookie is set. Creator read RPCs accept optional
`p_as_member_id` only when `is_agency_admin()`.

## What would change our mind

- We need admins to *act* as someone else (e.g. complete a creator step in their name). Then
  write attribution and gates need an explicit "acting for" field, not silent JWT swap.
- My Day ships and wants a different picker UX; the cookie and effective-member resolve stay.
