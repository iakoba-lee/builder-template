// Import one Notion deal board into Agency OS (spec 003, "Import").
//
//   node scripts/import-notion-board.mjs --board kimball_ai --file "<export>_all.csv"
//   node scripts/import-notion-board.mjs --board kimball_ai --file "..." --commit
//
// Dry run by default: it reads the CSV and stage-mapping.json and writes a
// report to import-data/reports/, and nothing to the database. --commit
// writes the deals using the service-role key from .env.local. Re-running is
// safe: each deal's external_ref comes from the board, the Gmail thread and
// the card name, so a second run updates rows instead of duplicating them.
//
// The export and the reports contain real names and emails, so they live in
// import-data/, which is git-ignored. Never move them into the repo.
//
// Supports the "Deal Tracker" boards (Kimball AI, Rye Tech, Michael Rizzo)
// and the Iron Rod, which holds two clients (its Channel column), organic
// videos (skipped, listed in import-data/organic-videos.csv), bundles (two
// cards, one deal) and Archive (old sponsorships: imported as Paid and closed
// long ago, so they land in the archive). On the Iron Rod, card overrides
// still marked confirm:true are held back until Jacob decides them.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "csv-parse/sync";
import { createClient } from "@supabase/supabase-js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const IMPORT_DIR = join(ROOT, "import-data");

// --- Arguments --------------------------------------------------------------

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? null : args[i + 1];
};
const BOARD = arg("board");
const FILE = arg("file");
const COMMIT = args.includes("--commit");
// Smaller imports: --only-confirmed keeps deals from Deal Made on (no leads,
// no Lost); --limit N stops after N deals.
const ONLY_CONFIRMED = args.includes("--only-confirmed");
const LIMIT = arg("limit") ? Number(arg("limit")) : Infinity;
// Where the board's deals came from. Default Email — every current board is
// email-sourced (Jacob 2026-12-10). Override with --source only if a board differs.
const SOURCE = arg("source") ?? "Email";
if (!BOARD || !FILE) {
  console.error('Usage: node scripts/import-notion-board.mjs --board kimball_ai --file "<export>_all.csv" [--commit]');
  process.exit(1);
}

const mapping = JSON.parse(readFileSync(join(IMPORT_DIR, "stage-mapping.json"), "utf8"));
const board = mapping.boards[BOARD];
if (!board) {
  console.error(`No board "${BOARD}" in stage-mapping.json. Boards: ${Object.keys(mapping.boards).join(", ")}`);
  process.exit(1);
}
const IRON_ROD = BOARD === "iron_rod";

// stage-mapping.json uses hyphenated client keys; the database uses slugs.
const CLIENT_SLUGS = {
  "custom-adventurist": "customadventurist",
  "ben-kimball-ai": "benkimballai",
  "kimball-ai": "kimballai",
  "rye-tech": "rye-tech",
  "michael-rizzo": "client-m",
  "e5c4pe-tech": "e5c4pe-tech",
};
const clientSlug = board.client ? CLIENT_SLUGS[board.client] : null;
// The Iron Rod holds two clients; its Channel column says which.
function slugFor(row, override) {
  if (override?.client) return CLIENT_SLUGS[override.client];
  if (clientSlug) return clientSlug;
  const key = board.client_from?.map?.[text(row[board.client_from.property]) ?? ""];
  return key ? CLIENT_SLUGS[key] : null;
}

// --- Stage names (labels in the mapping → keys in the database) -------------

