# Decision 007: The team signs in with email and password

**Date:** 2026-12-09
**Status:** Active. Changes decision 001's magic-link-only login.

## Context

Decision 001 and spec 001 chose magic-link-only login, so a two-person team would have no
passwords to store. In Sprint 1, password login was added to `/admin/login` alongside magic links,
after testing hit the low hourly email limit on Supabase's shared sender. It was never recorded.

Agency OS (spec 003) brings four or five team members onto the app in Sprint 6, and they will all
sign in around cutover day. Magic links through the shared sender would hit that limit again.

## Options considered

1. **Magic links through a custom email sender.** Pros: no passwords, and it matches decision
   001. Cons: a new outside service to set up and verify, during a sprint where the deal import
   comes first.
2. **Email and password (already built).** Pros: works today and has no email limit. Supabase
   stores password hashes, not the app. Cons: people can pick weak passwords. A password reset
   flow is still needed, but until then an admin can reset passwords in the Supabase dashboard.

## Decision

Option 2, because it already works and doesn't hit the email limit on cutover day.

An admin creates each team member's account in Supabase with a temporary password, and the team
member changes it on `/admin/account`. Magic-link login stays available as a backup.

## What would change our mind

- Creators or editors get logins (Sprint 7). That is many more accounts to manage.
- Google sign-in becomes needed for the Gmail and Drive integrations. Then the team signs in
  with Google instead.
- A password is shared or reused across the team.
