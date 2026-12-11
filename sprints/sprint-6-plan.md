# Sprint 6 Plan

**Goal:** We will have our own system that lets us keep track of all deals and meet deadlines,
and that scales better than Notion.

**Why this:** We lost a lot of deals these last couple of weeks because our systems are failing,
about $3,000–5,000 in revenue. This is to prevent that from happening again.

**Done looks like:**

- [x] All deals for all clients are imported into Agency OS. This is the most important part.
      (Iron Rod, Kimball AI, Rye-Tech, Client M committed; e5c4pe seeded with no board yet;
      one Lupa card still held for a later call; organic videos intentionally skipped.)
- [x] Every stage move is logged with who made it and when. Each deal shows every brand revision
      round with its number, type (re-film or edit only), the brand's notes, and the dates it was
      requested, sent back and answered. (Gates and history ship in the product; import seeded
      history and revision rounds where Notion had them.)
- [x] Every open deal has an owner, and overdue deals are flagged on the board and Calendar.
      (Owners filled on open deals. ~100 confirmed/open deals still need a due date — listed in
      `import-data/open-deals-missing-due.csv`. My Day was replaced by Calendar during the sprint.)
- [ ] ~~By the end of the sprint, the Partnerships Coordinator, Editing Manager and Posting Assistant
      move deals in Agency OS, not Notion, and Notion is read-only.~~ Deferred past the sprint:
      accounts exist (including a dummy Posting Assistant); team training and Notion cutover did
      not fit the deadline.

**Predicted difficulty:** 4

**Actual difficulty:** 4

**Why it differed:** Same as predicted — the schema, importer, and `/os` UI were the bulk of the
work; cutover training was cut so the build could close on time.

**Retro:** Hit the build goal: Agency OS is live with the boards imported and the team can sign
in. Did not hit the original “team moves deals / Notion read-only” bar — no time to train, and
intern-a (posting) is out. Next: set due dates on the open list, decide the remaining Lupa card,
walk Nathan and Sam through one real move each, then freeze Notion.