const DEAL_STAGE_KEYS = {
  "New Contact": "new_contact",
  Negotiating: "negotiating",
  "Deal Made": "deal_made",
  "Awaiting Shipment": "awaiting_shipment",
  AR: "ar",
  Paid: "paid",
  Lost: "lost",
};
const DELIVERABLE_STAGE_KEYS = {
  Scripted: "scripted",
  "Ready to be Filmed": "ready_to_film",
  "Sent to Editing Team": "sent_to_editing",
  "Editor Assigned": "editor_assigned",
  "Draft Completed": "draft_completed",
  "Brand Manager Review": "bm_review",
  "Sent to Brand": "sent_to_brand",
  "In Revision: Re-film": "revision_refilm",
  "In Revision: Edit": "revision_edit",
  Accepted: "accepted",
  Posted: "posted",
};
const DEAL_OWNER = {
  new_contact: "partnerships_coordinator",
  negotiating: "partnerships_coordinator",
  deal_made: "brand_manager",
  awaiting_shipment: "partnerships_coordinator",
  in_production: "brand_manager",
  ar: "brand_manager",
  paid: "brand_manager",
};
const DELIVERABLE_OWNER = {
  scripted: "brand_manager",
  ready_to_film: "creator",
  sent_to_editing: "editing_manager",
  editor_assigned: "editor",
  draft_completed: "editing_manager",
  bm_review: "brand_manager",
  sent_to_brand: "brand_manager",
  revision_refilm: "creator",
  revision_edit: "editor",
  accepted: "brand_manager",
  posted: "posting_assistant",
};

// --- Value parsing ------------------------------------------------------------

const MONTHS = { January: 1, February: 2, March: 3, April: 4, May: 5, June: 6, July: 7, August: 8, September: 9, October: 10, November: 11, December: 12 };

