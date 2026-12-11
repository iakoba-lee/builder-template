// Agency OS database test: `npm run test:db`.
//
// Runs every migration in supabase/migrations/ against an in-memory Postgres
// (PGlite) with Supabase's auth schema and roles stubbed, then walks a deal
// end to end as different team members. It checks that each stage gate,
// access rule and history stamp in specs/003-agency-os-core.md holds.
// Nothing touches the live database.
//
// Run it after any change to a migration. PGlite is pinned to 0.3.2: 0.3.4
// crashes when PL/pgSQL raises an exception ("setTempRet0").
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MIG = join(dirname(fileURLToPath(import.meta.url)), "..", "supabase", "migrations");
const db = new PGlite();

let failures = 0;
let passes = 0;
const ok = (cond, label) => {
  if (cond) { passes++; console.log("  ok   " + label); }
  else { failures++; console.log("  FAIL " + label); }
};

// --- Supabase stubs -------------------------------------------------------
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.role() returns text language sql stable as $$ select auth.jwt() ->> 'role' $$;
  create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on all functions in schema auth to anon, authenticated, service_role;
  -- Stricter than vanilla Postgres: functions are not executable by everyone
  -- unless a migration grants them. Catches a public page that would break.
  alter default privileges revoke execute on functions from public;
  -- ...but, like this Supabase project, grant new functions to the API roles
  -- only (not service_role). 0013 takes back what anon shouldn't have; 0019
  -- gives the service role what the importer needs.
  alter default privileges grant execute on functions to anon, authenticated;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean);
  create table storage.objects (id uuid default gen_random_uuid(), bucket_id text);
  alter table storage.objects enable row level security;
`);

for (const f of readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort()) {
  if (f.startsWith("0012")) {
    await db.exec(`insert into admin_emails (email) values ('Admin@x.com');`);
  }
  try {
    await db.exec(readFileSync(join(MIG, f), "utf8"));
    console.log("applied " + f);
  } catch (e) {
    console.log("MIGRATION FAILED " + f + ": " + e.message);
    process.exit(1);
  }
}

// --- Helpers --------------------------------------------------------------
let cur = db;
async function as(email, fn) {
  const claims = email === null ? { role: "anon" } : { email, role: "authenticated" };
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.exec(email === null ? `set local role anon` : `set local role authenticated`);
    cur = tx;
    try { return await fn(); } finally { cur = db; }
  });
}
// Simple-protocol queries with inlined literals: PGlite masks trigger errors
// raised under the extended protocol ("cannot drop active portal").
const lit = (v) => v === null || v === undefined ? "null"
  : Array.isArray(v) ? "array[" + v.map(lit).join(",") + "]::text[]"
  : typeof v === "number" ? String(v)
  : "'" + String(v).replace(/'/g, "''") + "'";
const inline = (sql, params = []) => sql.replace(/\$(\d+)/g, (_, n) => lit(params[n - 1]));
const q = async (sql, params) => {
  const results = await cur.exec(inline(sql, params));
  return results[results.length - 1]?.rows ?? [];
};
const one = async (sql, params) => (await q(sql, params))[0];
async function throws(fn) { try { await fn(); return null; } catch (e) { return e.message; } }

// --- Team -----------------------------------------------------------------
const ids = Object.fromEntries((await q(`select slug, id from clients`)).map((r) => [r.slug, r.id]));

// --- Service role (importer) ---------------------------------------------------
// Runs before anything else fires the triggers: PL/pgSQL caches each trigger's
// plan per session, with small SQL helpers folded in, and Postgres only checks
// EXECUTE when the plan is first built. Run later, a missing grant would hide.
console.log("\nService role");
const svc = await db.transaction(async (tx) => {
  await tx.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
  await tx.exec(`set local role service_role`);
  const d = (await tx.exec(inline(`insert into deals (client_id, title, stage, lead_type, external_ref)
    values ($1, 'Imported deal', 'paid', 'organic', 'notion:test:1') returning id, stage, commission_pct`, [ids['e5c4pe-tech']])))[0].rows[0];
  await tx.exec(inline(`insert into deliverables (deal_id, type, stage) values ($1, 'short', 'complete')`, [d.id]));
  await tx.exec(inline(`insert into stage_history (deal_id, client_id, to_stage, source) values ($1, $2, 'paid', 'import')`, [d.id, ids['e5c4pe-tech']]));
  await tx.exec(inline(`update deals set title = 'Imported deal (updated)' where id = $1`, [d.id]));
  return d;
});
ok(svc.stage === "paid" && Number(svc.commission_pct) === 20, "service role can import a deal at any stage (triggers and defaults run)");


ok(Object.keys(ids).length === 6, "six clients seeded");
ok((await one(`select count(*)::int n from client_deal_settings`)).n === 6, "settings for every client");
ok((await one(`select role from team_members where email = 'admin@x.com'`))?.role === "admin",
  "allowlisted admin copied as Agency OS admin");

await db.exec(`
  insert into team_members (email, display_name, role) values
    ('pc@x.com', 'PC', 'partnerships_coordinator'),
    ('em@x.com', 'EM', 'editing_manager'),
    ('ed@x.com', 'Editor', 'editor'),
    ('pa@x.com', 'PA', 'posting_assistant'),
    ('other@x.com', 'Other PC', 'partnerships_coordinator');
  insert into team_member_clients select tm.id, c.id from team_members tm, clients c
    where tm.email in ('pc@x.com','em@x.com','ed@x.com','pa@x.com') and c.slug = 'customadventurist';
  insert into team_member_clients select tm.id, c.id from team_members tm, clients c
    where tm.email = 'other@x.com' and c.slug = 'kimballai';
