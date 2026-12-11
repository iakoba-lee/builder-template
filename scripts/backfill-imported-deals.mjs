// One-off fill-in for deals imported from Notion (Jacob, 2026-12-10). It only
// fills blanks; it never overwrites a value someone has set in Agency OS.
//
//   node scripts/backfill-imported-deals.mjs            # dry run: counts only
//   node scripts/backfill-imported-deals.mjs --commit   # write
//
// Decisions (Jacob, 2026-12-10):
//   1. Custom Adventurist and Ben Kimball AI: every deal is 20%, referral or
//      not, so their referral rate is set to 20%. Their deals with no lead
//      type become organic. (Jacob will list the BKAI referrals separately.)
//   2. Michael Rizzo: Outreach = Yes is a referral (30%), No is organic (20%).
//   3. New Contact / Negotiating leads with no due date: Lost ("brand went
//      silent") when first contact was over 90 days ago; the rest are due in
//      7 days.
//   4. Iron Rod closed deals with no deliverable type: the card name's code
//      (- S short, - L long-form, MR midroll) plus where it was posted: links
//      on 2+ platforms = cross-posted short, 1 = a short on that platform,
//      none = left blank.
//   5. Closed deals with no value: the price in the card name ("- $700").
//   6. Iron Rod deals the importer guessed as a YouTube Short ("Short Form" in
//      Length, no platform named): where the posted links say otherwise, use
//      the links. Only deals still holding exactly that guess are changed.

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "csv-parse/sync";
import { createClient } from "@supabase/supabase-js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const COMMIT = process.argv.includes("--commit");
const CONFIRMED = ["deal_made", "awaiting_shipment", "in_production", "ar", "paid"];
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date());
const shift = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const DUE = shift(TODAY, 7);
const STALE_BEFORE = shift(TODAY, -90);

