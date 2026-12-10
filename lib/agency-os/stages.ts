// Agency OS stage configuration: labels, the fields and checkboxes each
// stage's definition of done needs, and the moves the UI offers.
//
// The database is the source of truth: move_deal() / move_deliverable()
// (supabase/migrations/0011) enforce the same gates and transitions. Keep
// this file in step with them. If they disagree, the database wins and the
// UI shows the refusal.

export type FieldType =
  | "text"
  | "textarea"
  | "url"
  | "date"
  | "number"
  | "bool"
  | "yesno"
  | "select"
  | "member"
  | "multiselect"
  | "platforms";

export type FieldDef = {
  key: string;
  label: string;
  type: FieldType;
  options?: { value: string; label: string }[];
  hint?: string;
};

export type CheckDef = { key: string; label: string; brandManagerOnly?: boolean };

export type MoveKind = "forward" | "fix" | "round" | "approve" | "lost";

export type MoveDef = { to: string; label: string; kind: MoveKind };

export type StageDef = {
  key: string;
  number: number | null;
  label: string;
  phase: string;
  ownerLabel: string;
  fields: FieldDef[];
  checks: CheckDef[];
  moves: MoveDef[];
};

export const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  brand_manager: "Brand Manager",
  partnerships_coordinator: "Partnerships Coordinator",
  editing_manager: "Editing Manager",
  editor: "Editor",
  posting_assistant: "Posting Assistant",
  creator: "Creator",
};

export const LOST_REASONS = [
  { value: "brand_silent", label: "Brand went silent" },
  { value: "rate_too_low", label: "Rate too low" },
  { value: "not_a_fit", label: "Not a fit" },
  { value: "brand_cancelled", label: "Brand cancelled" },
  { value: "creator_declined", label: "Creator declined" },
  { value: "other", label: "Other" },
];

// What the brand asked for (deals.deliverable_requested, a list of these keys).
export const DELIVERABLE_REQUEST_OPTIONS = [
  { value: "cross_posted_short", label: "Cross-posted short-form video" },
  { value: "long_form", label: "Long-form video" },
  { value: "midroll", label: "Midroll video" },
  { value: "short_instagram", label: "Short-form video: Instagram" },
  { value: "short_tiktok", label: "Short-form video: TikTok" },
  { value: "short_youtube", label: "Short-form video: YouTube Shorts" },
  { value: "short_facebook", label: "Short-form video: Facebook" },
  { value: "usage_rights", label: "Usage rights" },
  { value: "ad_code_7", label: "Ad code: 7 days" },
  { value: "ad_code_30", label: "Ad code: 30 days" },
  { value: "ad_code_60", label: "Ad code: 60 days" },
  { value: "ad_code_365", label: "Ad code: 365 days" },
];

export function deliverableRequestLabel(value: string): string {
  return DELIVERABLE_REQUEST_OPTIONS.find((o) => o.value === value)?.label ?? value;
}

export const DELIVERABLE_TYPES = [
  { value: "long_form", label: "Long form" },
  { value: "midroll", label: "Midroll" },
  { value: "short", label: "Short" },
  { value: "ig_story", label: "IG Story" },
  { value: "ig_reel", label: "IG Reel" },
  { value: "tiktok", label: "TikTok" },
  { value: "other", label: "Other" },
];

export const INVOICE_PROVIDERS = [
  { value: "mercury", label: "Mercury" },
  { value: "paypal", label: "PayPal" },
  { value: "quickbooks", label: "QuickBooks" },
  { value: "other", label: "Other" },
];

export const PAYMENT_METHODS = [
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "paypal", label: "PayPal" },
  { value: "other_platform", label: "Other platform" },
];

const toLost: MoveDef = { to: "lost", label: "Mark lost", kind: "lost" };

// --- Deal stages (1–4, In production, 16–18) --------------------------------

