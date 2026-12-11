# Spec 003: Agency OS core — deal tracker with gated stages

**Status:** Building
**Date:** 2026-12-09

## Problem

The agency tracks brand deals for every client on a Notion board (the "Iron Rod"), plus Deal
Tasks and a "New Deal + Standard Tasks" template. Over the last few weeks, deals slipped through
it and the agency lost about $3,000–5,000 (`sprints/sprint-6-plan.md`). Why it fails:

- Nothing stops a deal from moving on with information missing. Whether the invoice was sent,
  the tracking number was logged or the draft was checked is left to memory.
- Some columns are named after people, so who is holding a deal is mixed up with where it is.
- Revision rounds are not recorded, so nobody can see which brands use up their included rounds
  or how long each round takes.
- Dates are typed in by hand or never recorded.

The stage rules in this spec come from the agency's stage definitions doc (Dec 9). Decision 005
records why we chose it over the 9-stage draft. Decision 006 records why this lives in the
link-page app. Both source docs stay out of git because they contain real names. This spec uses
role names instead.

## What we're building

Agency OS core lives at `/os` in this app, with its own layout and no client branding. It opens
only on `agency-x-zeta.vercel.app` (and localhost for development); `proxy.ts` returns 404 for
`/os` on client custom domains and preview URLs (AGENTS.md Learned Rule 6). Team members sign in
on the shared login page, which sends them back to `/os`. The client link-page admin at `/admin`
stays admin-only and shows nothing about deals.

1. **Deals board** (`/os`). Columns follow the 19 stages, grouped by phase. It covers
   one client or all clients, and can be filtered by client, stage, owner, brand,
   inbound/outbound and due date. Pipeline and payment columns show deal cards. Production and
   review columns show one card per deliverable. Each card shows the brand, client, owner, due date and badges:
   overdue, needs info, follow up, billable revision. There is no drag-and-drop: you move a deal
   from its page, where the gate can show what's missing.
2. **Deal page** (`/os/deals/[id]`). Tabs:
   - **Details**: all fields for the deal and its deliverables
   - **Move**: the allowed next stages. Each one lists its definition of done, and anything
     missing is shown inline.
   - **Revisions**: each brand round with its checklist
   - **Money**: invoice and payments
   - **History**: every stage move and field change.
3. **My Day** (`/os/my-day`). Open deals the signed-in person owns, grouped into Overdue,
   Today, This week and Later, plus "Waiting on creator / editor" for deals owned by people who
   don't sign in yet (see *Who signs in*). Admins can switch to anyone's view (see **View as**).
4. **Client deal settings** (`/os/clients/[id]`, admin only). Script owner, review
   owner, included revision rounds, extra revision fee and default commission rates.
5. **Iron Rod import.** A script run locally that loads every Notion deal, has a dry-run mode
   and can be re-run safely (see *Import*). It is the top priority in the sprint plan.
6. **Users** (`/os/team`, admin only). Roster by account type, with **View as** for look-around.

### Who signs in this sprint

| Role | Signs in? | Sees / does |
| --- | --- | --- |
| Admin | Yes | Every client and field. Manages team members, client settings, overrides. Can View as any team member (look-around only). |
| Brand Manager | Yes | Clients they're assigned to, all fields, including money. Approves the rate, records the contract and invoice. |
| Partnerships Coordinator | Yes | Assigned clients, all fields. |
| Editing Manager | Yes | Assigned clients, all fields. Moves editor stages for the editors. |
| Posting Assistant | Yes | Assigned clients, all fields. |
| Editor | Not yet (Sprint 7) | Named on the deal as the owner of editor stages. The Editing Manager moves those stages. |
| Creator | Not yet (Sprint 7) | Shown as the owner of creator stages. The coordinator or Brand Manager moves those stages. |

Every move records who actually made it, so moves made for an editor or creator stay traceable.
The schema keeps money fields in their own tables (`invoices`, `payments`) and on columns that a
later restricted view can leave out. Then Sprint 7 can add editor and creator logins without
reshaping the data.

## Deal and deliverable stages

The stage is tracked on two levels, so the videos in a bundle can move separately. For example,
"CA: Speedtest (Ookla)" can have its YouTube integration in review while its Short is still being
edited.