// "October 22, 2026" or "October 22, 2026 3:15 PM" → "2026-10-22"
function day(raw) {
  const m = String(raw ?? "").trim().match(/^([A-Z][a-z]+) (\d{1,2}), (\d{4})/);
  if (!m || !MONTHS[m[1]]) return null;
  return `${m[3]}-${String(MONTHS[m[1]]).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

function amount(raw) {
  const n = Number(String(raw ?? "").replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function text(raw) {
  const s = String(raw ?? "").trim();
  return s || null;
}

function firstUrl(raw) {
  const m = String(raw ?? "").match(/https?:\/\/[^\s)>\]"]+/);
  return m ? m[0] : null;
}

// "Wizstar (Pablo)" → "Wizstar"; "Trae AI - $600" → "Trae AI"
function brandFromName(name) {
  let n = name;
  if (IRON_ROD) {
    // "💰 BK: PicsArt AI - S - $650" → "PicsArt AI"; "BK Emergent AI - $300" → "Emergent AI"
    n = n.replace(/^[^\p{L}\p{N}]+/u, "")
      .replace(/^(CA|BKAI|BK|Bk|AZ|K-AI)\b:?\s*/, "")
      .replace(/\s*-?\s*\$[\d,.]+.*$/, "")           // "$600" and everything after
      .replace(/\s*\(.*$/, "")                         // "(via Ai Muse)", "(1)"
      .replace(/\s*-\s*(\d?[SL]\d?|LV|SV|LF|Reel|Midroll)\b.*$/i, "") // "- S", "-S", "- Midroll"
      .replace(/\s+edits?\b.*$/i, "")                  // "INIU edits Dhanajay"
      .replace(/\s+Midroll\b.*$/i, "")
      .replace(/\s+-\s+.*$/, "");                       // "TEMU - remaining 2S" → "TEMU"
  }
  return n
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/\s+-\s+\$[\d,.]+.*$/, "")
    .replace(/^[A-Z]{2,4}:\s*/, "")
    .trim() || name;
}

// Deliverables / Length text → deliverable_requested keys. Anything we can't
// place is kept in notes and listed in the report for Jacob.
function requestedKeys(deliverables, length) {
  const t = `${deliverables ?? ""} ${length ?? ""}`.toLowerCase();
  const keys = new Set();
  if (/long|integration|dedicated|full video/.test(t)) keys.add("long_form");
  if (/midroll|mid-roll/.test(t)) keys.add("midroll");
  if (/cross/.test(t)) keys.add("cross_posted_short");
  else if (/short|reel|tiktok/.test(t)) {
    if (/instagram|reel|\big\b/.test(t)) keys.add("short_instagram");
    if (/tiktok/.test(t)) keys.add("short_tiktok");
    if (/youtube|\byt\b|shorts?/.test(t) && !/instagram|reel|tiktok/.test(t)) keys.add("short_youtube");
  }
  // Jacob 2026-12-09: Instagram on its own is always a short on Instagram.
  // YouTube needs the Length column (Short Form / Long Form / Midroll); with
  // no length it stays unmapped and is listed in the report.
  if (/instagram/.test(t) && !keys.has("cross_posted_short")) keys.add("short_instagram");
  if (/usage/.test(t)) keys.add("usage_rights");
  for (const d of [7, 30, 60, 365]) if (new RegExp(`\\b${d}[- ]?day`).test(t)) keys.add(`ad_code_${d}`);
  return [...keys];
}

// Notion's revision notes → one checklist item per line (bullets stripped).
function revisionItems(raw) {
  const lines = String(raw ?? "")
    .split(/\n+/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter(Boolean)
    .slice(0, 25);
  return lines.length ? lines : ["Brand's requested changes (see the notes imported from Notion)"];
}

function externalRef(row) {
  const key = [BOARD, text(row["Gmail Thread URL"]) ?? text(row["Conversation Link"]) ?? "", text(row.Name) ?? ""].join("|");
  return `notion:${BOARD}:${createHash("sha256").update(key).digest("hex").slice(0, 20)}`;
}

// --- Read and plan ------------------------------------------------------------

const rows = parse(readFileSync(FILE, "utf8"), { columns: true, bom: true, skip_empty_lines: true, relax_column_count: true });
for (const [from, to] of Object.entries(board.field_renames ?? {})) {
  for (const r of rows) if (r[from] !== undefined && r[to.split(" ")[0]] === undefined) r[to.split(" ")[0]] = r[from];
}

// Iron Rod names carry an emoji prefix ("💸 CA: Fieldy video #1") and
// sometimes a suffix ("BK Lupa AI (contact name)") the mapping file leaves out.
const bareName = (n) => n.replace(/^[^\p{L}\p{N}]+/u, "").replace(/\s+/g, " ").trim().toLowerCase();
const alnum = (n) => n.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const overrideList = (mapping.card_overrides ?? []).filter((o) => o.name && (!o.board || o.board === BOARD));
const overridesByName = {
  get(name, stage) {
    const b = bareName(name);
    const sameStage = (o) => !IRON_ROD || !o.from || o.from === stage;
    return overrideList.find((o) => bareName(o.name) === b && sameStage(o))
      ?? (IRON_ROD
        ? overrideList.find((o) => sameStage(o) && alnum(b).startsWith(alnum(o.name)))
        : undefined);
  },
};

const plans = [];
const problems = { unmappedStages: new Map(), skipped: [], duplicateRefs: [], noName: 0, unmappedDeliverables: new Map(), organic: [], held: [], noClient: [], archiveNoDate: [] };
const seenRefs = new Map();

for (const row of rows) {
  const name = text(row.Name);
  if (!name) { problems.noName++; continue; }
  const notionStage = text(row[board.stage_property]) ?? "";
  // Iron Rod skip rule (Jacob 2026-12-09): sponsorships only for now. Organic
  // videos (🤖 / 🎧 cards, Video Ideas) are listed in organic-videos.csv.
  if (IRON_ROD && (/^(\u{1F916}|\u{1F3A7})/u.test(name) || notionStage === "Video Ideas")) {
    problems.organic.push({ name, stage: notionStage, channel: text(row.Channel), posted: day(row.Posted), video: firstUrl(row["Completed Video Link"]) });
    continue;
  }
  const override = overridesByName.get(name, notionStage);
  if (IRON_ROD && override?.confirm) {
    problems.held.push({ name, from: notionStage, to: override.to, why: override.why ?? "" });
    continue;
  }
  const rowClient = slugFor(row, override);
  if (!rowClient) { problems.noClient.push({ name, stage: notionStage }); continue; }
  const rule = override ? { to: override.to, owner: override.owner } : board.stage_map[notionStage];
  if (!rule || rule.to == null) {
    problems.unmappedStages.set(notionStage, (problems.unmappedStages.get(notionStage) ?? 0) + 1);
    continue;
  }

  const target = rule.to;
  // Archive = an old sponsorship: Paid, closed long ago (archived after 30 days).
  const archived = target === "Archive";
  const dealStage = archived ? "paid" : DEAL_STAGE_KEYS[target] ?? "in_production";
  const deliverableStage = DELIVERABLE_STAGE_KEYS[target] ?? null;

  if (ONLY_CONFIRMED && ["new_contact", "negotiating", "lost"].includes(dealStage)) continue;
  if (plans.length >= LIMIT) break;

  const ref = externalRef(row);
  if (seenRefs.has(ref)) { problems.duplicateRefs.push({ name, other: seenRefs.get(ref) }); continue; }
  seenRefs.set(ref, name);

  let requested = requestedKeys(row.Deliverables, row.Length);
  // Iron Rod has no Deliverables column, so "Short Form" names no platform:
  // the posted links say where it went (Jacob 2026-12-10).
  const rawDeliverables = [text(row.Deliverables), text(row.Length)].filter(Boolean).join(" / ");
  if (rawDeliverables && requested.length === 0) {
    problems.unmappedDeliverables.set(rawDeliverables, (problems.unmappedDeliverables.get(rawDeliverables) ?? 0) + 1);
  }

  const posts = [
    ["youtube", firstUrl(row["YouTube Link"])],
    ["instagram", firstUrl(row["Instagram Link"])],
    ["tiktok", firstUrl(row["TikTok Link"])],
  ].filter(([, url]) => url);
  if (IRON_ROD && requested.length === 1 && requested[0] === "short_youtube" && !/youtube|\byt\b/i.test(row.Deliverables ?? "")) {
    requested = posts.length >= 2 ? ["cross_posted_short"] : posts.length === 1 ? [`short_${posts[0][0]}`] : requested;
  }

  const notes = [
    text(row.Notes),
    text(row["Next Action"]) && `Next action (Notion): ${text(row["Next Action"])}`,
    text(row.Blockers) && `Blockers (Notion): ${text(row.Blockers)}`,
    text(row["Brand Requirements"]) && `Brand requirements: ${text(row["Brand Requirements"])}`,
    text(row["Revision Notes"]) && `Revision notes (Notion): ${text(row["Revision Notes"])}`,
    text(row.Editor) && `Editor (Notion): ${text(row.Editor)}`,
    text(row.Commission) && `Commission (Notion): ${text(row.Commission)}`,
    text(row["Commission Attribution"]) && `Commission attribution (Notion): ${text(row["Commission Attribution"])}`,
    text(row.Adcodes) && `Ad codes (Notion): ${text(row.Adcodes)}`,
    text(row["Invoice Number"]) && `Invoice number (Notion): ${text(row["Invoice Number"])}`,
    rawDeliverables && `Deliverables (Notion): ${rawDeliverables}`,
    `Imported from Notion (${BOARD}, stage "${notionStage}") on ${new Date().toISOString().slice(0, 10)}.`,
  ].filter(Boolean).join("\n\n");

  const dealValue = amount(row["Deal Size"]) ?? amount(row["Deal Value"]);
  const firstContact = day(row["Date First Contact"]);
  const closed = day(row["Date Deal Closed"]);
  const paidOn = day(row["Payment Received"]);
  const posted = day(row.Posted);
  const isOpen = !["paid", "lost"].includes(dealStage);
  const invoiceUrl = firstUrl(row["Invoice Link"] ?? row["Invoice URL"]);
  if (archived && !(paidOn ?? posted ?? closed ?? firstContact)) problems.archiveNoDate.push(name);

  plans.push({
    name,
    client: rowClient,
    notionStage,
    target,
    override: override ? override.why ?? "card override" : null,
    deal: {
      external_ref: ref,
      import_source: `notion:${BOARD}`,
      title: name,
      stage: dealStage,
      owner_role: DEAL_OWNER[dealStage] ?? null,
      next_due_on: isOpen ? day(row["Next Deadline"]) ?? day(row["Action Due"]) : null,
      direction: BOARD === "michael_rizzo" ? (/yes|true|checked/i.test(row.Outreach ?? "") ? "outbound" : "inbound") : "inbound",
      channel: SOURCE ?? null,
      // Notion's Referral checkbox exports as Yes / No.
      // Michael Rizzo: Outreach = Yes is a referral (Jacob 2026-12-10).
      lead_type: BOARD === "michael_rizzo" ? (/yes|true|checked/i.test(row.Outreach ?? "") ? "referral" : "organic")
        : IRON_ROD ? "organic"
        : /^(yes|true|checked)$/i.test(text(row.Referral) ?? "") ? "referral"
        : /^(no|false)$/i.test(text(row.Referral) ?? "") ? "organic" : null,
      gmail_thread_url: firstUrl(row["Gmail Thread URL"] ?? row.gmail_thread_url),
      deliverable_requested: requested,
      deal_value: dealValue,
      rate: dealValue,
      post_deadline: day(row["Post Date Deadline"]),
      close_date: closed,
      lost_reason: dealStage === "lost" ? rule.lost_reason ?? "other" : null,
      lost_note: dealStage === "lost" ? rule.lost_note ?? `Imported from ${BOARD}; no reason recorded` : null,
      closed_at: dealStage === "paid" ? (paidOn ?? posted ?? closed ?? (archived ? firstContact : null)) && `${paidOn ?? posted ?? closed ?? firstContact}T12:00:00-07:00`
        : dealStage === "lost" ? (firstContact ? `${firstContact}T12:00:00-07:00` : new Date().toISOString()) : null,
      notes,
      created_at: firstContact ? `${firstContact}T12:00:00-07:00` : undefined,
    },
    brand: brandFromName(name),
    billing: { name: text(row["Legal Billing Name"]), email: text(row["Billing Email"]), address: text(row["Billing Address"]) },
    contact: { name: text(row["Sponsor Contact Name"]), email: text(row["Sponsor Email"])?.toLowerCase() ?? null },
    deliverable: ["deal_made", "awaiting_shipment", "in_production", "ar", "paid"].includes(dealStage)
      ? {
          type: requested.includes("long_form") ? "long_form" : requested.some((k) => k.startsWith("short") || k === "cross_posted_short") ? "short" : "other",
          stage: dealStage === "in_production" ? deliverableStage : dealStage === "ar" || dealStage === "paid" ? "complete" : null,
          owner_role: dealStage === "in_production" ? rule.owner?.toLowerCase() ?? DELIVERABLE_OWNER[deliverableStage] : null,
          script_url: firstUrl(row.Script),
          scripted_on: day(row["Date Scripted"]),
          filmed_on: day(row.Filmed),
          footage_url: firstUrl(row["Footage Drive:"]),
          final_file_url: firstUrl(row["Completed Video Link"]),
          caption: text(row["Caption/Titles"]),
          posted_on: posted,
          required_platforms: posts.map(([p]) => p),
          posts,
          // A card mid-revision needs an open round, or its deal page has
          // nothing to fill in and it can never move on.
          round: ["revision_edit", "revision_refilm"].includes(deliverableStage)
            ? {
                type: deliverableStage === "revision_refilm" ? "refilm_edit" : "edit_only",
                items: revisionItems(row["Revision Notes"]),
              }
            : null,
        }
      : null,
    invoice: invoiceUrl || paidOn
      ? { url: invoiceUrl, amount: amount(row["Amount Paid"]) ?? dealValue ?? 0, paid_on: paidOn, method: text(row["Payment Method"]) }
      : null,
    history: [
      firstContact && ["new_contact", firstContact],
      closed && ["deal_made", closed],
      day(row.Filmed) && ["ready_to_film", day(row.Filmed)],
      posted && ["posted", posted],
      paidOn && ["paid", paidOn],
    ].filter(Boolean),
  });
}

// Bundles: several cards that are one deal with several videos (Fieldy).
const pageNames = new Map((mapping.card_overrides ?? []).filter((o) => o.page).map((o) => [o.page, o.name.trim()]));
for (const b of (mapping.bundles ?? []).filter((x) => x.decided)) {
  const names = b.pages.map((pg) => pageNames.get(pg)).filter(Boolean);
  const parts = names.map((n) => plans.find((p) => bareName(p.name) === bareName(n))).filter(Boolean);
  if (parts.length < 2) continue;
  const lead = parts.find((p) => bareName(p.name) === bareName(pageNames.get(b.deal_value_from) ?? "")) ?? parts[0];
  lead.bundle = b.name;
  lead.extraDeliverables = parts.filter((p) => p !== lead).map((p) => p.deliverable).filter(Boolean);
  for (const p of parts) if (p !== lead) plans.splice(plans.indexOf(p), 1);
}

// --- Report -------------------------------------------------------------------

const byTarget = new Map();
for (const p of plans) byTarget.set(p.target, (byTarget.get(p.target) ?? 0) + 1);
const openNoDue = plans.filter((p) => !["paid", "lost"].includes(p.deal.stage) && !p.deal.next_due_on);
const noValue = plans.filter((p) => ["deal_made", "in_production", "ar", "paid"].includes(p.deal.stage) && !p.deal.deal_value);

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const reportDir = join(IMPORT_DIR, "reports");
mkdirSync(reportDir, { recursive: true });
const reportBase = join(reportDir, `${BOARD}-${COMMIT ? "commit" : "dry-run"}-${stamp}`);

const lines = [
  `# ${BOARD} import ${COMMIT ? "(commit)" : "(dry run: nothing written)"}`,
  "",
  `Source: ${FILE.split("/").pop()} · client: ${clientSlug ?? [...new Set(plans.map((p) => p.client))].map((c) => `${c} (${plans.filter((p) => p.client === c).length})`).join(", ")} · ${rows.length} rows read, ${plans.length} deals planned${ONLY_CONFIRMED ? " (confirmed deals only)" : ""}${Number.isFinite(LIMIT) ? ` (limit ${LIMIT})` : ""}`,
  "",
  "## Deals by new stage",
  ...[...byTarget.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `- ${k}: ${v}`),
  "",
  "## Needs a look",
  `- Stages with no mapping: ${problems.unmappedStages.size === 0 ? "none" : [...problems.unmappedStages].map(([s, n]) => `"${s}" (${n})`).join(", ")}`,
  `- Rows with no name (skipped): ${problems.noName}`,
  `- Duplicate cards (same Gmail thread and name; second skipped): ${problems.duplicateRefs.length}${problems.duplicateRefs.map((d) => `\n  - ${d.name}`).join("")}`,
  `- Open deals with no due date (will show without one until someone sets it): ${openNoDue.length}`,
  `- Confirmed deals with no deal value: ${noValue.length}${noValue.map((p) => `\n  - ${p.name} (${p.target})`).join("")}`,
  `- Deliverable text we couldn't turn into options (kept in notes): ${problems.unmappedDeliverables.size === 0 ? "none" : [...problems.unmappedDeliverables].map(([s, n]) => `\n  - "${s}" (${n})`).join("")}`,
  `- Card overrides applied: ${plans.filter((p) => p.override).map((p) => `${p.name} → ${p.target}`).join(", ") || "none"}`,
  ...(IRON_ROD ? [
    `- Organic videos skipped (listed in organic-videos.csv): ${problems.organic.length}`,
    `- Held back until Jacob decides (card overrides marked confirm): ${problems.held.length}${problems.held.map((h) => `\n  - ${h.name}: "${h.from}" → ${h.to}${h.why ? ` (${h.why})` : ""}`).join("")}`,
    `- Cards with no channel (skipped): ${problems.noClient.length}${problems.noClient.map((c) => `\n  - ${c.name} (${c.stage})`).join("")}`,
    `- Archive cards with no date at all (Paid, but stay on the board until someone archives them): ${problems.archiveNoDate.length}${problems.archiveNoDate.map((n) => `\n  - ${n}`).join("")}`,
    `- Bundles merged: ${plans.filter((p) => p.bundle).map((p) => `${p.bundle} (${1 + p.extraDeliverables.length} videos)`).join(", ") || "none"}`,
  ] : []),
  "",
  "## Deals past New Contact / Negotiating / Lost",
  ...plans
    .filter((p) => !["new_contact", "negotiating", "lost"].includes(p.deal.stage))
    .map((p) => `- ${p.name}: "${p.notionStage}" → ${p.target}${p.deal.deal_value ? ` · $${p.deal.deal_value}` : ""}${p.deliverable ? ` · video: ${p.deliverable.stage ?? "not started"}` : ""}${p.deliverable?.round ? ` · revision round 1 with ${p.deliverable.round.items.length} note(s)` : ""}`),
];
writeFileSync(`${reportBase}.md`, lines.join("\n") + "\n");
if (IRON_ROD) {
  const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  writeFileSync(join(IMPORT_DIR, "organic-videos.csv"), ["name,stage,channel,posted,video", ...problems.organic.map((o) => [o.name, o.stage, o.channel, o.posted, o.video].map(csvCell).join(","))].join("\n") + "\n");
}
writeFileSync(`${reportBase}.json`, JSON.stringify({ board: BOARD, client: clientSlug, plans, problems: { ...problems, unmappedStages: [...problems.unmappedStages], unmappedDeliverables: [...problems.unmappedDeliverables] } }, null, 1));
console.log(lines.join("\n"));
console.log(`\nReport: ${reportBase}.md`);

