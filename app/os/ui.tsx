import { deliverableRequestLabel, type CheckDef, type FieldDef } from "@/lib/agency-os/stages";
import { toggleCheck } from "./actions";

export type Member = { id: string; display_name: string; role: string };

const DENVER = "America/Denver";

// "2026-12-09" → "Dec 9" (dates are already agency days, so no time zone math).
export function fmtDay(day: string | null | undefined): string {
  if (!day) return "—";
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function fmtMoment(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: DENVER,
  });
}

export function money(value: number | string | null | undefined): string {
  if (value == null || value === "") return "—";
  return Number(value).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

export const inputClass =
  "mt-1 w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm normal-case tracking-normal text-neutral-900 focus:border-neutral-900 focus:outline-none";

export const labelClass = "block text-xs font-medium uppercase tracking-wide text-neutral-500";

export const buttonClass =
  "rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-black disabled:cursor-not-allowed disabled:bg-neutral-300";

export const quietButtonClass =
  "rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50";

export function FieldInput({
  def,
  value,
  members,
}: {
  def: FieldDef;
  value: unknown;
  members: Member[];
}) {
  const text = value == null ? "" : Array.isArray(value) ? value.join(", ") : String(value);

  if (def.type === "bool") {
    return (
      <label className="flex items-center gap-2 text-sm text-neutral-800">
        <input type="checkbox" name={def.key} defaultChecked={value === true} className="h-4 w-4" />
        {def.label}
      </label>
    );
  }

  if (def.type === "multiselect") {
    return (
      <MultiSelect
        name={def.key}
        label={def.label}
        options={def.options ?? []}
        selected={Array.isArray(value) ? (value as string[]) : []}
      />
    );
  }

  let control: React.ReactNode;
  switch (def.type) {
    case "textarea":
      control = <textarea name={def.key} defaultValue={text} rows={3} className={inputClass} />;
      break;
    case "date":
      control = <input type="date" name={def.key} defaultValue={text} className={inputClass} />;
      break;
    case "number":
      control = (
        <input type="number" step="any" name={def.key} defaultValue={text} className={inputClass} />
      );
      break;
    case "yesno":
      control = (
        <select
          name={def.key}
          defaultValue={value === true ? "yes" : value === false ? "no" : ""}
          className={inputClass}
        >
          <option value="">Not set</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      );
      break;
    case "select":
      control = (
        <select name={def.key} defaultValue={text} className={inputClass}>
          <option value="">Not set</option>
          {def.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
      break;
    case "member":
      control = (
        <select name={def.key} defaultValue={text} className={inputClass}>
          <option value="">Not set</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.display_name}
            </option>
          ))}
        </select>
      );
      break;
    default:
      control = (
        <input
          type={def.type === "url" ? "text" : "text"}
          inputMode={def.type === "url" ? "url" : undefined}
          name={def.key}
          defaultValue={text}
          className={inputClass}
        />
      );
  }

  return (
    <label className={labelClass}>
      {def.label}
      {control}
      {def.hint ? (
        <span className="mt-1 block text-[11px] normal-case tracking-normal text-neutral-400">
          {def.hint}
        </span>
      ) : null}
    </label>
  );
}

// A dropdown of checkboxes. Plain HTML (<details>), so it works without
// client JavaScript; each ticked box submits one value under the same name.
export function MultiSelect({
  name,
  label,
  options,
  selected,
}: {
  name: string;
  label: string;
  options: { value: string; label: string }[];
  selected: string[];
}) {
  const summary =
    selected.length === 0
      ? "Choose…"
      : selected.map(deliverableRequestLabel).join(", ");
  return (
    <div className={labelClass}>
      {label}
      <details className="group relative mt-1">
        <summary
          className={`${inputClass} mt-0 flex cursor-pointer list-none items-center justify-between gap-2`}
        >
          <span className={`truncate ${selected.length === 0 ? "text-neutral-400" : ""}`}>{summary}</span>
          <span className="text-neutral-400 group-open:rotate-180" aria-hidden>
            ▾
          </span>
        </summary>
        <div className="absolute z-10 mt-1 w-full rounded-md border border-black/10 bg-white p-2 shadow-lg">
          {options.map((o) => (
            <label
              key={o.value}
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm normal-case tracking-normal text-neutral-800 hover:bg-neutral-50"
            >
              <input
                type="checkbox"
                name={name}
                value={o.value}
                defaultChecked={selected.includes(o.value)}
                className="h-4 w-4"
              />
              {o.label}
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}

// A checkbox on a gate. Each click is its own form, so it records who
// ticked it and when (deal_checks), and unticking is logged too.
export function CheckToggle({
  def,
  checked,
  dealId,
  deliverableId,
}: {
  def: CheckDef;
  checked: boolean;
  dealId: string;
  deliverableId?: string;
}) {
  return (
    <form action={toggleCheck}>
      <input type="hidden" name="deal_id" value={dealId} />
      {deliverableId ? <input type="hidden" name="deliverable_id" value={deliverableId} /> : null}
      <input type="hidden" name="key" value={def.key} />
      <input type="hidden" name="on" value={checked ? "0" : "1"} />
      <button
        type="submit"
        className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-sm text-neutral-800 hover:bg-neutral-50"
      >
        <span
          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] ${
            checked ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300 bg-white"
          }`}
          aria-hidden
        >
          {checked ? "✓" : ""}
        </span>
        <span>{def.label}</span>
        {def.brandManagerOnly ? (
          <span className="text-[11px] text-neutral-400">(Brand Manager or admin)</span>
        ) : null}
      </button>
    </form>
  );
}

export function MissingList({ items }: { items: string[] }) {
  if (items.length === 0) {
    return <p className="text-sm text-emerald-700">Everything for this stage is done.</p>;
  }
  return (
    <div>
      <p className="text-sm font-medium text-neutral-700">Still needed before it can move on:</p>
      <ul className="mt-1 list-disc pl-5 text-sm text-amber-800">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