export const DEAL_STAGES: StageDef[] = [
  {
    key: "new_contact",
    number: 1,
    label: "New Contact",
    phase: "Pipeline",
    ownerLabel: "Partnerships Coordinator",
    fields: [
      { key: "brand_name", label: "Brand", type: "text" },
      {
        key: "direction",
        label: "Inbound or outbound",
        type: "select",
        options: [
          { value: "inbound", label: "Inbound" },
          { value: "outbound", label: "Outbound" },
        ],
      },
      { key: "contact_name", label: "Contact name", type: "text" },
      { key: "contact_email", label: "Contact email", type: "text" },
      // Outreach source. Stored in deals.channel, but "channel" on screen means
      // the creator's social media channel (AGENTS.md Learned Rule 8).
      { key: "channel", label: "Source", type: "text", hint: "Email, IG DM, Upfluence…" },
      {
        key: "lead_type",
        label: "Referral or organic",
        type: "select",
        options: [
          { value: "organic", label: "Organic" },
          { value: "referral", label: "Referral" },
        ],
        hint: "Did someone refer this brand, or did they find the creator on their own?",
      },
      { key: "gmail_thread_url", label: "Gmail thread link", type: "url" },
      {
        key: "deliverable_requested",
        label: "Deliverable requested",
        type: "multiselect",
        options: DELIVERABLE_REQUEST_OPTIONS,
      },
    ],
    checks: [
      { key: "first_reply_sent", label: "First reply sent" },
      { key: "lead_fit", label: "Lead is a fit" },
    ],
    moves: [{ to: "negotiating", label: "Start negotiating", kind: "forward" }, toLost],
  },
  {
    key: "negotiating",
    number: 2,
    label: "Negotiating",
    phase: "Pipeline",
    ownerLabel: "Partnerships Coordinator",
    fields: [
      { key: "deliverables_agreed", label: "Deliverables agreed", type: "text" },
      { key: "video_length", label: "Video length", type: "text" },
      { key: "rate", label: "Rate ($)", type: "number" },
      { key: "usage_rights", label: "Usage rights", type: "text" },
      { key: "usage_rights_none", label: "No usage rights", type: "bool" },
      { key: "post_deadline", label: "Post deadline", type: "date" },
      { key: "revision_limit", label: "Revision rounds included (per video)", type: "number" },
      { key: "extra_revision_fee", label: "Extra revision fee ($)", type: "number" },
      { key: "payment_terms", label: "Payment terms", type: "text" },
      { key: "script_brand_approval_required", label: "Brand must approve the script", type: "bool" },
      { key: "ad_codes_required", label: "Ad codes required", type: "bool" },
      { key: "ad_code_days", label: "Ad code length (days)", type: "number" },
    ],
    checks: [{ key: "rate_approved", label: "Rate approved by Brand Manager", brandManagerOnly: true }],
    moves: [{ to: "deal_made", label: "Deal made", kind: "forward" }, toLost],
  },
  {
    key: "deal_made",
    number: 3,
    label: "Deal Made",
    phase: "Pipeline",
    ownerLabel: "Brand Manager",
    fields: [
      { key: "contract_url", label: "Signed contract link", type: "url" },
      { key: "no_contract", label: "No contract", type: "bool" },
      { key: "deal_value", label: "Deal value ($)", type: "number" },
      {
        key: "commission_pct",
        label: "Commission %",
        type: "number",
        hint: "Set from Referral or organic (organic 20%, referral 30%). Change only for an unusual deal.",
      },
      { key: "commission_attribution_member_id", label: "Commission attribution", type: "member", hint: "Blank means the agency" },
      { key: "close_date", label: "Close date", type: "date" },
      { key: "physical_product", label: "Physical product", type: "yesno" },
    ],
    checks: [],
    moves: [
      { to: "awaiting_shipment", label: "Wait for shipment", kind: "forward" },
      { to: "in_production", label: "Start production", kind: "forward" },
      toLost,
    ],
  },
  {
    key: "awaiting_shipment",
    number: 4,
    label: "Awaiting Shipment",
    phase: "Production",
    ownerLabel: "Partnerships Coordinator",
    fields: [
      { key: "tracking_number", label: "Tracking number", type: "text" },
      { key: "product_arrived_on", label: "Product arrived on", type: "date" },
    ],
    checks: [{ key: "creator_notified", label: "Creator told about shipment" }],
    moves: [{ to: "in_production", label: "Start production", kind: "forward" }, toLost],
  },
  {
    key: "in_production",
    number: null,
    label: "In production",
    phase: "Production",
    ownerLabel: "Brand Manager",
    fields: [],
    checks: [],
    moves: [{ to: "ar", label: "Move to AR", kind: "forward" }, toLost],
  },
  {
    key: "ar",
    number: 16,
    label: "AR",
    phase: "Payment",
    ownerLabel: "Brand Manager",
    fields: [
      { key: "commission_amount", label: "Agency commission ($)", type: "number" },
      { key: "payout_pending", label: "Flag for creator payout", type: "bool" },
    ],
    checks: [],
    moves: [{ to: "paid", label: "Mark paid", kind: "forward" }],
  },
  {
    key: "paid",
    number: 17,
    label: "Paid",
    phase: "Payment",
    ownerLabel: "Brand Manager",
    fields: [],
    checks: [],
    moves: [],
  },
  {
    key: "lost",
    number: 18,
    label: "Lost",
    phase: "Closed",
    ownerLabel: "—",
    fields: [],
    checks: [],
    moves: [],
  },
];