`);
const member = Object.fromEntries((await q(`select email, id from team_members`)).map((r) => [r.email, r.id]));

// --- Own profile ------------------------------------------------------------
console.log("\nProfile");
await as("pc@x.com", () => q(`select update_own_display_name('PC Updated')`));
ok((await one(`select display_name from team_members where email = 'pc@x.com'`)).display_name === "PC Updated",
  "member can update own display name");
ok((await throws(() => as("pc@x.com", () => q(`select update_own_display_name('  ')`)))) !== null,
  "blank display name rejected");
const roleHack = await as("pc@x.com", () =>
  q(`update team_members set role = 'admin' where email = 'pc@x.com' returning role`));
ok(roleHack.length === 0, "non-admin can't change own role via table update");
ok((await throws(() => as(null, () => q(`select update_own_display_name('Nope')`)))) !== null,
  "anon can't call update_own_display_name");

// --- Public link pages ------------------------------------------------------
const publicClients = await as(null, () => q(`select slug from clients`));
ok(publicClients.length === 1 && publicClients[0].slug === "customadventurist",
  "anon sees only clients with a link page");
ok((await throws(() => as(null, () => q(`select * from deals`)))) !== null, "anon can't read deals");
ok((await throws(() => as(null, () => q(`select resolve_owner(null, 'admin', null)`)))) !== null,
  "anon can't call internal helpers");
ok((await throws(() => as(null, () => q(`select can_access_client(null)`)))) !== null,
  "anon can't call access helpers");
ok((await throws(() => as("pc@x.com", () => q(`select default_deal_due('ar', null::deals)`)))) !== null,
  "signed-in users can't call internal helpers");

// --- Stage 1: New Contact -----------------------------------------------------
console.log("\nPipeline");
const deal = await as("pc@x.com", async () => {
  const org = await one(`insert into organizations (name) values ('Speedtest (Ookla)') returning id`);
  const contact = await one(`insert into contacts (organization_id, name, email) values ($1, 'Brand Person', 'brand@example.com') returning id`, [org.id]);
  return one(`insert into deals (client_id, title, stage, brand_org_id, contact_id)
              values ($1, 'CA: Speedtest (Ookla)', 'paid', $2, $3) returning id, stage, created_by`,
    [ids.customadventurist, org.id, contact.id]);
});
ok(deal.stage === "new_contact", "API insert is forced to New Contact");
ok(deal.created_by === member["pc@x.com"], "created_by stamped");

let res = await as("pc@x.com", () => one(`select move_deal($1, 'negotiating') r`, [deal.id]));
ok(res.r.ok === false && res.r.missing.includes("Gmail thread link") && res.r.missing.includes("First reply sent")
   && res.r.missing.includes("Deliverable requested") && res.r.missing.includes("Source")
   && !res.r.missing.includes("Channel") && res.r.missing.includes("Referral or organic"),
  "gate refuses with missing list: " + JSON.stringify(res.r.missing));
ok((await one(`select count(*)::int n from stage_history where deal_id = $1`, [deal.id])).n === 0,
  "refused move writes no history");

const direct = await throws(() => as("pc@x.com", () => q(`update deals set stage = 'negotiating' where id = $1`, [deal.id])));
ok(direct?.includes("move_deal"), "direct stage update refused: " + direct);

const otherSees = await as("other@x.com", () => q(`select id from deals where id = $1`, [deal.id]));
ok(otherSees.length === 0, "member of another client can't see the deal");
ok((await throws(() => as("other@x.com", () => q(`select move_deal($1, 'lost', 'x', null, null, 'other')`, [deal.id])))) !== null,
  "member of another client can't move it");

await as("pc@x.com", async () => {
  await q(`update deals set direction = 'inbound', channel = 'email', lead_type = 'referral', gmail_thread_url = 'https://mail/1',
           deliverable_requested = array['long_form','short_youtube'] where id = $1`, [deal.id]);
  await q(`insert into deal_checks (deal_id, key) values ($1, 'first_reply_sent'), ($1, 'lead_fit')`, [deal.id]);
});
res = await as("pc@x.com", () => one(`select move_deal($1, 'negotiating') r`, [deal.id]));
ok(res.r.ok === true, "New Contact → Negotiating once the gate is met");
let cm = await one(`select commission_pct, commission_source from deals where id = $1`, [deal.id]);
ok(Number(cm.commission_pct) === 30 && cm.commission_source === "agency_sourced", "referral sets commission to 30%");
await as("pc@x.com", () => q(`update deals set lead_type = 'organic' where id = $1`, [deal.id]));
cm = await one(`select commission_pct, commission_source from deals where id = $1`, [deal.id]);
ok(Number(cm.commission_pct) === 20 && cm.commission_source === "organic", "switching to organic sets 20%");
await as("pc@x.com", () => q(`update deals set commission_pct = 25 where id = $1`, [deal.id]));
ok(Number((await one(`select commission_pct from deals where id = $1`, [deal.id])).commission_pct) === 25, "commission % can still be set by hand");
await as("pc@x.com", () => q(`update deals set lead_type = 'referral' where id = $1`, [deal.id]));
const h = await one(`select moved_by, moved_by_email, from_stage, to_stage from stage_history where deal_id = $1`, [deal.id]);
ok(h.moved_by === member["pc@x.com"] && h.moved_by_email === "pc@x.com" && h.to_stage === "negotiating",
  "move logged with who and when");
const d1 = await one(`select owner_role, owner_member_id, next_due_on from deals where id = $1`, [deal.id]);
ok(d1.owner_role === "partnerships_coordinator" && d1.owner_member_id === member["pc@x.com"] && d1.next_due_on,
  "owner and due date set on move");

// --- Stage 2: Negotiating -----------------------------------------------------
await as("pc@x.com", () => q(`update deals set deliverables_agreed = '1 integration + 1 short', video_length = '60-90s',
  rate = 3000, usage_rights_none = true, post_deadline = current_date + 30, revision_limit = 1,
  extra_revision_fee = 250, payment_terms = 'Net 30' where id = $1`, [deal.id]));
const pcApprove = await throws(() => as("pc@x.com", () => q(`insert into deal_checks (deal_id, key) values ($1, 'rate_approved')`, [deal.id])));
ok(pcApprove !== null, "coordinator can't approve the rate");
await as("admin@x.com", () => q(`insert into deal_checks (deal_id, key) values ($1, 'rate_approved')`, [deal.id]));
res = await as("pc@x.com", () => one(`select move_deal($1, 'deal_made') r`, [deal.id]));
ok(res.r.ok === true, "Negotiating → Deal Made after admin approves rate");

// --- Stage 3: Deal Made -------------------------------------------------------
res = await as("admin@x.com", () => one(`select move_deal($1, 'in_production') r`, [deal.id]));
ok(res.r.ok === false && res.r.missing.includes("At least one deliverable"), "Deal Made needs a deliverable");
const [long, short] = await as("admin@x.com", async () => {
  await q(`insert into invoices (deal_id, number, url, amount, issued_on, due_on)
           values ($1, 'INV-1', 'https://inv/1', 3000, current_date, current_date + 30)`, [deal.id]);
  await q(`update deals set no_contract = true, deal_value = 3000, commission_source = 'organic',
           commission_pct = 20, close_date = current_date, physical_product = false where id = $1`, [deal.id]);
  const a = await one(`insert into deliverables (deal_id, type, stage) values ($1, 'long_form', 'posted') returning id, stage, client_id`, [deal.id]);
  const b = await one(`insert into deliverables (deal_id, type) values ($1, 'short') returning id, stage`, [deal.id]);
  return [a, b];
});
ok(long.stage === null, "API can't set a deliverable's stage on insert");
ok(long.client_id === ids.customadventurist, "deliverable inherits client from deal");
res = await as("admin@x.com", () => one(`select move_deal($1, 'awaiting_shipment') r`, [deal.id]));
ok(res.r.ok === false, "no physical product can't go to Awaiting Shipment");
res = await as("admin@x.com", () => one(`select move_deal($1, 'in_production') r`, [deal.id]));
ok(res.r.ok === true, "Deal Made → In production");
const started = await q(`select stage, owner_role, owner_member_id from deliverables where deal_id = $1`, [deal.id]);
ok(started.every((s) => s.stage === "scripted" && s.owner_role === "brand_manager" && s.owner_member_id === member["admin@x.com"]),
  "deliverables start at Scripted, owned by script owner (admin fallback for Brand Manager)");

// --- Deliverable walk ---------------------------------------------------------
console.log("\nProduction and review");
const mv = (email, id, to, extra = "") => as(email, () => one(`select move_deliverable($1, $2 ${extra}) r`, [id, to]));
const tick = (email, id, keys) => as(email, () => q(
  `insert into deal_checks (deal_id, deliverable_id, key) select $1, $2, unnest($3::text[])`, [deal.id, id, keys]));

async function toSentToBrand(id) {
  await as("admin@x.com", () => q(`update deliverables set script_url = 'https://doc' where id = $1`, [id]));
  await tick("admin@x.com", id, ["script_requirements_covered", "script_internal_approved"]);
  ok((await mv("admin@x.com", id, "ready_to_film")).r.ok, "Scripted → Ready to be Filmed");
  await as("pc@x.com", () => q(`update deliverables set planned_film_on = current_date + 2, footage_url = 'https://drive',
    filmed_on = current_date where id = $1`, [id]));
  ok((await mv("pc@x.com", id, "sent_to_editing")).r.ok, "Ready to be Filmed → Sent to Editing (moved for the creator)");
  await tick("em@x.com", id, ["footage_usable"]);
  await as("em@x.com", () => q(`update deliverables set editor_member_id = $2, draft_due_on = current_date + 3 where id = $1`, [id, member["ed@x.com"]]));
  ok((await mv("em@x.com", id, "editor_assigned")).r.ok, "Sent to Editing → Editor Assigned");
  const owner = await one(`select owner_member_id from deliverables where id = $1`, [id]);
  ok(owner.owner_member_id === member["ed@x.com"], "editor stage owned by the assigned editor");
  await as("em@x.com", () => q(`update deliverables set draft_url = 'https://draft' where id = $1`, [id]));
  ok((await mv("em@x.com", id, "draft_completed")).r.ok, "Editor Assigned → Draft Completed");
  await tick("em@x.com", id, ["qc_length", "qc_requirements", "qc_disclosure", "qc_links"]);
  ok((await mv("em@x.com", id, "bm_review")).r.ok, "Draft Completed → Brand Manager Review");
}

await toSentToBrand(long.id);
// Internal fix loop clears QC.
res = await mv("admin@x.com", long.id, "editor_assigned");
ok(res.r.ok === false && res.r.missing.includes("Fix notes for the editor"), "internal fix needs notes");
res = await as("admin@x.com", () => one(`select move_deliverable($1, 'editor_assigned', 'Tighten the intro') r`, [long.id]));
ok(res.r.ok, "BM Review → Editor Assigned with notes");
ok((await one(`select count(*)::int n from deal_checks where deliverable_id = $1 and key like 'qc_%'`, [long.id])).n === 0,
  "internal fix clears the QC checks");
ok((await mv("em@x.com", long.id, "draft_completed")).r.ok, "back to Draft Completed");
res = await mv("em@x.com", long.id, "bm_review");
ok(res.r.ok === false, "QC must be redone after an internal fix");
await tick("em@x.com", long.id, ["qc_length", "qc_requirements", "qc_disclosure", "qc_links"]);
ok((await mv("em@x.com", long.id, "bm_review")).r.ok, "QC redone → BM Review");
await tick("admin@x.com", long.id, ["draft_sent_to_brand"]);
ok((await mv("admin@x.com", long.id, "sent_to_brand")).r.ok, "BM Review → Sent to Brand");

// Round 1: edit only.
res = await mv("admin@x.com", long.id, "revision_edit");
ok(res.r.ok === false, "a round needs the brand's notes");
res = await as("admin@x.com", () => one(`select move_deliverable($1, 'revision_edit', null, null, null, array['Fix logo', ' ', 'Louder VO']) r`, [long.id]));
ok(res.r.ok, "Sent to Brand → In Revision: Edit (round 1)");
let r1 = await one(`select * from revision_rounds where deliverable_id = $1 and round_number = 1`, [long.id]);
ok(r1.type === "edit_only" && r1.requested_at && !r1.billable, "round 1: edit only, requested_at stamped, not billable");
ok((await one(`select count(*)::int n from revision_items where round_id = $1`, [r1.id])).n === 2, "blank notes dropped, 2 items saved");
res = await mv("admin@x.com", long.id, "sent_to_brand");
ok(res.r.ok === false && res.r.missing.includes("Every brand note addressed"), "round can't go back until every note is addressed");
const forge = await throws(() => as("admin@x.com", () => q(`update revision_rounds set sent_back_at = now() where id = $1`, [r1.id])));
ok(forge !== null, "round dates can't be typed in");
await as("em@x.com", async () => {
  await q(`update revision_rounds set revised_draft_url = 'https://draft2', review_checked_at = now() where id = $1`, [r1.id]);
  await q(`update revision_items set addressed_at = now() where round_id = $1`, [r1.id]);
});
r1 = await one(`select review_checked_by from revision_rounds where id = $1`, [r1.id]);
ok(r1.review_checked_by === member["em@x.com"], "who checked the revised draft is stamped");
ok((await mv("em@x.com", long.id, "sent_to_brand")).r.ok, "In Revision: Edit → Sent to Brand");

// Round 2: re-film, past the limit of 1 → billable.
res = await as("admin@x.com", () => one(`select move_deliverable($1, 'revision_refilm', null, null, null, array['Re-shoot unboxing']) r`, [long.id]));
ok(res.r.ok, "Sent to Brand → In Revision: Re-film (round 2)");
r1 = await one(`select brand_replied_at, sent_back_at from revision_rounds where deliverable_id = $1 and round_number = 1`, [long.id]);
ok(r1.sent_back_at && r1.brand_replied_at, "round 1 sent_back_at and brand_replied_at stamped");
let r2 = await one(`select * from revision_rounds where deliverable_id = $1 and round_number = 2`, [long.id]);
ok(r2.type === "refilm_edit" && r2.billable === true, "round 2 is re-film and billable (limit 1)");
const own = await one(`select owner_role, owner_member_id from deliverables where id = $1`, [long.id]);
ok(own.owner_role === "creator" && own.owner_member_id === null, "re-film owned by the creator role");
await as("pc@x.com", () => q(`update revision_rounds set new_footage_url = 'https://drive2' where id = $1`, [r2.id]));
ok((await mv("pc@x.com", long.id, "revision_edit")).r.ok, "Re-film → Edit");
await as("em@x.com", async () => {
  await q(`update revision_rounds set revised_draft_url = 'https://draft3', review_checked_at = now() where id = $1`, [r2.id]);
  await q(`update revision_items set addressed_at = now() where round_id = $1`, [r2.id]);
});
ok((await mv("em@x.com", long.id, "sent_to_brand")).r.ok, "Edit → Sent to Brand");
r2 = await one(`select refilm_done_at, sent_back_at from revision_rounds where id = $1`, [r2.id]);
ok(r2.refilm_done_at && r2.sent_back_at, "round 2 refilm_done_at and sent_back_at stamped");
ok((await mv("admin@x.com", long.id, "accepted")).r.ok, "Sent to Brand → Accepted");

async function finish(id) {
  await as("admin@x.com", () => q(`update deliverables set approval_email_url = 'https://mail/ok', post_on = current_date + 1,
    final_file_url = 'https://final', caption = 'c', title = 't', required_platforms = array['youtube','instagram'] where id = $1`, [id]));
  ok((await mv("admin@x.com", id, "posted")).r.ok, "Accepted → Posted");
  await as("pa@x.com", () => q(`insert into deliverable_posts (deliverable_id, platform, live_url) values ($1, 'youtube', 'https://yt')`, [id]));
  res = await mv("pa@x.com", id, "complete");
  ok(res.r.ok === false && res.r.missing.includes("Live link on every required platform"), "posting needs a link per platform");
  await as("pa@x.com", () => q(`insert into deliverable_posts (deliverable_id, platform, live_url) values ($1, 'instagram', 'https://ig')`, [id]));
  await tick("pa@x.com", id, ["links_emailed_to_brand"]);
  ok((await mv("pa@x.com", id, "complete")).r.ok, "Posted → complete");
}
await finish(long.id);
ok((await one(`select stage from deals where id = $1`, [deal.id])).stage === "in_production", "deal waits for the other deliverable");

// Short goes straight through with first-draft approval (0 rounds).
await toSentToBrand(short.id);
await tick("admin@x.com", short.id, ["draft_sent_to_brand"]);
ok((await mv("admin@x.com", short.id, "sent_to_brand")).r.ok, "short → Sent to Brand");
ok((await mv("admin@x.com", short.id, "accepted")).r.ok, "short approved first time");
await finish(short.id);
ok((await one(`select count(*)::int n from revision_rounds where deliverable_id = $1`, [short.id])).n === 0, "short has 0 rounds");
const ar = await one(`select stage, owner_role from deals where id = $1`, [deal.id]);
ok(ar.stage === "ar", "last deliverable posted moves the deal to AR");
ok((await one(`select source from stage_history where deal_id = $1 and to_stage = 'ar'`, [deal.id])).source === "system", "AR move logged as system");

// --- Payment ------------------------------------------------------------------
console.log("\nPayment and archive");
res = await as("admin@x.com", () => one(`select move_deal($1, 'paid') r`, [deal.id]));
ok(res.r.ok === false && res.r.missing.includes("Payment received in full"), "AR needs full payment");
const badPay = await throws(() => as("admin@x.com", () => q(`insert into payments (invoice_id, amount, received_on, method)
  select id, 1000, current_date, 'other_platform' from invoices where deal_id = $1`, [deal.id])));
ok(badPay !== null, "'other platform' requires its name");
await as("admin@x.com", async () => {
  await q(`insert into payments (invoice_id, amount, received_on, method, method_other)
           select id, 1000, current_date, 'other_platform', 'Upfluence' from invoices where deal_id = $1`, [deal.id]);
  await q(`insert into payments (invoice_id, amount, received_on, method)
           select id, 2000, current_date, 'bank_transfer' from invoices where deal_id = $1`, [deal.id]);
  await q(`update deals set commission_amount = 600, payout_pending = true where id = $1`, [deal.id]);
});
res = await as("admin@x.com", () => one(`select move_deal($1, 'paid') r`, [deal.id]));
ok(res.r.ok, "partial payments add up → Paid");
ok((await one(`select closed_at from deals where id = $1`, [deal.id])).closed_at, "closed_at stamped");

await db.query(`update deals set closed_at = now() - interval '31 days' where id = $1`, [deal.id]);
const upd = await as("admin@x.com", async () => (await cur.exec(inline(`update deals set title = 'changed' where id = $1`, [deal.id])))[0]);
ok(upd.affectedRows === 0, "archived deal is read-only");

// --- Audit, history -----------------------------------------------------------
console.log("\nHistory");
ok((await one(`select count(*)::int n from deal_changes where deal_id = $1 and op = 'update' and field = 'gmail_thread_url'`, [deal.id])).n === 1,
  "field changes logged one row per field");
const hist = await throws(() => db.query(`update stage_history set note = 'x' where deal_id = $1`, [deal.id]));
ok(hist?.includes("append-only"), "stage history can't be rewritten, even by the owner");
const histApi = await throws(() => as("admin@x.com", () => q(`insert into stage_history (deal_id, client_id, to_stage) values ($1, $2, 'paid')`, [deal.id, ids.customadventurist])));
ok(histApi !== null, "API can't write stage history");

// --- Second deal: lost, physical product, late deliverable --------------------
console.log("\nOther paths");
const d2 = await as("pc@x.com", () => one(`insert into deals (client_id, title) values ($1, 'CA: Gadget') returning id`, [ids.customadventurist]));
res = await as("pc@x.com", () => one(`select move_deal($1, 'lost') r`, [d2.id]));
ok(res.r.ok === false && res.r.missing.length === 2, "Lost needs a reason and a note");
res = await as("pc@x.com", () => one(`select move_deal($1, 'lost', 'Went silent after 3 follow-ups', null, null, 'brand_silent') r`, [d2.id]));
ok(res.r.ok, "New Contact → Lost with reason");
const ovr = await throws(() => as("pc@x.com", () => q(`select move_deal($1, 'negotiating', 'oops', null, null, null, true)`, [d2.id])));
ok(ovr !== null, "only admins can override");
res = await as("admin@x.com", () => one(`select move_deal($1, 'deal_made', 'Brand came back', null, null, null, true) r`, [d2.id]));
ok(res.r.ok, "admin override moves without the gate");
const d2row = await one(`select stage, closed_at from deals where id = $1`, [d2.id]);
ok(d2row.stage === "deal_made" && d2row.closed_at === null, "override out of Lost reopens it");
ok((await one(`select source from stage_history where deal_id = $1 order by id desc limit 1`, [d2.id])).source === "override", "override logged as override");
await db.query(`update deals set physical_product = true where id = $1`, [d2.id]);
res = await as("admin@x.com", () => one(`select move_deal($1, 'awaiting_shipment', 'skip gate', null, null, null, true) r`, [d2.id]));
res = await as("admin@x.com", () => one(`select move_deal($1, 'in_production', 'skip gate', null, null, null, true) r`, [d2.id]));
const late = await as("pc@x.com", () => one(`insert into deliverables (deal_id, type) values ($1, 'tiktok') returning id`, [d2.id]));
ok((await one(`select stage from deliverables where id = $1`, [late.id])).stage === "scripted", "deliverable added mid-production starts at Scripted");

// Due-date default with no post deadline falls back to today + 3, not today.
const due = await one(`select next_due_on - agency_today() as diff from deliverables where id = $1`, [late.id]);
ok(due.diff === 3, "no post deadline: Scripted due in 3 days");

// --- Creator accounts (0016) --------------------------------------------------
console.log("\nCreators");
await db.exec(`
  insert into team_members (email, display_name, role) values
    ('cr@x.com', 'Creator CA', 'creator'), ('cr2@x.com', 'Creator KAI', 'creator');
  insert into team_member_clients select tm.id, c.id from team_members tm, clients c
    where (tm.email = 'cr@x.com' and c.slug = 'customadventurist')
       or (tm.email = 'cr2@x.com' and c.slug = 'kimballai');
