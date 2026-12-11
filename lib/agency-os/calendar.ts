// Date fields the Agency OS calendar can group deals by. Shared by the
// server page (event building) and the client month grid (dropdown).

export type CalendarDateKey =
  | "stage_due"
  | "close_date"
  | "post_deadline"
  | "date_paid"
  | "planned_film_on"
  | "filmed_on"
  | "draft_due_on"
  | "post_on"
  | "posted_on"
  | "product_arrived_on";

export type CalendarEvent = {
  key: string;
  dealId: string;
  title: string;
  clientName: string;
  day: string;
  dateKey: CalendarDateKey;
};

export const STAFF_DATE_OPTIONS: { value: CalendarDateKey; label: string }[] = [
  { value: "stage_due", label: "Stage due" },
  { value: "close_date", label: "Deal closed" },
  { value: "post_deadline", label: "Post deadline" },
  { value: "date_paid", label: "Date paid" },
  { value: "planned_film_on", label: "Planned film" },
  { value: "filmed_on", label: "Filmed" },
  { value: "draft_due_on", label: "Draft due" },
  { value: "post_on", label: "Post date" },
  { value: "posted_on", label: "Posted" },
  { value: "product_arrived_on", label: "Product arrived" },
];

// Creators don't get payment rows or draft-due through their RPCs.
export const CREATOR_DATE_OPTIONS: { value: CalendarDateKey; label: string }[] = [
  { value: "stage_due", label: "Stage due" },
  { value: "close_date", label: "Deal closed" },
  { value: "post_deadline", label: "Post deadline" },
  { value: "planned_film_on", label: "Planned film" },
  { value: "filmed_on", label: "Filmed" },
  { value: "post_on", label: "Post date" },
  { value: "posted_on", label: "Posted" },
  { value: "product_arrived_on", label: "Product arrived" },
];

export const CALENDAR_DATE_KEYS = new Set<string>(STAFF_DATE_OPTIONS.map((o) => o.value));