// --- Deliverable stages (5–15, then complete) -------------------------------

export const DELIVERABLE_STAGES: StageDef[] = [
  {
    key: "scripted",
    number: 5,
    label: "Scripted",
    phase: "Production",
    ownerLabel: "Script owner (per client)",
    fields: [{ key: "script_url", label: "Script link", type: "url" }],
    checks: [
      { key: "script_requirements_covered", label: "Every brief requirement covered" },
      { key: "script_internal_approved", label: "Script approved internally" },
      { key: "script_brand_approved", label: "Script approved by brand" },
    ],
    moves: [{ to: "ready_to_film", label: "Ready to film", kind: "forward" }],
  },
  {
    key: "ready_to_film",
    number: 6,
    label: "Ready to be Filmed",
    phase: "Production",
    ownerLabel: "Creator",
    fields: [
      { key: "planned_film_on", label: "Planned film date", type: "date" },
      { key: "footage_url", label: "Footage drive link", type: "url" },
      { key: "filmed_on", label: "Actual film date", type: "date" },
    ],
    checks: [],
    moves: [{ to: "sent_to_editing", label: "Send to editing team", kind: "forward" }],
  },
  {
    key: "sent_to_editing",
    number: 7,
    label: "Sent to Editing Team",
    phase: "Production",
    ownerLabel: "Editing Manager",
    fields: [
      { key: "editor_member_id", label: "Editor", type: "member" },
      { key: "draft_due_on", label: "Draft due date", type: "date" },
    ],
    checks: [{ key: "footage_usable", label: "Footage complete and usable" }],
    moves: [{ to: "editor_assigned", label: "Editor starts", kind: "forward" }],
  },
  {
    key: "editor_assigned",
    number: 8,
    label: "Editor Assigned",
    phase: "Production",
    ownerLabel: "Editor",
    fields: [{ key: "draft_url", label: "Draft link", type: "url" }],
    checks: [],
    moves: [{ to: "draft_completed", label: "Draft done", kind: "forward" }],
  },
  {
    key: "draft_completed",
    number: 9,
    label: "Draft Completed",
    phase: "Production",
    ownerLabel: "Editing Manager",
    fields: [],
    checks: [
      { key: "qc_length", label: "QC: correct length" },
      { key: "qc_requirements", label: "QC: brand requirements met" },
      { key: "qc_disclosure", label: "QC: sponsor disclosure present" },
      { key: "qc_links", label: "QC: links and calls to action right" },
    ],
    moves: [{ to: "bm_review", label: "Send to Brand Manager", kind: "forward" }],
  },
  {
    key: "bm_review",
    number: 10,
    label: "Brand Manager Review",
    phase: "Review",
    ownerLabel: "Review owner (per client)",
    fields: [],
    checks: [{ key: "draft_sent_to_brand", label: "Draft sent to brand" }],
    moves: [
      { to: "sent_to_brand", label: "Sent to brand", kind: "forward" },
      { to: "editor_assigned", label: "Back to editor (internal fix)", kind: "fix" },
    ],
  },
  {
    key: "sent_to_brand",
    number: 11,
    label: "Sent to Brand",
    phase: "Review",
    ownerLabel: "Review owner (per client)",
    fields: [],
    checks: [],
    moves: [
      { to: "accepted", label: "Brand approved", kind: "approve" },
      { to: "revision_edit", label: "Changes: edit only", kind: "round" },
      { to: "revision_refilm", label: "Changes: re-film", kind: "round" },
    ],
  },
  {
    key: "revision_refilm",
    number: 12,
    label: "In Revision: Re-film",
    phase: "Review",
    ownerLabel: "Creator",
    fields: [],
    checks: [],
    moves: [{ to: "revision_edit", label: "Footage in, start edit", kind: "forward" }],
  },
  {
    key: "revision_edit",
    number: 13,
    label: "In Revision: Edit",
    phase: "Review",
    ownerLabel: "Editor",
    fields: [],
    checks: [],
    moves: [{ to: "sent_to_brand", label: "Send back to brand", kind: "forward" }],
  },
  {
    key: "accepted",
    number: 14,
    label: "Accepted",
    phase: "Review",
    ownerLabel: "Brand Manager",
    fields: [
      { key: "approval_email_url", label: "Approval email link", type: "url" },
      { key: "post_on", label: "Agreed post date", type: "date" },
      { key: "final_file_url", label: "Final file", type: "url" },
      { key: "title", label: "Title", type: "text" },
      { key: "caption", label: "Caption", type: "textarea" },
      { key: "required_platforms", label: "Required platforms", type: "platforms", hint: "Comma-separated, e.g. youtube, instagram, tiktok" },
    ],
    checks: [],
    moves: [{ to: "posted", label: "Hand to posting", kind: "forward" }],
  },
  {
    key: "posted",
    number: 15,
    label: "Posted",
    phase: "Review",
    ownerLabel: "Posting Assistant",
    fields: [],
    checks: [{ key: "links_emailed_to_brand", label: "Links and codes emailed to brand" }],
    moves: [{ to: "complete", label: "Posting finished", kind: "forward" }],
  },
  {
    key: "complete",
    number: null,
    label: "Posted ✓",
    phase: "Review",
    ownerLabel: "—",
    fields: [],
    checks: [],
    moves: [],
  },
];