const env = Object.fromEntries(
  readFileSync(join(ROOT, ".env.local"), "utf8")
    .split("\n")
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

async function must(promise, what) {
  const { data, error } = await promise;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

async function all(table, columns, filter = (q) => q) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const page = await must(filter(db.from(table).select(columns)).order("id").range(from, from + 999), table);
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

// --- Notion rows, matched to deals the way the importer keyed them -----------

const text = (v) => (String(v ?? "").trim() || null);
const firstUrl = (raw) => String(raw ?? "").match(/https?:\/\/[^\s)>\]"]+/)?.[0] ?? null;
const refFor = (board, row) =>
  `notion:${board}:${createHash("sha256")
    .update([board, text(row["Gmail Thread URL"]) ?? text(row["Conversation Link"]) ?? "", text(row.Name) ?? ""].join("|"))
    .digest("hex")
    .slice(0, 20)}`;
const readBoard = (board, file) => {
  const rows = parse(readFileSync(join(ROOT, "import-data", file), "utf8"), {
    columns: true, bom: true, skip_empty_lines: true, relax_column_count: true,
  });
  return new Map(rows.filter((r) => text(r.Name)).map((r) => [refFor(board, r), r]));
};
const rizzo = readBoard("michael_rizzo", "Private & Shared 3/Michael Rizzo Deal Tracker 01cd98eb56cd4d949cf6a5b160a33909_all.csv");
const ironRod = readBoard("iron_rod", "Private & Shared/The Iron Rod 303bd52b7b9b80a4b2f1e06470772be3_all.csv");

function deliverableFromCard(row) {
  const name = text(row.Name) ?? "";
  const length = (text(row.Length) ?? "").toLowerCase();
  const code = name.match(/\s-\s?(\d?S\d?|L|LV|LF|SV|MR|Midroll)\b/i)?.[1]?.toUpperCase() ?? "";
  if (/MR|MIDROLL/.test(code) || /midroll/.test(length)) return ["midroll"];
  if (/^L/.test(code) || /long/.test(length)) return ["long_form"];
  if (/S/.test(code) || /short/.test(length)) {
    const platforms = [
      ["youtube", firstUrl(row["YouTube Link"])],
      ["instagram", firstUrl(row["Instagram Link"])],
      ["tiktok", firstUrl(row["TikTok Link"])],
    ].filter(([, url]) => url).map(([p]) => p);
    if (platforms.length >= 2) return ["cross_posted_short"];
    if (platforms.length === 1) return [`short_${platforms[0]}`];
  }
  return null;
}

const priceInName = (name) => {
  const m = String(name ?? "").match(/\$\s?([\d,]+(?:\.\d+)?)/);
  const n = m ? Number(m[1].replace(/,/g, "")) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

// --- Plan ----------------------------------------------------------------------

const clients = await must(db.from("clients").select("id, slug"), "clients");
const slugOf = new Map(clients.map((c) => [c.id, c.slug]));
const idOf = (slug) => clients.find((c) => c.slug === slug)?.id;
const deals = await all(
  "deals",
  "id, client_id, title, stage, lead_type, next_due_on, created_at, deal_value, deliverable_requested, external_ref",
);

const plan = { settings: [], leadType: [], lost: [], due: [], deliverable: [], value: [], shortFix: [] };

for (const slug of ["customadventurist", "benkimballai"]) plan.settings.push(slug);

for (const d of deals) {
  const slug = slugOf.get(d.client_id);
  if (d.lead_type == null) {
    if (slug === "customadventurist" || slug === "benkimballai") plan.leadType.push([d, "organic"]);
    if (slug === "client-m") {
      const row = rizzo.get(d.external_ref);
      if (row) plan.leadType.push([d, /^(yes|true|checked)$/i.test(text(row.Outreach) ?? "") ? "referral" : "organic"]);
    }
  }
  if (["new_contact", "negotiating"].includes(d.stage) && !d.next_due_on) {
    const firstContact = d.created_at
      ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date(d.created_at))
      : TODAY;
    if (firstContact < STALE_BEFORE) plan.lost.push([d, firstContact]);
    else plan.due.push(d);
  }
  if (CONFIRMED.includes(d.stage) && d.external_ref?.startsWith("notion:iron_rod:")) {
    const row = ironRod.get(d.external_ref);
    if (row && !(d.deliverable_requested ?? []).length) {
      const keys = deliverableFromCard(row);
      if (keys) plan.deliverable.push([d, keys]);
    }
  }
  if (d.external_ref?.startsWith("notion:iron_rod:") && JSON.stringify(d.deliverable_requested) === '["short_youtube"]') {
    const row = ironRod.get(d.external_ref);
    const keys = row && deliverableFromCard(row);
    if (keys && keys[0] !== "short_youtube" && keys[0].includes("short")) plan.shortFix.push([d, keys]);
  }
  if (CONFIRMED.includes(d.stage) && d.deal_value == null) {
    const v = priceInName(d.title);
    if (v) plan.value.push([d, v]);
  }
}

const bySlug = (list) => {
  const m = {};
  for (const item of list) {
    const d = Array.isArray(item) ? item[0] : item;
    const k = slugOf.get(d.client_id);
    m[k] = (m[k] ?? 0) + 1;
  }
  return m;
};
console.log(`Today ${TODAY}; stale = first contact before ${STALE_BEFORE}; new due date ${DUE}\n`);
console.log(`1. Referral rate set to 20% for: ${plan.settings.join(", ")}`);
console.log(`2. Referral or organic set on ${plan.leadType.length} deals:`, bySlug(plan.leadType),
  `· Client M referrals: ${plan.leadType.filter(([d, t]) => slugOf.get(d.client_id) === "client-m" && t === "referral").length}`);
console.log(`3. Stale leads marked Lost: ${plan.lost.length}`, bySlug(plan.lost));
console.log(`   Leads given a due date of ${DUE}: ${plan.due.length}`, bySlug(plan.due));
console.log(`4. Deliverable type filled on ${plan.deliverable.length} closed Iron Rod deals:`);
for (const [d, k] of plan.deliverable) console.log(`   - ${d.title} → ${k.join(", ")}`);
console.log(`5. Deal value from the card name on ${plan.value.length} deals:`);
for (const [d, v] of plan.value) console.log(`   - ${d.title} → $${v}`);

const fixCounts = {};
for (const [, k] of plan.shortFix) fixCounts[k[0]] = (fixCounts[k[0]] ?? 0) + 1;
console.log(`6. YouTube Short guesses corrected from posted links: ${plan.shortFix.length}`, fixCounts);

if (!COMMIT) {
  console.log("\nDry run: nothing written. Re-run with --commit.");
  process.exit(0);
}

// --- Write ---------------------------------------------------------------------

let failed = 0;
const attempt = async (what, fn) => {
  try { await fn(); } catch (e) { failed++; console.error(`FAILED ${what}: ${e.message}`); }
};

for (const slug of plan.settings) {
  await attempt(`settings ${slug}`, () =>
    must(db.from("client_deal_settings").upsert({ client_id: idOf(slug), commission_agency_pct: 20 }, { onConflict: "client_id" }), "settings"));
}

// Same lead type, one update per group (the commission trigger sets the %).
const groups = new Map();
for (const [d, t] of plan.leadType) {
  const key = `${d.client_id}|${t}`;
  groups.set(key, [...(groups.get(key) ?? []), d.id]);
}
for (const [key, ids] of groups) {
  const lead = key.split("|")[1];
  for (let i = 0; i < ids.length; i += 200) {
    await attempt(`lead type ${key}`, () =>
      must(db.from("deals").update({ lead_type: lead }).in("id", ids.slice(i, i + 200)).is("lead_type", null), "lead type"));
  }
}

for (const [d] of plan.lost) {
  await attempt(`lost ${d.title}`, async () => {
    await must(db.from("deals").update({
      stage: "lost",
      lost_reason: "brand_silent",
      lost_note: `No contact for over 90 days; marked Lost on ${TODAY} when the Notion import was cleaned up.`,
      closed_at: new Date().toISOString(),
      next_due_on: null,
    }).eq("id", d.id).eq("stage", d.stage), "mark lost");
    await must(db.from("stage_history").insert({
      deal_id: d.id, client_id: d.client_id, from_stage: d.stage, to_stage: "lost", source: "system",
      note: "No contact for over 90 days (import clean-up, Jacob 2026-12-10)",
    }), "history");
  });
}

for (let i = 0; i < plan.due.length; i += 200) {
  const ids = plan.due.slice(i, i + 200).map((d) => d.id);
  await attempt("due dates", () => must(db.from("deals").update({ next_due_on: DUE }).in("id", ids).is("next_due_on", null), "due"));
}

for (const [d, keys] of plan.deliverable) {
  await attempt(`deliverable ${d.title}`, () =>
    must(db.from("deals").update({ deliverable_requested: keys }).eq("id", d.id), "deliverable"));
}

for (const [d, keys] of plan.shortFix) {
  await attempt(`short ${d.title}`, () =>
    must(db.from("deals").update({ deliverable_requested: keys }).eq("id", d.id).eq("deliverable_requested", "{short_youtube}"), "short fix"));
}

for (const [d, v] of plan.value) {
  await attempt(`value ${d.title}`, () =>
    must(db.from("deals").update({ deal_value: v, rate: v }).eq("id", d.id).is("deal_value", null), "value"));
}

console.log(`\nDone${failed ? ` with ${failed} failures` : ", no failures"}.`);
process.exit(failed ? 1 : 0);
