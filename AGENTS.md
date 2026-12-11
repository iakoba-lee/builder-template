# AGENTS.md

The project brief every AI agent reads at the start of a session in this repo — Cursor, Codex,
Copilot, and Claude Code (which reaches this file through the one-line `CLAUDE.md` import, since
Claude Code only looks for its own filename). Keep it current. It should let a brand new session
act like a colleague who already knows what you are working on and why.

## What I am building

- **What it is:** Two tools in one Next.js app, both multi-tenant by client. **Agency OS**
  (Sprint 6 on) is the internal deal tracker that replaces Notion: deals on a 19-stage board,
  where each stage's definition of done must be met before a deal can move, plus a log of every
  stage move and brand revision round. The **link page** (Sprints 1–3) is a link-in-bio admin
  with click analytics. It must keep working as is. A later merge may give every new client a
  link page automatically.
- **Who it is for:** Clients of the brand management agency Jacob co-owns — first Custom
  Adventurist, then Kimball AI, then future clients as the agency signs them.
- **My role:** Solo builder. Jacob co-owns the agency with one business partner; Jacob runs
  day-to-day ops, hiring, and delivery, and the partner owns brand, story, marketing, sales,
  and content.
- **Why they would use it:** The agency is paid a percentage of the brand deals it closes for
  its influencer clients. A branded, on-domain link page with real click data is both a deliverable
  for the client and evidence the agency can point to when pitching brand deals.

## Current state

- **This sprint's goal:** Sprint 6 (numbering skips 4–5). Build the Agency OS core and import
  every client's deals, so the team runs deals there instead of Notion. The top priority is
  importing every deal. See `sprints/sprint-6-plan.md`. Scope is core only: Mercury, Gmail,
  Calendar, Drive, Slack, the API and MCP, and Google sign-in wait for Sprint 7. Stage rules
  come from the stage definitions doc (19 stages, each with its definition of done), not the
  9-stage model in the Agency OS draft. Both source docs are in `builder-resources/` and stay
  out of git because they contain real names.
- **Last sprint:** Sprint 3 picked a primary discovery bet (`discovery/problem-bet.md`) and
  paused link-page building as a product focus — see `sprints/sprint-3-review.md`.
- **Live at:** Deployed to Vercel (`agency-x-zeta.vercel.app`) and on `customadventurist.com`
  over valid HTTPS (confirmed in the Sprint 1 review).
- **Biggest open risk:** The first client, Custom Adventurist, is the partner's own influencer
  business, not an arm's-length client. Watch that this stays a repeatable agency product
  (provable on the second client next) rather than drifting into bespoke internal tooling for
  that one brand.

## How this repo works

- Non-code work is committed as files, same as code. Interviews, experiments, pricing models,
  and usability findings all live here.
- Specs go in `specs/` and are written before building. When asked to build something
  non-trivial, check for its spec first. If there is none, draft one and confirm it before
  writing code.
- Meaningful choices get a numbered record in `decisions/`, written when the choice is made,
  including what was rejected and why.
- Sprint plans and reviews live in `sprints/`. The plan is committed on day one.
- Never put real names, emails, or phone numbers in this repo. Anonymize.

## Stack and conventions

- **Stack:** Next.js, deployed on Vercel. Supabase for Postgres (multi-tenant tables keyed by
  `client_id`) and magic-link auth. See `decisions/001-stack-choice.md`.
- **Deploy:** Push to `main` → Vercel build → live. Each client's custom domain (e.g.
  `customadventurist.com`) is attached in Vercel, served over Vercel-issued HTTPS.
- **Testing and style:** `npm run lint` and `npm run build` must both pass clean before a push.
  The build is what type-checks. `npm run test:db` runs every migration on an in-memory Postgres
  and checks the Agency OS stage gates and access rules. Run it after any migration change, and
  add a check when you add a gate. TypeScript strict, Tailwind for
  styling, Server Components by default with `"use client"` only where a component needs state
  or effects.

## Working with me