`);
const lead = await as("pc@x.com", () => one(`insert into deals (client_id, title) values ($1, 'CA: Early lead') returning id`, [ids.customadventurist]));

for (const [table, label] of [["deals", "deals"], ["contacts", "brand contacts"], ["organizations", "brands"],
  ["invoices", "invoices"], ["stage_history", "history"], ["deal_changes", "change log"], ["client_deal_settings", "client settings"]]) {
  const rows = await as("cr@x.com", () => q(`select 1 from ${table}`));
  ok(rows.length === 0, `creator can't read ${label} directly`);
}
const crTeam = await as("cr@x.com", () => q(`select email from team_members`));
ok(crTeam.length === 1 && crTeam[0].email === "cr@x.com", "creator sees only their own team row (no team emails)");
ok((await as("pc@x.com", () => q(`select 1 from organizations`))).length > 0, "staff still read brands");

const crDeals = await as("cr@x.com", () => q(`select id, stage, deal_value, agency_fee, creator_cut from creator_deals()`));
const crIds = crDeals.map((r) => r.id);
ok(crIds.includes(deal.id) && crIds.includes(d2.id), "creator_deals lists their confirmed deals");
ok(!crIds.includes(lead.id), "creator_deals hides leads before Deal Made");
const paidRow = crDeals.find((r) => r.id === deal.id);
ok(Number(paidRow.agency_fee) === 600 && Number(paidRow.creator_cut) === 2400, "creator sees their cut and the agency fee");
ok((await as("cr2@x.com", () => q(`select 1 from creator_deals()`))).length === 0, "another client's creator sees none of it");
ok((await as("pc@x.com", () => q(`select 1 from creator_deals()`))).length === 0, "creator_deals is empty for staff");

