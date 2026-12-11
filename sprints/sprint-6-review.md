# Sprint 6 Review

**Window:** 2026-12-09 2:32 PM MT (plan committed) to 2026-12-10 11:21 PM MT
**Sessions reviewed:** 1 across 1 project (Claude Code 1, Codex 0; 0 sessions excluded)
**Not visible to this review:** Cursor, used to edit and make more precise changes. Cursor work
shows up here only through its commits and the files it left in the repo.

## Where the work lives

- **builder-template** (`iakoba-lee/builder-template`, shared with sdmurff): 27 commits in the
  window, 22 on Dec 9 and 5 on Dec 10. They cover the Agency OS spec and decisions, the database
  (deals, gated stage moves, revision rounds, stage history), production migrations 0010 to 0020,
  the `/os` board, deal page, dashboard, users and settings pages, creator accounts and the creator
  dashboard, the Notion importer for four boards, the import backfill, admin view-as, and a fix for
  the 1,000-row read cap. At least two of the 27 (`b91177a`, and the view-as part of `0b617ba`)
  were written in Cursor.
- **Live:** `agency-x-zeta.vercel.app/os` (Agency OS) and `customadventurist.com` (link page,
  checked at 200 with 42 links before and after each production migration).
- **Data written to production:** 2,253 deals imported from Notion (Iron Rod 1,459, Kimball AI
  348, Rye Tech 417, Michael Rizzo 29), then a backfill of blank fields and 130 Ben Kimball AI
  referrals from a list.

## When you worked

Two days out of the two available since the plan was committed. On Dec 9 the session ran from
about 2:00 PM to 12:20 AM MT with two breaks, and 22 of the 27 commits landed that day. On Dec 10
it ran from about 2:20 PM to 3:30 PM and again from about 8:50 PM to 11:20 PM. The scan counts 64
prompts in total, about 49 of them on Dec 9.

## Where you got stuck

- **Agency OS inside the Custom Adventurist admin.** The first UI put deals in the link-page
  admin. You rejected it and asked for the agency address to be the only way in. It ended with
  Agency OS moved to `/os` on `agency-x-zeta.vercel.app` only (your decision, now Learned Rule 6).
