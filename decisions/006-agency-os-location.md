# Decision 006: Agency OS lives in the link-page app and database

**Date:** 2026-12-09
**Status:** Active

## Context

Agency OS is the agency's internal deal tracker. It is a second product next to the link page,
which must keep working as is. It needs login, a client (tenant) list, row-level security and a
Vercel deploy. The link-page app already has all four. Later, every new client may get a link
page automatically, which would merge the two tools.

## Options considered

1. **The same Next.js app and Supabase project, under new `/admin` routes.** Pros: reuses
   login, the deploy and the `clients` table. One client list for both tools makes the later
   merge free. Cons: a bad migration or RLS policy could affect the live link page, and the
   admin nav has to serve two tools.
2. **A new repo with its own Supabase project.** Pros: a clean slate, and no risk to the link
   page. Cons: it rebuilds login, deploys and the client list in a sprint where importing every
   deal is the priority. The later merge would then mean moving data between two databases.

## Decision

Option 1. The sprint's time should go to the deal tracker and the import, not to rebuilding
login and deploys, and one client list keeps the later merge simple.

To protect the link page:
- the new tables get their own RLS policies, keyed to team membership
- link-page policies stay on the existing admin allowlist
- new clients are added with their public link page turned off until they want one.

## What would change our mind

- Agency OS needs a login the link page can't share, for example creators signing in to one tool
  but not the other.
- An Agency OS change breaks the live link page more than once.