if (!COMMIT) {
  console.log("\nDry run: nothing was written to the database. Re-run with --commit to import.");
  process.exit(0);
}

// --- Commit -------------------------------------------------------------------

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

const team = await must(db.from("team_members").select("id, role, active"), "team");
const clients = new Map();
for (const slug of new Set(plans.map((p) => p.client))) {
  const c = await must(db.from("clients").select("id").eq("slug", slug).single(), `client ${slug}`);
  const assigned = await must(db.from("team_member_clients").select("team_member_id").eq("client_id", c.id), "assignments");
  clients.set(slug, { id: c.id, assignedIds: new Set(assigned.map((a) => a.team_member_id)) });
}
let client, assignedIds;
const ownerFor = (role) =>
  !role || role === "creator" || role === "editor" ? null
    : team.find((m) => m.active && m.role === role && assignedIds.has(m.id))?.id
      ?? team.find((m) => m.active && m.role === "admin")?.id ?? null;

const orgCache = new Map();
async function orgId(name, billing) {
  if (!name) return null;
  const key = name.toLowerCase();
  if (orgCache.has(key)) return orgCache.get(key);
  let org = await must(db.from("organizations").select("id").ilike("name", name).maybeSingle(), "find brand");
  if (!org) {
    org = await must(db.from("organizations").insert({
      name, billing_name: billing.name, billing_email: billing.email, billing_address: billing.address,
    }).select("id").single(), "add brand");
  }
  orgCache.set(key, org.id);
  return org.id;
}