- Ask before large refactors or before adding a dependency.
- When I am wrong about something technical, say so directly and explain why.
- Show me the plan before executing anything that touches more than a couple of files.
- This is agency ops, not a personal SaaS. Custom Adventurist (the partner's influencer
  business), Kimball AI (the agency's first outside client), and the partner's personal brand
  are three distinct entities — the agency sits beside them, not inside them. Push back if a
  build mixes those brands, or doesn't clearly help the agency close or deliver brand deals.

## Voice

Copy that users read is plain and confident, with no hype. Say what the thing does and what a
number means, then stop. No exclamation points, no "effortlessly" or "supercharge."

> Your links, your domain, real numbers.

## Self-correcting rules

The "Learned Rules" section at the bottom of this file grows over time. Read it before starting
any task and scan it for constraints that apply to what you are about to do.

- When I correct you, or you make a mistake, immediately append a new rule to "Learned Rules".
- Number rules sequentially and write them as imperatives:
  `N. [CATEGORY] Always/Never do X — because Y.`
- Categories: `[STYLE]`, `[CODE]`, `[ARCH]`, `[TOOL]`, `[PROCESS]`, `[DATA]`, `[UX]`, `[OTHER]`.
- If two rules conflict, the higher-numbered rule wins.
- Never delete a rule. If one becomes obsolete, append a new rule that supersedes it.

Add a rule when I explicitly correct your output, reject an approach or a file, state a
preference ("always use X", "never do Y"), or when you hit a bug caused by a wrong assumption
about this repo. A rule is worth writing only if it would change what a future session does.

## Learned Rules

<!-- New rules are appended below this line. Do not edit above this section. -->

1. [PROCESS] Push to `origin`, never `upstream` — `upstream` is the shared BYU class template,
   `origin` is my fork.
2. [CODE] Both `npm run lint` and `npm run build` must pass before a push — lint alone does not
   type-check.
3. [DATA] Never merge "Ben Kimball AI" and "Kimball AI" when anonymizing, summarizing, or
   tagging data — they are two different clients: Ben Kimball AI is run by my partner, and
   Kimball AI was the agency's first outside client. Transcripts misspell both ("Kimble AI",
   "Bencubal AI"), so map each mention from context.
4. [DATA] Count onboarding and working calls with clients as discovery interviews when they show
   the client's own pains, and know who is outside the agency — Kimball AI and every client signed
   since are outside clients; only Custom Adventurist and Ben Kimball AI belong to my partner.
5. [DATA] Always bucket clicks and analytics days by the agency's calendar day (`America/Denver`,
   via the helpers in `lib/link-schedule.ts`), never UTC or server-local time — Vercel runs in
   UTC, so every evening after 5–6 PM in Utah the dashboard rolled over to "tomorrow" and showed 0
   clicks for today.
6. [UX] Never put Agency OS (the deal tracker) inside the client link-page admin or under a client's
   brand. It lives at `/os` with its own layout, and it opens only on `agency-x-zeta.vercel.app`
   (plus localhost). `proxy.ts` returns 404 for `/os` on every other host. Jacob rejected Deals
   showing up in the Custom Adventurist admin and asked that the agency address be the only way in.
7. [PROCESS] Never push a migration to production (Supabase project `agency-x`, which also serves
   the live customadventurist.com page) without Jacob's OK for that exact migration. First run
   `npm run test:db`. Then curl `https://customadventurist.com/` and
   `https://agency-x-zeta.vercel.app/customadventurist` and note the status and the number of
   `/l/` links. Then run `npx -y supabase@3.5.0 db push --dry-run --remote=lijnpcibhcckxhvwjalp`
   and push only what it lists. Re-check both URLs right after. Never edit a migration that's
   already applied; add a new one. Jacob: "make sure that the live site doesn't ever go down." In
   Sprint 6, 0015 reached production from a Cursor session without these checks.
8. [UX] Always say "channel" for a creator's social media channel (the clients: Custom
   Adventurist, Ben Kimball AI…) and "source" for where a deal came from (Email, IG DM,
   Upfluence…). The database column for source is still `deals.channel`; never show that name
   on screen. Jacob: "channel refers to the social media channel."
9. [UX] Always say "agency commission", never "agency fee" or "fee", for the agency's cut of a
   deal (20% organic, 30% referral). The database column is still `deals.agency_fee`; never show
   that word on screen. Jacob: "always say agency commission."
10. [CODE] Always page Supabase/PostgREST selects that can exceed 1000 rows (use
   `selectAllPages` in `lib/supabase/paginate.ts`, same pattern as `lib/click-counts.ts`) —
   a single `.select()` silently truncates, which made the Agency OS dashboard show exactly
   1000 deals after the Notion import.
11. [PROCESS] When Jacob says the Agency OS build is done for the sprint, close on the product
   (import + `/os`), not on team training or Notion read-only — cutover can lag the deadline.