// Admin view-as: optional p_as_member_id on creator read RPCs.
const crMemberId = (await one(`select id from team_members where email = 'cr@x.com'`)).id;
const adminAsCr = await as("admin@x.com", () =>
  q(`select id from creator_deals($1)`, [crMemberId]));
ok(adminAsCr.some((r) => r.id === deal.id), "admin can read creator_deals for a creator");
ok((await as("pc@x.com", () => q(`select 1 from creator_deals($1)`, [crMemberId]))).length === 0,
  "non-admin cannot pass p_as_member_id to creator_deals");
ok((await as("admin@x.com", () => q(`select 1 from creator_deliverables($1)`, [crMemberId]))).length > 0,
  "admin can read creator_deliverables for a creator");
ok((await as("admin@x.com", () => q(`select 1 from creator_deal_metrics($1)`, [crMemberId]))).length > 0,
  "admin can read creator_deal_metrics for a creator");

// Filming hand-off: Ready to be Filmed → Sent to Editing, by the creator.
await as("admin@x.com", () => q(`select move_deliverable($1, 'ready_to_film', 'test setup', null, null, null, true)`, [late.id]));
const crDlv = await as("cr@x.com", () => q(`select id, stage, missing from creator_deliverables() where id = $1`, [late.id]));
ok(crDlv.length === 1 && crDlv[0].missing.includes("Footage drive link"), "creator sees what their step still needs");
res = await as("cr@x.com", () => one(`select move_deliverable($1, 'sent_to_editing') r`, [late.id]));
ok(res.r.ok === false, "creator's move is still gated");
await as("cr@x.com", () => q(`select creator_update_filming($1, current_date, 'https://drive/f', current_date)`, [late.id]));
res = await as("cr@x.com", () => one(`select move_deliverable($1, 'sent_to_editing') r`, [late.id]));
ok(res.r.ok === true, "creator moves their own video to editing once filmed");
ok((await one(`select moved_by from stage_history where deliverable_id = $1 order by id desc limit 1`, [late.id])).moved_by
  === (await one(`select id from team_members where email = 'cr@x.com'`)).id, "creator's move logged under their name");