let created = 0, updated = 0, failed = 0;
for (const p of plans) {
  try {
    client = clients.get(p.client);
    assignedIds = client.assignedIds;
    const brandId = await orgId(p.brand, p.billing);
    const existing = await must(db.from("deals").select("id, contact_id").eq("external_ref", p.deal.external_ref).maybeSingle(), "find deal");

    let contactId = existing?.contact_id ?? null;
    // Reuse a contact with the same email (also picks up contacts left by an
    // earlier run that failed before the deal was written).
    if (!contactId && p.contact.email) {
      const found = await must(db.from("contacts").select("id").ilike("email", p.contact.email).limit(1), "find contact");
      contactId = found[0]?.id ?? null;
    }
    if (!contactId && (p.contact.name || p.contact.email)) {
      const c = await must(db.from("contacts").insert({ name: p.contact.name ?? p.contact.email, email: p.contact.email, organization_id: brandId }).select("id").single(), "add contact");
      contactId = c.id;
    }

    const row = { ...p.deal, client_id: client.id, brand_org_id: brandId, contact_id: contactId, owner_member_id: ownerFor(p.deal.owner_role) };
    if (row.created_at === undefined) delete row.created_at;
    let dealId;
    if (existing) {
      delete row.created_at;
      await must(db.from("deals").update(row).eq("id", existing.id), "update deal");
      dealId = existing.id;
      updated++;
    } else {
      dealId = (await must(db.from("deals").insert(row).select("id").single(), "add deal")).id;
      created++;
    }

    // Children are only added the first time, so a re-run never doubles them.
    const hasDeliverable = (await must(db.from("deliverables").select("id").eq("deal_id", dealId), "deliverables")).length > 0;
    const videos = p.deliverable ? [p.deliverable, ...(p.extraDeliverables ?? [])] : [];
    if (!hasDeliverable) for (const [n, video] of videos.entries()) {
      const { posts, round, ...v } = video;
      const dlv = await must(db.from("deliverables").insert({
        ...v, deal_id: dealId, external_ref: `${p.deal.external_ref}:${n + 1}`, owner_member_id: ownerFor(v.owner_role),
      }).select("id").single(), "add deliverable");
      if (round) {
        const r = await must(db.from("revision_rounds").insert({
          deliverable_id: dlv.id, deal_id: dealId, round_number: 1, type: round.type,
        }).select("id").single(), "add revision round");
        await must(db.from("revision_items").insert(round.items.map((t, i) => ({
          round_id: r.id, deal_id: dealId, text: t, position: i,
        }))), "add revision items");
      }
      for (const [platform, url] of posts) {
        await must(db.from("deliverable_posts").insert({ deliverable_id: dlv.id, deal_id: dealId, platform, live_url: url, posted_on: v.posted_on }), "add post");
      }
    }

    const hasInvoice = (await must(db.from("invoices").select("id").eq("deal_id", dealId), "invoices")).length > 0;
    if (p.invoice && !hasInvoice) {
      const inv = await must(db.from("invoices").insert({ deal_id: dealId, url: p.invoice.url, amount: p.invoice.amount, provider: /mercury/.test(p.invoice.url ?? "") ? "mercury" : null }).select("id").single(), "add invoice");
      if (p.invoice.paid_on && p.invoice.amount > 0) {
        const method = /paypal/i.test(p.invoice.method ?? "") ? "paypal" : /bank|wire|ach|transfer/i.test(p.invoice.method ?? "") ? "bank_transfer" : "other_platform";
        await must(db.from("payments").insert({ invoice_id: inv.id, deal_id: dealId, amount: p.invoice.amount, received_on: p.invoice.paid_on, method, method_other: method === "other_platform" ? p.invoice.method ?? "Unknown (imported)" : null }), "add payment");
      }
    }

    const hasHistory = (await must(db.from("stage_history").select("id").eq("deal_id", dealId).eq("source", "import"), "history")).length > 0;
    if (!hasHistory) {
      let from = null;
      for (const [to, on] of p.history) {
        await must(db.from("stage_history").insert({ deal_id: dealId, client_id: client.id, from_stage: from, to_stage: to, source: "import", moved_at: `${on}T12:00:00-07:00`, note: `From Notion (${BOARD})` }), "add history");
        from = to;
      }
      await must(db.from("stage_history").insert({ deal_id: dealId, client_id: client.id, from_stage: from, to_stage: p.deal.stage, source: "import", note: `Imported from Notion stage "${p.notionStage}"` }), "add history");
    }
  } catch (e) {
    failed++;
    console.error(`FAILED ${p.name}: ${e.message}`);
  }
}
console.log(`\nCommitted: ${created} created, ${updated} updated, ${failed} failed.`);
process.exit(failed ? 1 : 0);
