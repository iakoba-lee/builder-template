# Agency Link Page Platform

> A multi-tenant Linktree replacement with click analytics, built by a creator-growth agency for
> its own influencer clients. First client: Custom Adventurist.

**Live:** Deployed to Vercel (`agency-x-zeta.vercel.app`). `customadventurist.com` DNS is pointed at
Vercel; HTTPS on the custom domain is still being verified — see `decisions/003-domain-attach-method.md`.
**Built by:** Jacob, MSB 341 Product Management, BYU

## Context

Fill this in during Sprint 1 and keep it current. Every sprint is read against it.

- **What I am building:** Two tools in one app, both keyed by client.
  - **Agency OS** (from Sprint 6): the agency's internal deal tracker. It replaces Notion with one
    record per brand deal across every client, a 19-stage board where each stage has to be
    finished before the deal moves on, and a log of every stage move and brand revision round.
  - **Link page** (Sprints 1–3): a multi-tenant link-in-bio admin with click analytics. It keeps
    running as is. Later the two may merge into one product, where every new client also gets a
    link page.
- **Who it is for:** Agency OS is for the agency team: brand manager, partnerships coordinator,
  editing manager, editors and posting assistant. Later creators will see their own deals. The
  link page is for the agency's clients and their audiences. Current clients are Custom
  Adventurist, Ben Kimball AI, Kimball AI, Rye-Tech, e5c4pe tech and Client M.
- **Changed in Sprint 6:** the focus moved from the client-facing link page to internal deal
  operations, after lost deals cost the agency about $3,000–5,000 (see
  `sprints/sprint-6-plan.md`).
- **My role:** Solo builder, and co-owner of the agency itself with one business partner —
  Jacob runs day-to-day ops, hiring, and delivery; the partner owns brand, story, marketing,
  sales, and content.
- **My user:** For Agency OS, the agency team, who use it every day to move deals. For the link
  page, the agency's clients. Neither tool belongs to any one client's brand or to the partner's
  personal brand. Keep each client separate even though the tooling serves all of them.

If your situation changes, revise this and note what changed. That is normal; a silent
mismatch between this file and your work is not.

## What is in this repo

| Folder | What lives here |
|---|---|
| `sprints/` | One plan and one review per sprint |
| `builder-resources/` | Reading list and tutor prompts per Builder axis, for self-study between sprints |
| `discovery/` | Interviews, personas, what you learned about your user |
| `design/` | Flows, screens, usability test notes |
| `specs/` | One spec per feature, written before building it |
| `decisions/` | Numbered records of what you decided and why |
| `gtm/` | Launch, channels, copy, experiments |
| `metrics/` | What you measure and what it says |
| `app/`, `lib/`, `public/` | The build itself: the Next.js admin panel and public pages |
| `supabase/migrations/` | Ordered SQL for the multi-tenant schema |

The template put code under `product/`; this repo keeps the Next.js app at the root instead,
because the framework expects `app/` there and Vercel builds from the repository root.

Non-code work belongs here too. An interview, a pricing model, a landing page draft, and a
usability finding are all artifacts, and they get committed like anything else.

If you build an AI feature, put its eval set in `product/evals/`. A test set is how you know
whether a change to a prompt helped or hurt.

## Running it

Next.js on Vercel, with Supabase for Postgres (multi-tenant tables, one row per client per
resource) and magic-link auth (`decisions/001-stack-choice.md`).

```bash
npm install
cp .env.example .env.local   # then fill in values from the Supabase dashboard
npm run dev                  # http://localhost:3000
```

`.env.local` needs the three variables listed in `.env.example`: `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_ANON_KEY` for the browser client, plus `SUPABASE_SERVICE_ROLE_KEY` for
server-side work that bypasses row-level security. The service role key must never be prefixed
with `NEXT_PUBLIC_`.

Apply the schema by running the files in `supabase/migrations/` oldest to newest. `0003` seeds
Custom Adventurist as the smoke-test client, so a fresh database has a public page to look at.

The admin panel is at `/admin`. A client's public page is at `/<slug>`, or at their
`custom_domain` when one is set (`decisions/002-domain-routing.md`).

## Sprints

Each sprint:

```bash
/sprint-plan     # day one, then commit the plan
# ...build...
/sprint-review   # last day, then commit the report and write your retro
```

## Ground rules

- **Spec before build.** For anything non-trivial, the spec's commit should predate the
  feature's commits.
- **Decisions get recorded.** When you make a real choice, write it in `decisions/` with the
  alternatives you rejected.
- **No real customer contact details anywhere in this repo.** Anonymize people in interview
  notes: "dental office manager, Provo" rather than a name and an email.
- **Keep `AGENTS.md` current.** It is what your agent knows about your work, and it is read by
  Cursor, Codex, and Copilot directly; `CLAUDE.md` is a one-line import of it so Claude Code
  loads the same brief. Stale context produces bad output. Its "Learned Rules" section is
  append-only: when you correct the agent, the correction gets written down.