ok((await throws(() => as("cr@x.com", () => q(`select move_deliverable($1, 'editor_assigned')`, [late.id])))) !== null,
  "creator can't move editing stages");
ok((await throws(() => as("cr@x.com", () => q(`select creator_update_filming($1, current_date, 'x', current_date)`, [late.id])))) !== null,
  "creator can't edit filming once it's handed off");
ok((await throws(() => as("cr@x.com", () => q(`select move_deal($1, 'lost', 'x', null, null, 'other')`, [d2.id])))) !== null,
  "creator can't move deals");
const crUpd = await as("cr@x.com", async () => (await cur.exec(inline(`update deals set title = 'hacked' where id = $1`, [d2.id])))[0]);
ok(crUpd.affectedRows === 0, "creator can't edit deals directly");
ok((await throws(() => as("cr2@x.com", () => q(`select creator_update_filming($1, current_date, 'x', current_date)`, [late.id])))) !== null,
  "another client's creator can't touch the video");

// Re-film hand-off.
await as("admin@x.com", () => q(`select move_deliverable($1, 'sent_to_brand', 'test setup', null, null, null, true)`, [late.id]));
await as("admin@x.com", () => q(`select move_deliverable($1, 'revision_refilm', 'test setup', null, null, array['Reshoot intro'], true)`, [late.id]));
const crRound = await as("cr@x.com", () => one(`select current_round_notes from creator_deliverables() where id = $1`, [late.id]));
ok(crRound.current_round_notes?.[0] === "Reshoot intro", "creator sees the brand's re-film notes");
await as("cr@x.com", () => q(`select creator_set_refilm_footage($1, 'https://drive/new')`, [late.id]));
res = await as("cr@x.com", () => one(`select move_deliverable($1, 'revision_edit') r`, [late.id]));
ok(res.r.ok === true, "creator hands re-filmed footage to the editor");