export const ALL_DEAL_FIELDS = DEAL_STAGES.flatMap((s) => s.fields);
export const ALL_DELIVERABLE_FIELDS = DELIVERABLE_STAGES.flatMap((s) => s.fields);

export function dealStage(key: string): StageDef | undefined {
  return DEAL_STAGES.find((s) => s.key === key);
}

export function deliverableStage(key: string | null): StageDef | undefined {
  return DELIVERABLE_STAGES.find((s) => s.key === key);
}

export function stageLabel(key: string | null): string {
  if (!key) return "Not started";
  return dealStage(key)?.label ?? deliverableStage(key)?.label ?? key;
}

// Board columns, left to right: deal pipeline, each deliverable's
// production and review, then the deal's payment.
export const BOARD_COLUMNS: { key: string; level: "deal" | "deliverable" }[] = [
  ...["new_contact", "negotiating", "deal_made", "awaiting_shipment"].map((key) => ({
    key,
    level: "deal" as const,
  })),
  ...DELIVERABLE_STAGES.filter((s) => s.key !== "complete").map((s) => ({
    key: s.key,
    level: "deliverable" as const,
  })),
  ...["ar", "paid"].map((key) => ({ key, level: "deal" as const })),
];

// Paid or Lost more than 30 days ago: hidden from the board and read-only
// (matches deal_is_archived() in the database).
const ARCHIVE_MS = 30 * 24 * 60 * 60 * 1000;
export function isArchived(closedAt: string | null | undefined, now = new Date()): boolean {
  return !!closedAt && now.getTime() - new Date(closedAt).getTime() > ARCHIVE_MS;
}