| Level | Stages | Card on the board |
| --- | --- | --- |
| **Deal** | 1 New Contact, 2 Negotiating, 3 Deal Made, 4 Awaiting Shipment, then *In production* (a holding state), then 16 AR, 17 Paid, 18 Lost | One card per deal, e.g. "CA: Speedtest (Ookla)" |
| **Deliverable** | 5 Scripted through 15 Posted, including the revision stages | One card per video, e.g. "CA: Speedtest — Short" |

- When a deal leaves Deal Made (or Awaiting Shipment, if there's a physical product), it enters
  *In production*. Each of its deliverables starts at Scripted. A deal needs at least one
  deliverable to leave Deal Made.
- The product ships once per deal, so Awaiting Shipment stays on the deal.
- **The deal moves to AR automatically when its last deliverable reaches Posted.** That
  automatic move is logged in the history with source `system`.
- Lost is a deal-level move and closes all of its open deliverables. Dropping a single
  deliverable from a deal that is still going ahead is done by deleting that deliverable. The
  deletion is recorded in `deal_changes`.
- Each deliverable has its own owner, due date, editor, script, footage, draft and revision
  rounds. Fields that are usually shared across a bundle can be copied from another deliverable
  in one click. Those are the script and the footage link.
- **The included revision rounds apply per deliverable.** A deal with "2 included rounds" gives
  each video 2 rounds. (Confirmed 2026-12-09.)

## Creator accounts and page access (added 2026-12-09)

Creator logins moved into Sprint 6 at Jacob's request. They were listed as Sprint 7 below.

- **A creator** is a team member with role Creator, assigned to their own client.
- **What they see:** their **Dashboard** and **Deal tracker**, with no client dropdown. Only
  confirmed deals appear, from Deal Made onwards. Money shows their cut first, next to the deal
  value and the agency commission. They can't see brand contacts, notes, history, other team members
  or other clients.
- **What they can do:** their own steps, from a **Your turn** list on their dashboard:
  - confirm the product arrived
  - fill in filming (planned date, footage link, film date) and send it to editing
  - add re-film footage and send it to the editor.

  Clicking a card does nothing yet. A creator deal page is a later step.
- **Creator dashboard (2026-12-09):** for the channel picked, or all of them:
  - **Charts (last 12 weeks):**
    - inquiries per week, organic vs referral
    - deals closed per week
    - deal value per week
  - **Totals:**
    - inquiries: total, organic, referral
    - deals: total, organic, referral
    - open deals, lost deals
    - all-time sponsorship value
    - paid vs waiting to be paid
  - **A "By source" table**, showing where each inquiry came from.

  The definitions shown on the page: an inquiry is any deal entered for the channel; a deal is
  one that reached Deal Made and wasn't lost; open means closed but not yet paid. The numbers
  come from `creator_deal_metrics()` (0018). It counts every deal, leads and Lost included, but
  returns no names, so the deal tracker still only shows deals from Deal Made onwards.
- **Referral or organic** is required to leave New Contact. It sets the commission
  automatically: organic uses the client's organic rate (20%), referral the agency rate (30%).
  The % can be edited by hand. Deal Made no longer asks for "organic or agency-sourced."
- **How it's enforced (migration 0016):** creators get no direct access to the deal tables.
  Their pages read through `creator_deals()` and `creator_deliverables()`. Their steps go
  through the `creator_*` functions and two moves in `move_deliverable()`. `npm run test:db`
  checks each of these.
- **Page access** is one table in `lib/agency-os/access.ts`. It drives both the menu and a check
  at the top of every page and action. Editors are provisional until their view is designed.

| Page | Admin | Brand Mgr, Coordinator, Editing Mgr, Posting | Editor | Creator |
| --- | --- | --- | --- | --- |
| Dashboard | ✓ | ✓ | — | ✓ (own) |
| Deal tracker | ✓ | ✓ | ✓ | ✓ (own) |
| Calendar | ✓ | Brand Mgr, Coordinator, Posting (not Editing Mgr) | — | ✓ (own) |
| Deal page | ✓ | ✓ | ✓ | — |
| New deal | ✓ | ✓ | — | — |
| Users | ✓ | — | — | — |
| Settings | ✓ | ✓ | ✓ | ✓ |

Calendar (`/os/calendar`) is a month view of deals by a chosen date field (stage due, deal
closed, post deadline, date paid, film/post dates, and others). Creators see their confirmed
deals only; Editing Manager and Editor do not get the page.

### View as (admin look-around)

An admin on `/os/team` can open any active team member's Agency OS: same menu, pages, and
client scope that person would see. A banner shows **Viewing as {name} · Exit view**. Look-around
only — write actions are blocked and history still attributes to the real admin. The Users page
stays available to the real admin (Exit returns there). Creator views load through the creator
read RPCs with an optional `p_as_member_id` that only `is_agency_admin()` may pass (migration
0020). Decision 008 records why this is app-layer, not SQL JWT impersonation.

## Rules every stage follows

These come from the stage definitions doc.

1. **One owner at a time.** Each stage has an owner role. The deal's owner is the person in that
   role for the deal's client, or the deal's assigned editor, or the creator. It is set on every
   move.
2. **Done means done.** A deal moves forward only when the current stage's definition of done is
   met. This is checked in the database, not just in the UI.
3. **Every move is logged.** Each move writes a `stage_history` row with from, to, who, when and
   an optional note. Milestone dates come from these rows.
4. **Skips only where noted.** Awaiting Shipment is skipped when the deal has no physical
   product. The revision stages are skipped when the brand approves the first draft.
5. **Lost from any stage before Posted.** It requires a reason from a set list and a note.
6. **Every open deal has a due date.** Each move sets `next_due_on`. Each stage has a suggested
   default (see the table below), and the mover can change it. A deal is overdue when
   `next_due_on` is before today's agency day (`America/Denver`, Learned Rule 5).

## Stages, owners and gates

"Auto" means the value is stamped by the move, not typed in. Checkboxes record who ticked them and
when.

| # | Stage | Owner | To move forward, these must be true | Due date default |
| --- | --- | --- | --- | --- |
| 1 | New Contact | Partnerships Coordinator | Brand, inbound/outbound, contact name and email, channel, Gmail thread link and deliverable requested are filled. "First reply sent" and "Lead is a fit" are checked. | Entered + 1 day |
| 2 | Negotiating | Partnerships Coordinator | Deliverables, video length, rate, post deadline, revision limit, extra-revision fee and payment terms are filled. Usage rights are filled or marked "none". The rate is approved by a Brand Manager or Admin (who and when are auto). | Entered + 3 days |
| 3 | Deal Made | Brand Manager | Contract link attached, or "no contract" checked. Invoice has a number, link, amount and due date. Deal value, commission % and close date filled. Physical product set to yes or no. At least one deliverable added. A banner keeps prompting for the invoice until it's recorded. | Entered + 1 day |
| 4 | Awaiting Shipment (skipped if no physical product) | Partnerships Coordinator | Tracking number filled. "Creator told about shipment" checked. Product arrival date filled. | Entered + 7 days |
| 5 | Scripted | Set per client (script owner) | Script link attached. "Every brief requirement covered" checked. Internal approval checked. If the contract needs script approval, brand approval is checked. Script date is auto. | Post deadline − 10 days, or entered + 3 |
| 6 | Ready to be Filmed | Creator | Ready date is auto. Planned film date filled (the platform suggests post deadline − 7 days). Footage drive link and actual film date filled. | Planned film date |
| 7 | Sent to Editing Team | Editing Manager | "Footage complete and usable" checked. Editor assigned. Draft due date filled. | Entered + 1 day |
| 8 | Editor Assigned | Editor (the deliverable's editor) | Draft link filled. | Draft due date |
| 9 | Draft Completed | Editing Manager | All four quality checks ticked: correct length, brand requirements met, sponsor disclosure present, links and calls to action right. This step is never skipped. | Entered + 1 day |
| 10 | Brand Manager Review | Set per client (review owner) | Going to Sent to Brand: "Draft sent to brand" checked. Going back to Editor Assigned: fix notes are required, and this does not count as a brand round. | Entered + 1 day |
| 11 | Sent to Brand | Set per client (review owner) | Approved goes to Accepted. Changes requested starts a round: type plus at least one item from the brand's notes, then on to Re-film or Edit. A "Follow up" badge appears after 2 days with no reply. | Entered + 2 days |
| 12 | In Revision: Re-film | Creator | New footage link filled. The round's re-film date is auto. | Entered + 3 days |
| 13 | In Revision: Edit | Editor (assigned by the review owner) | Revised draft link filled. Every item in the round is checked off. "Review owner checked it" is checked. Then back to Sent to Brand, and the round's sent-back date is auto. | Entered + 2 days |
| 14 | Accepted | Brand Manager | Approval email link and agreed post date filled. Final file, caption, title and required platforms filled. | Agreed post date |
| 15 | Posted | Posting Assistant | Every required platform has a live link. Ad codes are saved where the contract requires them. "Links and codes emailed to the brand" checked. Post date is auto. | Entered + 1 day |
| 16 | AR | Brand Manager | Payments add up to the invoice amount. An Overdue badge appears 5 days after the invoice's due date if it's still unpaid. | Invoice due date + 5 days |
| 17 | Paid | Brand Manager | Entering Paid also requires: each payment has an amount, a date received and a method (bank transfer, PayPal, or another platform with its name). Agency commission is recorded. "Flag for creator payout" is set. | None (closed) |
| 18 | Lost | Whoever moves it | Reason chosen (brand went silent, rate too low, not a fit, brand cancelled, creator declined, other) plus a note. | None (closed) |
| 19 | Archive | Platform | Not a real move. Deals paid more than 30 days ago are hidden from the active board and become read-only. Lost deals older than 30 days are hidden the same way. | — |

The due-date defaults and the "post deadline − 7/10 days" suggestions were approved on
2026-12-09. Change them in this table if they turn out wrong in use.

### Allowed moves

```
Deal:         1 → 2 → 3 → 4 → In production → 16 → 17
              3 → In production          (no physical product: skip Awaiting Shipment)
              In production → 16         (automatic, when the last deliverable is Posted)
              1, 2, 3, 4 or In production → 18 Lost

Deliverable:  5 → 6 → 7 → 8 → 9 → 10 → 11 → 14 → 15
              10 → 8                     (internal fix, note required, not a brand round)
              11 → 12 → 13 → 11          (re-film round)
              11 → 13 → 11               (edit-only round)
```

An **admin override** can move a deal to any stage without the gate. A note is required, and
the history row is tagged `override`. Overrides are for fixing mistakes, not for routine moves.

### Revision rounds

- Rounds belong to a deliverable. Moving it 11 → 12 or 11 → 13 creates a `revision_rounds` row.
  The round number is that deliverable's previous highest + 1. The row also stores the type
  (re-film + edit, or edit only), `requested_at` (auto) and the brand's notes as checklist
  items.
- 12 → 13 stamps `refilm_done_at`. 13 → 11 stamps `sent_back_at`. The next move out of 11 stamps
  `brand_replied_at` on the open round.
- When the round number passes the deal's included rounds, the round is marked **billable**. The
  deliverable, and its deal, show a "Billable revision" badge until an extra-revision invoice is
  recorded on the deal.
- A brand that approves the first draft has 0 rounds on that deliverable. Internal fixes
  (10 → 8) are logged in the history, not as rounds.

## Data model

Every deal table carries `client_id`. Tables are created in new migrations starting at `0010`.

| Table | Key fields | Notes |
| --- | --- | --- |
| `team_members` | email (unique), display_name, role, active | One role per person: admin, brand_manager, partnerships_coordinator, editing_manager, editor, posting_assistant, creator. Seeded by hand in the SQL editor, never in a migration (no real names in the repo). |
| `team_member_clients` | team_member_id, client_id | Which clients a person works on. Admins see every client without rows here. |
| `client_deal_settings` | client_id (PK), script_owner_role, review_owner_role, included_revision_rounds (default 3), extra_revision_fee, commission_organic_pct (20), commission_agency_pct (30) | One row per client |
| `clients` (existing) | + `link_page_enabled` boolean | New clients start false, so `/[slug]` returns 404 for them. Custom Adventurist stays true. |
| `organizations` | name, type (brand or brand_agency), website, billing name, billing email, billing address | Shared across clients, since a brand can work with several creators |
| `contacts` | organization_id, name, email, notes | Shared across clients |
| `deals` | client_id, title, brand_org_id, agency_org_id, contact_id, direction, channel, gmail_thread_url, deliverable_requested, stage (1–4, in_production, 16–18), owner_member_id, next_due_on, terms (value, rate, length, usage rights, post deadline, payment terms, revision limit, extra fee), commission %, commission source (organic or agency-sourced), commission attribution (a team member or "agency"), gate fields for stages 1–4 and 16–17, lost reason and note, payout_pending, external_ref (Notion page id), import_source | `stage` can only change through `move_deal` |
| `deliverables` | deal_id, client_id, type (long form, midroll, short, IG story, TikTok, other), stage (5–15), owner_member_id, next_due_on, editor_member_id, gate fields for stages 5–15 (script, film dates, footage, draft, QC checks, approval email, post date, final file, caption, title), required_platforms, external_ref | A bundle is one deal with several deliverables, each moving on its own. `stage` can only change through `move_deliverable` |
| `deliverable_posts` | deliverable_id, client_id, platform, live_url, ad_code, ad_code_expires_on, posted_on | One row per platform |
| `revision_rounds` | deliverable_id, deal_id, client_id, round_number, type, requested_at, new_footage_url, refilm_done_at, revised_draft_url, review_checked_at/by, sent_back_at, brand_replied_at, billable | Its own rows, never overwritten. Dates are stamped by moves and can't be typed in. |
| `revision_items` | round_id, client_id, text, addressed, addressed_by, addressed_at | The brand's notes as a checklist |
| `stage_history` | deal_id, deliverable_id (null for deal moves), client_id, from_stage, to_stage, moved_by, source (user, override, import, system), note, moved_at | Append-only: updates and deletes are blocked |
| `invoices` | deal_id, client_id, number, url, amount, issued_on, due_on, provider (Mercury, PayPal, QuickBooks, other), kind (deal or extra_revision) | Status is worked out: unpaid, partial, paid, overdue |
| `payments` | invoice_id, client_id, amount, received_on, method (bank_transfer, paypal, other_platform), method_other, recorded_by | Partial payments add up |
| `deal_changes` | table_name, row_id, deal_id, client_id, field, old_value, new_value, changed_by, changed_at | Written by a trigger on deal tables. A revert button comes later, but the data is kept from day one. |

### Enforcement

- **`move_deal()` and `move_deliverable()`** are Postgres functions. They are the only way to
  change `deals.stage` or `deliverables.stage`. Direct updates to those columns are blocked with
  column privileges. `move_deliverable()` also moves the deal to AR when the last deliverable
  reaches Posted. Each function receives:
  - deal or deliverable
  - target stage
  - note
  - next due date
  - owner
  - round type and items, when starting a round
  - override flag.

  In one transaction it:
  - checks the caller is a team member on that client (an admin, for overrides)
  - checks the move is allowed
  - checks the current stage's gate
  - stamps the auto dates
  - creates or updates revision rounds
  - writes `stage_history`
  - sets the new owner and due date.

  If a gate fails, it returns the list of missing items. The Move tab shows that list.
- **RLS on every new table.**
  - Team members read and write rows for the clients in `team_member_clients`. Admins can do this
    for all clients.
  - Archived deals (paid or lost more than 30 days ago) are read-only.
  - Link-page tables keep their current `is_admin_email()` policies, unchanged.
- **The existing admin allowlist becomes the Admin role.** Each admin email gets a `team_members`
  row with role `admin`. Team members who aren't admins can sign in, but they can't edit link
  pages.
- **Sign-in is email and password** (decision 007). An admin creates each team member's account
  in Supabase with a temporary password. The team member then changes it on `/admin/account`.

## Import

The Iron Rod export has real names and emails, so it **never enters the repo**. The script reads
it from a path you pass on the command line. It also reads a mapping file kept next to the
export, outside the repo, because some Iron Rod stages are named after people.

**Script:** `scripts/import-iron-rod.ts`. It runs with Node's built-in TypeScript support and
uses the Supabase service-role key from `.env.local`.

1. **`--dry-run`** (the default) writes nothing to the database. It writes a report next to the
   export that lists:
   - each card's mapped client, stage and owner
   - Iron Rod stages it couldn't map
   - required fields missing for the card's new stage
   - likely bundles: same client and brand, close dates within 7 days, offered for merging into
     one deal with several deliverables
   - brands and contacts that will be created or matched.
2. **`--commit`** writes the data. The Notion page id is stored in `deals.external_ref`, so
   re-running updates rows instead of duplicating them. That makes the final import on cutover
   day safe.
3. **Bundles.** Iron Rod has one card per video, so a bundle can show up as two cards. Each
   card becomes a deliverable, keeping its own stage. Cards you confirm as one bundle in the
   dry-run report are grouped under one deal. A card in a pipeline stage (1–4) becomes a deal
   with one deliverable that hasn't started yet.
4. **Imported deals skip the gates.** Their history gets one backdated `stage_history` row per
   known date, tagged `import`: created → New Contact, close date → Deal Made, film date → Ready
   to be Filmed, post date → Posted, paid date → Paid. A deal whose current stage has missing
   required fields gets a **Needs info** badge. The gate then makes someone fill those fields
   before its next move.

### Draft stage mapping (to confirm against the real export)

Most Iron Rod stages share a name with a new stage and map directly. These ones don't:

| Iron Rod stage | Proposed new stage | Confirm |
| --- | --- | --- |
| Video Ideas | New Contact or Scripted, depending on whether terms exist yet | Per card |
| Scheduled | Ready to be Filmed (shoot scheduled) or Accepted (post scheduled) | Per card |
| "<Editing Manager's name>" column | Sent to Editing Team if no editor is assigned, otherwise Draft Completed | Per card |
| "Sent to <editor's name>" | Editor Assigned, with that editor set on the deal | — |
| "Sent to <Brand Manager's name>" | Brand Manager Review | — |
| Incoming Payments | AR | — |
| Paid, more than 30 days ago | Paid (shows as Archive) | — |
| "Copied to Folder 14" (a field, not a stage) | Dropped. A Drive automation replaces it later. | — |

For cards marked "per card", the dry-run report lists them, and you choose the stage in the
mapping file before `--commit`, as the stage doc's open question says. The field mapping (about
60 Iron Rod fields to the columns above) gets written into the mapping file once the export
arrives.

## Build order

Import comes first, because importing every deal is the top priority in the plan.

1. Migration: tables, RLS, `move_deal()` and `move_deliverable()`, the change trigger, and `link_page_enabled`. Seed the
   six clients and their settings. Team members are seeded by hand.
2. Import script with a dry-run, run against the real export. Settle the mapping and commit the
   import to the database.
3. Deals board with filters, and the deal page's Details and History tabs.
4. Move tab with gates, the revision round flow, and badges (overdue, needs info, follow up,
   billable).
5. Money tab (invoices and payments) and My Day.
6. Cutover: final re-import, team walkthrough, Notion set to read-only.

## Out of scope (Sprint 7 or later)

- Integrations: Mercury, Gmail, Google Calendar, Google Drive, Slack. Notifications such as
  "shipment notice to creator" are in-app badges only for now.
- REST API, API keys, MCP server, webhooks. This includes the Grokbot link and deal management
  item in `BACKLOG.md`.
- Editor logins and the editor queue. (Creator logins moved into Sprint 6; see above.)
- Google sign-in.
- Payout runs. Only the `payout_pending` flag is set.
- The admin portal dashboards and the timing and revision reports. The data for them is stored
  from day one. The reports come later.
- Task templates and generated tasks (the 9-stage draft's model).
- A revert button on changes. The data for it is kept.
- Drag-and-drop on the board.
- Merging the link page into client onboarding.

## Definition of done

From `sprints/sprint-6-plan.md`:

- [ ] All deals for all clients (Custom Adventurist, Ben Kimball AI, Kimball AI, Rye-Tech, e5c4pe tech
      Client M) are imported, re-runnable by Notion page id, with the dry-run report fully
      resolved.
- [ ] Every stage move is logged with who made it and when. Each deal shows every brand revision
      round with its number, type, the brand's notes, and the dates it was requested, sent back
      and answered.
- [ ] Every open deal has an owner and a due date, and overdue deals are flagged on the board and
      in My Day.
- [ ] The Partnerships Coordinator, Editing Manager and Posting Assistant move deals in Agency OS,
      not Notion, and Notion is read-only.
- [ ] A move with a missing required field is refused by the database, not just hidden in the
      UI. Tested by calling `move_deal()` directly.
- [ ] The link page still works for Custom Adventurist. `npm run lint` and `npm run build` pass.
      Deployed to the live URL.
- [ ] How we'll know it's used: `stage_history` rows by people other than the admin, each day in
      the final week.

## Open questions

Answer these before the migration is written.

All answered on 2026-12-09:
- Stages are tracked on each deliverable (see *Deal and deliverable stages*).
- Any team member assigned to a client can move its deals and deliverables.
- The team signs in with email and password (decision 007).
- Included revision rounds apply per video (deliverable).
- The due-date defaults and the film-date suggestion in the stages table are approved as
  written.
- Dependencies: `csv-parse` is added as a dev dependency for the import. shadcn/ui is skipped,
  and the admin stays plain Tailwind.
- e5c4pe tech is a client, the sixth.
- Commission: each deal picks organic (20%) or agency-sourced (30%) as its default. The % can be
  changed per deal.