// Dashboard numbers: every deal counted (leads and Lost too), no names.
const metrics = await as("cr@x.com", () => q(`select * from creator_deal_metrics()`));
const caDeals = (await one(`select count(*)::int n from deals where client_id = $1`, [ids.customadventurist])).n;
ok(metrics.length === caDeals, "creator metrics count every deal, leads included");
ok(metrics.every((m) => !("title" in m) && !("brand_name" in m)), "creator metrics carry no titles or brands");
ok(metrics.some((m) => m.stage === "new_contact" && m.closed_on === null), "leads have no close date");
ok(metrics.some((m) => m.stage === "paid" && m.closed_on !== null && m.lead_type === "referral" && Number(m.received) === 3000),
  "closed deals carry close date, referral flag and money received");
ok((await as("cr2@x.com", () => q(`select 1 from creator_deal_metrics()`))).length === 0, "another client's creator gets no metrics");
ok((await as("pc@x.com", () => q(`select 1 from creator_deal_metrics()`))).length === 0, "creator metrics are empty for staff");

// Product arrival.
const ship = await as("pc@x.com", () => one(`insert into deals (client_id, title) values ($1, 'CA: Gadget 2') returning id`, [ids.customadventurist]));
await db.query(`update deals set physical_product = true where id = $1`, [ship.id]);
for (const st of ["negotiating", "deal_made", "awaiting_shipment"]) {
  await as("admin@x.com", () => q(`select move_deal($1, $2, 'test setup', null, null, null, true)`, [ship.id, st]));
}
await as("cr@x.com", () => q(`select creator_confirm_arrival($1, current_date)`, [ship.id]));
ok((await one(`select product_arrived_on from deals where id = $1`, [ship.id])).product_arrived_on !== null,
  "creator confirms the product arrived");

// --- Rollback ---------------------------------------------------------------
// The undo script must leave the public link page working.
console.log("\nRollback");
const before = await as(null, () => q(`select count(*)::int n from links where client_id = $1`, [ids.customadventurist]));
await db.exec(readFileSync(join(MIG, "..", "rollbacks", "0010-0018_agency_os_down.sql"), "utf8"));
const after = await as(null, () => q(`select count(*)::int n from links where client_id = $1`, [ids.customadventurist]));
ok(before[0].n > 0 && after[0].n === before[0].n, "after rollback, the public page still reads its links");
const pub = await as(null, () => q(`select slug from clients`));
ok(pub.length === 1 && pub[0].slug === "customadventurist", "after rollback, only Custom Adventurist remains, readable by the public");
ok((await one(`select to_regclass('public.deals') t`)).t === null, "after rollback, Agency OS tables are gone");
const col = await one(`select count(*)::int n from information_schema.columns where table_name = 'clients' and column_name = 'link_page_enabled'`);
ok(col.n === 0, "after rollback, clients is back to its old shape");

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