- **Production permissions.** The first import failed with "permission denied for function
  is_api_role" because the service role could not run the new functions, after earlier grant
  fixes for the public page (0013). The database test had hidden it. It ended with migration
  0019, a stricter test, and a production-push routine you asked for ("the live site doesn't ever
  go down", Learned Rule 7).
- **Matching the Notion numbers and cards.** Several rounds went into making dashboard totals
  match Notion (349 vs 348 inquiries, 14 vs 12 deals, $8,230 vs closed-only value) and into
  Iron Rod cards whose names no longer matched the mapping file (emoji prefixes, price suffixes,
  renames), which took four dry runs. The counting rules (lost deals not counted, closed deals
  only) were your decisions. The emoji and rename matching was the agent's fix.
- **Signing in on Dec 10.** You could not log in. The account records showed one account
  modified with no sign-in, and the auth logs that would explain it are only in the Supabase
  dashboard. This was not resolved in the session.

## What took the most time

By prompt volume and session time: the database, migrations and production checks on the
afternoon of Dec 9; then the creator accounts and creator dashboard (charts, money split, the
Notion-style layout, "agency commission" wording) across both days; then importing and cleaning
data (four boards, the backfill, the referral list) on the evening of Dec 10. The Iron Rod import
alone ran about 30 minutes.

## Builder tools you used

| Building block | What it is | What you used this sprint |
|---|---|---|
| Skills you wrote | Skills outside the course set | dataviz (2). It ships with Claude Code; you did not write it. |
| Course skills | sprint-plan, sprint-review, sprint-coach, learn, eli5 | sprint-plan (2), sprint-review (1) |
| Plugins | Skills or subagents that came from a plugin | not used |
| Slash commands | Commands you type with `/` | not used |
| Hooks | Scripts the harness runs on events | SessionStart:startup (2), SessionStart:compact (2); none blocked anything |
| Subagents | Named: from `.claude/agents`, a plugin, or you. Built-in: Explore and the like | named: not used; built-in: not used |
| Messages to other sessions | Messages to subagents or your other sessions | not used |
| Plan mode | Plan tool calls and turns spent in plan mode | not used |
| Permission mode | Turns in each mode | `auto` (62) |
| Permission prompts and denials | Prompts you answered, calls a rule or check denied | approved 7, declined 2, blocked by auto mode 1, blocked by a built-in safety check 1 |
| Where sessions ran | Interactive, `claude -p`, desktop app, VS Code | terminal or IDE, interactive (1) |
| Worktrees | Isolated git worktrees | not used |
| Memory and instructions | Files loaded into the session, and edits to them | loaded CLAUDE.md (2), AGENTS.md (2), MEMORY.md (2); edited AGENTS.md (3), two memory files (3) |
| Reaching outside the repo | Service CLI tools, MCP servers and connectors, direct API calls | service CLI tools: none counted by the scan (the Supabase CLI ran through `npx`, which the scan does not count); MCP: claude-in-chrome (6); direct API calls: curl (53) |

Not used this sprint: plugins, slash commands, subagents, messages to other sessions, plan mode,
worktrees.

Scan version: 2026-10-16.

## Users this sprint

No outside users this sprint. Accounts were created for two creators and two team members, and
the scan found no report, ticket or usage from anyone outside the team.

## Learning sessions

None logged this sprint. The sprint's work advanced Application Architecture.

## Axis

**Application Architecture.** Most of the time went into the multi-tenant deal schema, gated
stage moves, row-level security and roles, production migrations, and the Notion importer.

## Against your plan

**Goal was:** We will have our own system that lets us keep track of all deals and meet deadlines,
and that scales better than Notion.

The system exists and holds the deals. Item by item from "Done looks like":

- **All deals for all clients imported:** four boards are in, 2,253 deals. Not imported: 6 Iron
  Rod cards held for your decision, 6 Iron Rod cards with no channel, 1 card (Bluehost AI) added
  to Notion after the export, and 368 organic videos skipped by your rule. e5c4pe tech has no
  board yet.
- **Every stage move logged, revision rounds tracked:** built and tested (stage history and
  revision rounds). Imported deals carry history and round 1 where Notion had revision notes.
- **Every open deal has an owner and due date, overdue flagged:** every open deal has an owner.
  1,144 leads got a due date and 159 were marked Lost; 100 open deals past Deal Made still have no
  due date. Overdue cards show red on the board.
- **The team moves deals in Agency OS and Notion is read-only:** not met. Nathan signed in once
  and Sam never has; no team member other than you has moved a deal. The plan file was edited
  outside this session to strike this item. That edit is not committed and has no Changes line.

---

## Your retro

*The builder's own answers, recorded word for word in step 7.*

**Did you hit the goal?** partly! I ran out of time to get to the implementation and testing of my team, but I built the product, and now working with my team will be crucial to actually making it into the useful tool that I intend it to be.

**What did the report show you?** I learned that I need to be very, very specific in the planning stages and in my prompts. A lot of times I would say things thinking it was pretty clear, but I realized that I was not being clear. And the AI was making very simple mistakes because I was not communicating well. Very useful lesson, I'd say. I'd also include that there was a lot of data structuring that I did not realize I needed to work on. And so it was good to really think things through and start to redesign how I actually want things to be.

**If the plan changed, why?** Yeah, the plan changed because I didn't have enough time to actually test things with the team, which is what I wanted to do. But the main priority that I had was to build out the product and just really flush out what it looks like and what I wanted it to be. And then we can do iterations of the team, which will take a lot more time.

**Actual difficulty:** I'd say the actual difficulty was like a 3. I have a lot of experience with this, so it was pretty familiar. The main thing was just a lot of the data restructuring and data migration. So that was new and fun and taught me a lot.

**What will you change next sprint?** I think I will spend more time in the planning stage and really understand exactly what I want instead of just throwing out everything that I think I can do and I want.
