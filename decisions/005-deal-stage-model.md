# Decision 005: Deals move through 19 gated stages, moved by people

**Date:** 2026-12-09
**Status:** Active

## Context

Agency OS replaces the Notion "Iron Rod" deal board (23 stages, about 60 fields). Some of those
stages are named after a person, such as "Sent to <editor>". Over the last few weeks, deals
slipped and the agency lost about $3,000–5,000 (`sprints/sprint-6-plan.md`). Two internal drafts
proposed different ways to replace the board:

- an Agency OS draft (Dec 7) with 9 stages that the app works out from logged events, where the
  people become owners of tasks
- a stage definitions doc (Dec 9) with 19 stages in five phases, each with one owner role and a
  definition of done the platform enforces.

Both drafts contain real team names, so they are kept out of git.

## Options considered

1. **9 stages worked out from events, with tasks carrying the owner.** Pros: dates record
   themselves, and the board has fewer columns. Cons: the stage is never set directly, so it is
   harder to see why a deal is where it is. It needs a task-template engine before anything
   works. It does not give a natural place to count and date each brand revision round.
2. **19 stages moved by hand, each blocked until its definition of done is met.** Pros: the owner
   always matches who is working. Each required field is checked at the moment of handoff, which
   is where deals were slipping. "Sent to Brand" is a stage the deal comes back to, so every
   revision round is counted and dated in one place. It also matches how the team already thinks
   about the board. Cons: 19 columns is a wide board, and the gates add a little friction to every
   move.
3. **A mix: 19 stages, plus tasks generated on handoffs.** Pros: a My Day list for free. Cons: it
   builds both systems in one sprint.

## Decision

Option 2. The 19-stage model enforces the definition of done at each handoff and records each
revision round as its own row. That is exactly where deals and details were being lost.

From option 1 we keep this: every stage move is written to an append-only history table. That
table drives the timing reports and stamps the milestone dates.

**The stage is tracked on two levels** (also decided 2026-12-09):
- The deal carries stages 1–4 (pipeline and shipping) and 16–18 (payment and Lost).
- Each deliverable carries stages 5–15 (production, review and revisions) on its own.
- The deal moves to AR when its last deliverable is posted.

Rejected: one stage per deal. It is simpler, but a bundle like a YouTube integration plus a
Short couldn't show one video in review while the other is still being edited. Revision rounds
would also blur across videos.

## What would change our mind

- The team routinely skips the gates or fills fields with junk to get past them.
- More than a few deals each week need an admin override to move.
- Almost every deal turns out to have one deliverable, or bundle videos always move together.
  Then the two-level split costs more than it gives.
