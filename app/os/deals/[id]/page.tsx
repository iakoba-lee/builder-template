import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePage } from "@/lib/agency-os/access";
import {
  DEAL_STAGES,
  DELIVERABLE_TYPES,
  INVOICE_PROVIDERS,
  LOST_REASONS,
  PAYMENT_METHODS,
  ROLE_LABELS,
  dealStage,
  isArchived,
  deliverableStage,
  stageLabel,
  type FieldDef,
  type MoveDef,
} from "@/lib/agency-os/stages";
import { todayAgencyDay } from "@/lib/link-schedule";
import {
  addDeliverable,
  addInvoice,
  addPayment,
  deleteDeliverable,
  moveDeal,
  moveDeliverable,
  toggleRevisionItem,
  updateDeal,
  updateDeliverable,
  updateRound,
  upsertPost,
} from "../../actions";
import {
  CheckToggle,
  FieldInput,
  MissingList,
  buttonClass,
  fmtDay,
  fmtMoment,
  inputClass,
  labelClass,
  money,
  quietButtonClass,
  type Member,
} from "../../ui";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const card = "rounded-xl border border-[var(--os-border)] bg-[var(--os-bg)] p-6 shadow-sm";

export default async function DealPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; missing?: string; for?: string; moved?: string; saved?: string }>;
}) {
  const { supabase, effective, viewAs } = await requirePage("deal");
  const { id } = await params;
  const flash = await searchParams;
  const today = todayAgencyDay();
  const readOnly = !!viewAs;

  const { data: deal } = await supabase.from("deals").select("*").eq("id", id).maybeSingle();
  if (!deal) notFound();

  // Viewing as a non-admin: only show deals on their assigned clients.
  if (!effective.isAdmin && effective.id) {
    const { data: assigned } = await supabase
      .from("team_member_clients")
      .select("client_id")
      .eq("team_member_id", effective.id)
      .eq("client_id", deal.client_id)
      .maybeSingle();
    if (!assigned) notFound();
  }

  const [
    { data: client },
    { data: members },
    { data: org },
    { data: contact },
    { data: deliverables },
    { data: checks },
    { data: rounds },
    { data: items },
    { data: posts },
    { data: invoices },
    { data: payments },
    { data: history },
    { data: changes },
    { data: dealMissing },
  ] = await Promise.all([
    supabase.from("clients").select("id, name, slug").eq("id", deal.client_id).single(),
    supabase.from("team_members").select("id, display_name, role").eq("active", true).order("display_name"),
    deal.brand_org_id
      ? supabase.from("organizations").select("name").eq("id", deal.brand_org_id).single()
      : Promise.resolve({ data: null }),
    deal.contact_id
      ? supabase.from("contacts").select("name, email").eq("id", deal.contact_id).single()
      : Promise.resolve({ data: null }),
    supabase.from("deliverables").select("*").eq("deal_id", id).order("created_at"),
    supabase.from("deal_checks").select("deliverable_id, key, checked_by, checked_at").eq("deal_id", id),
    supabase.from("revision_rounds").select("*").eq("deal_id", id).order("round_number"),
    supabase.from("revision_items").select("*").eq("deal_id", id).order("position"),
    supabase.from("deliverable_posts").select("*").eq("deal_id", id),
    supabase.from("invoices").select("*").eq("deal_id", id).order("created_at"),
    supabase.from("payments").select("*").eq("deal_id", id).order("received_on"),
    supabase.from("stage_history").select("*").eq("deal_id", id).order("moved_at", { ascending: false }),
    supabase
      .from("deal_changes")
      .select("table_name, field, old_value, new_value, changed_by, changed_by_email, changed_at, op")
      .eq("deal_id", id)
      .eq("op", "update")
      .order("changed_at", { ascending: false })
      .limit(25),
    supabase.rpc("deal_missing", { p_deal_id: id }),
  ]);

  const memberList = (members ?? []) as Member[];
  const memberById = new Map(memberList.map((m) => [m.id, m]));
  const nameOf = (memberId: string | null | undefined, fallback = "—") =>
    (memberId && memberById.get(memberId)?.display_name) || fallback;
  const ownerOf = (row: Row) =>
    nameOf(row.owner_member_id, row.owner_role ? ROLE_LABELS[row.owner_role] ?? row.owner_role : "Unowned");

  const dlvs = (deliverables ?? []) as Row[];
  const dlvMissing = new Map<string, string[]>();
  await Promise.all(
    dlvs
      .filter((v) => v.stage && v.stage !== "complete")
      .map(async (v) => {
        const { data } = await supabase.rpc("deliverable_missing", { p_deliverable_id: v.id });
        dlvMissing.set(v.id, (data as string[]) ?? []);
      }),
  );

  const checkSet = new Set((checks ?? []).map((c: Row) => `${c.deliverable_id ?? ""}:${c.key}`));
  const isChecked = (key: string, deliverableId?: string) => checkSet.has(`${deliverableId ?? ""}:${key}`);

  const stage = dealStage(deal.stage)!;
  const archived = isArchived(deal.closed_at);
  const open = !["paid", "lost"].includes(deal.stage);
  const overdue = open && deal.next_due_on && deal.next_due_on < today;

  // Values for the brand/contact pseudo-fields.
  const dealValues: Row = {
    ...deal,
    brand_name: org?.name ?? "",
    contact_name: contact?.name ?? "",
    contact_email: contact?.email ?? "",
  };

  const invoiced = (invoices ?? []).reduce((sum: number, i: Row) => sum + Number(i.amount), 0);
  const received = (payments ?? []).reduce((sum: number, p: Row) => sum + Number(p.amount), 0);
  const dealInvoice = (invoices ?? []).find((i: Row) => i.kind === "deal");

  const flashMissing = flash.missing ? flash.missing.split("|") : [];

  return (
    <main className="max-w-5xl px-8 py-8">
      <Link
        href="/os"
        className="text-sm text-[var(--os-accent)] hover:underline"
      >
        ← Deal tracker
      </Link>

      <fieldset disabled={readOnly} className="min-w-0 border-0 p-0 disabled:opacity-90">
      {/* Header ----------------------------------------------------------- */}
      <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-[var(--os-fg)]">{deal.title}</h1>
          <p className="mt-1 text-sm text-[var(--os-sidebar)]">
            {client?.name}
            {org?.name ? ` · ${org.name}` : ""}
            {deal.direction ? ` · ${deal.direction}` : ""}
          </p>
        </div>
        <div className="text-right text-sm">
          <span className="inline-block rounded-full bg-[var(--os-sidebar)] px-3 py-1 text-xs font-semibold text-[var(--os-bg)]">
            {stage.number ? `${stage.number}. ` : ""}
            {stage.label}
          </span>
          {open ? (
            <p className="mt-2 text-[var(--os-sidebar)]">
              Owner: <span className="font-medium text-[var(--os-fg)]">{ownerOf(deal)}</span>
              {" · "}
              <span className={overdue ? "font-semibold text-red-600" : ""}>
                {overdue ? "Overdue " : "Due "}
                {fmtDay(deal.next_due_on)}
              </span>
            </p>
          ) : null}
          {archived ? <p className="mt-2 text-[var(--os-muted)]">Archived. Read-only.</p> : null}
        </div>
      </div>

      {flash.error ? (
        <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{flash.error}</p>
      ) : null}
      {flashMissing.length > 0 && !flash.for ? (
        <div className="mt-4 rounded-lg bg-amber-50 px-4 py-3">
          <p className="text-sm font-medium text-amber-900">The move was refused. Fill these in first:</p>
          <ul className="mt-1 list-disc pl-5 text-sm text-amber-900">
            {flashMissing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {flash.moved ? (
        <p className="mt-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Moved. The history below has the record.</p>
      ) : null}
      {flash.saved ? (
        <p className="mt-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Saved.</p>
      ) : null}

      {/* Current deal stage --------------------------------------------------- */}
      {open && deal.stage !== "in_production" ? (
        <section id="stage" className={`${card} mt-6`}>
          <h2 className="text-lg font-semibold">
            {stage.label} <span className="text-sm font-normal text-neutral-500">· {stage.ownerLabel}</span>
          </h2>

          {deal.stage === "deal_made" && !dealInvoice ? (
            <p className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Create the invoice and record it under Money below. The deal can&apos;t move until it&apos;s recorded.
            </p>
          ) : null}

          <div className="mt-4">
            <MissingList items={(dealMissing as string[]) ?? []} />
          </div>

          {stage.checks.length > 0 ? (
            <div className="mt-4 grid gap-1 sm:grid-cols-2">
              {stage.checks.map((c) => (
                <CheckToggle key={c.key} def={c} checked={isChecked(c.key)} dealId={deal.id} />
              ))}
            </div>
          ) : null}

          {stage.fields.length > 0 ? (
            <FieldsForm action={updateDeal} hidden={{ deal_id: deal.id }} fields={stage.fields} values={dealValues} members={memberList} />
          ) : null}

          {deal.stage === "deal_made" || deal.stage === "awaiting_shipment" ? (
            <p className="mt-4 text-sm text-neutral-600">
              Add the videos under Deliverables below. Each one starts at Scripted when production begins.
            </p>
          ) : null}

          <Moves moves={stage.moves} dealId={deal.id} physical={deal.physical_product} />
        </section>
      ) : null}

      {deal.stage === "in_production" ? (
        <section id="stage" className={`${card} mt-6`}>
          <h2 className="text-lg font-semibold">In production</h2>
          <p className="mt-2 text-sm text-neutral-600">
            Each video moves on its own below. The deal moves to AR when the last one is posted.
          </p>
          <Moves moves={stage.moves.filter((m) => m.kind === "lost")} dealId={deal.id} physical={deal.physical_product} />
        </section>
      ) : null}

      {deal.stage === "lost" ? (
        <section className={`${card} mt-6`}>
          <h2 className="text-lg font-semibold">Lost</h2>
          <p className="mt-2 text-sm text-neutral-700">
            {LOST_REASONS.find((r) => r.value === deal.lost_reason)?.label ?? deal.lost_reason}: {deal.lost_note}
          </p>
        </section>
      ) : null}

      {/* Deliverables -------------------------------------------------------- */}
      <section id="deliverables" className={`${card} mt-6`}>
        <h2 className="text-lg font-semibold">Deliverables</h2>
        {dlvs.length === 0 ? <p className="mt-2 text-sm text-neutral-500">No videos added yet.</p> : null}
        <div className="mt-4 flex flex-col gap-4">
          {dlvs.map((v) => {
            const vStage = deliverableStage(v.stage);
            const vRounds = (rounds ?? []).filter((r: Row) => r.deliverable_id === v.id);
            const current = vRounds[vRounds.length - 1] as Row | undefined;
            const vOverdue = v.stage && v.stage !== "complete" && v.next_due_on && v.next_due_on < today;
            const limit = deal.revision_limit;
            const checksHere = (vStage?.checks ?? []).filter(
              (c) => c.key !== "script_brand_approved" || deal.script_brand_approval_required,
            );
            return (
              <article key={v.id} id={`d-${v.id}`} className="rounded-lg border border-black/10 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold">
                      {v.label || DELIVERABLE_TYPES.find((t) => t.value === v.type)?.label}
                    </h3>
                    <p className="text-xs text-neutral-500">
                      {DELIVERABLE_TYPES.find((t) => t.value === v.type)?.label}
                      {vRounds.length > 0 ? ` · ${vRounds.length} revision round${vRounds.length === 1 ? "" : "s"}` : ""}
                      {limit != null ? ` of ${limit} included` : ""}
                    </p>
                  </div>
                  <div className="text-right text-sm">
                    <span className="inline-block rounded-full bg-[var(--os-muted)]/25 px-3 py-1 text-xs font-semibold text-[var(--os-fg)]">
                      {vStage?.number ? `${vStage.number}. ` : ""}
                      {stageLabel(v.stage)}
                    </span>
                    {v.stage && v.stage !== "complete" ? (
                      <p className="mt-1 text-xs text-neutral-600">
                        {ownerOf(v)} ·{" "}
                        <span className={vOverdue ? "font-semibold text-red-600" : ""}>
                          {vOverdue ? "Overdue " : "Due "}
                          {fmtDay(v.next_due_on)}
                        </span>
                      </p>
                    ) : null}
                  </div>
                </div>

                {flash.for === v.id && flashMissing.length > 0 ? (
                  <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    The move was refused. Still needed: {flashMissing.join(", ")}
                  </div>
                ) : null}

                {vStage && v.stage !== "complete" ? (
                  <div className="mt-3">
                    <MissingList items={dlvMissing.get(v.id) ?? []} />
                    {v.stage === "ready_to_film" && deal.post_deadline ? (
                      <p className="mt-2 text-xs text-neutral-500">
                        Recommended film date: {fmtDay(shiftDay(deal.post_deadline, -7))} (a week before the post deadline).
                      </p>
                    ) : null}
                    {checksHere.length > 0 ? (
                      <div className="mt-3 grid gap-1 sm:grid-cols-2">
                        {checksHere.map((c) => (
                          <CheckToggle key={c.key} def={c} checked={isChecked(c.key, v.id)} dealId={deal.id} deliverableId={v.id} />
                        ))}
                      </div>
                    ) : null}
                    {vStage.fields.length > 0 ? (
                      <FieldsForm
                        action={updateDeliverable}
                        hidden={{ deal_id: deal.id, deliverable_id: v.id }}
                        fields={vStage.fields}
                        values={v}
                        members={memberList}
                      />
                    ) : null}

                    {(v.stage === "revision_refilm" || v.stage === "revision_edit") && current ? (
                      <RoundPanel
                        round={current}
                        items={(items ?? []).filter((i: Row) => i.round_id === current.id)}
                        stage={v.stage}
                        dealId={deal.id}
                        deliverableId={v.id}
                      />
                    ) : null}

                    {v.stage === "posted" ? (
                      <PostsPanel
                        platforms={v.required_platforms ?? []}
                        posts={(posts ?? []).filter((p: Row) => p.deliverable_id === v.id)}
                        dealId={deal.id}
                        deliverableId={v.id}
                        adCodes={deal.ad_codes_required}
                      />
                    ) : null}

                    {deal.stage === "in_production" ? (
                      <DeliverableMoves moves={vStage.moves} dealId={deal.id} deliverableId={v.id} />
                    ) : null}
                  </div>
                ) : null}

                {!v.stage ? (
                  <div className="mt-3 flex items-center justify-between">
                    <p className="text-sm text-neutral-500">Starts at Scripted when the deal goes into production.</p>
                    <form action={deleteDeliverable}>
                      <input type="hidden" name="deal_id" value={deal.id} />
                      <input type="hidden" name="deliverable_id" value={v.id} />
                      <button type="submit" className="text-xs text-red-600 hover:underline">
                        Remove
                      </button>
                    </form>
                  </div>
                ) : null}

                {vRounds.length > 0 ? <RoundsTable rounds={vRounds} items={(items ?? []) as Row[]} /> : null}
              </article>
            );
          })}
        </div>

        {open && !archived ? (
          <form action={addDeliverable} className="mt-4 flex flex-wrap items-end gap-3">
            <input type="hidden" name="deal_id" value={deal.id} />
            <label className={labelClass}>
              Type
              <select name="type" className={inputClass} defaultValue="long_form">
                {DELIVERABLE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Label (optional)
              <input name="label" placeholder="YouTube integration" className={inputClass} />
            </label>
            <button type="submit" className={quietButtonClass}>
              Add deliverable
            </button>
          </form>
        ) : null}
      </section>

      {/* Money ----------------------------------------------------------------- */}
      <section id="money" className={`${card} mt-6`}>
        <h2 className="text-lg font-semibold">Money</h2>
        <p className="mt-1 text-sm text-neutral-600">
          Deal value {money(deal.deal_value)} · Commission {deal.commission_pct != null ? `${deal.commission_pct}%` : "—"} · Invoiced{" "}
          {money(invoiced)} · Received {money(received)}
        </p>
        <div className="mt-4 flex flex-col gap-3">
          {(invoices ?? []).map((inv: Row) => {
            const paid = (payments ?? []).filter((p: Row) => p.invoice_id === inv.id);
            const paidSum = paid.reduce((s: number, p: Row) => s + Number(p.amount), 0);
            const status =
              paidSum >= Number(inv.amount)
                ? "Paid"
                : inv.due_on && shiftDay(inv.due_on, 5) < today
                  ? "Overdue: follow up personally"
                  : paidSum > 0
                    ? "Partly paid"
                    : "Unpaid";
            return (
              <div key={inv.id} className="rounded-lg border border-black/10 p-4 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="font-medium">
                    Invoice {inv.number ?? "(no number)"} · {money(inv.amount)}
                    {inv.kind === "extra_revision" ? " · extra revision" : ""}
                  </p>
                  <p className={status.startsWith("Overdue") ? "font-semibold text-red-600" : "text-neutral-600"}>
                    {status} · due {fmtDay(inv.due_on)}
                  </p>
                </div>
                {inv.url ? (
                  <a href={inv.url} target="_blank" rel="noreferrer" className="text-xs text-[var(--os-accent)] hover:underline">
                    Open invoice
                  </a>
                ) : null}
                {paid.length > 0 ? (
                  <ul className="mt-2 text-xs text-neutral-600">
                    {paid.map((p: Row) => (
                      <li key={p.id}>
                        {money(p.amount)} on {fmtDay(p.received_on)} via{" "}
                        {p.method === "other_platform" ? p.method_other : PAYMENT_METHODS.find((m) => m.value === p.method)?.label}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {paidSum < Number(inv.amount) && !archived ? (
                  <form action={addPayment} className="mt-3 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="deal_id" value={deal.id} />
                    <input type="hidden" name="invoice_id" value={inv.id} />
                    <label className={labelClass}>
                      Amount
                      <input name="amount" type="number" step="0.01" required className={inputClass} defaultValue={Number(inv.amount) - paidSum} />
                    </label>
                    <label className={labelClass}>
                      Received on
                      <input name="received_on" type="date" required defaultValue={today} className={inputClass} />
                    </label>
                    <label className={labelClass}>
                      Method
                      <select name="method" className={inputClass} defaultValue="bank_transfer">
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={labelClass}>
                      Platform (if other)
                      <input name="method_other" placeholder="Upfluence, Ramp…" className={inputClass} />
                    </label>
                    <button type="submit" className={quietButtonClass}>
                      Record payment
                    </button>
                  </form>
                ) : null}
              </div>
            );
          })}
        </div>
        {!archived && deal.stage !== "lost" ? (
          <details className="mt-4" open={deal.stage === "deal_made" && !dealInvoice}>
            <summary className="cursor-pointer text-sm font-medium text-[var(--os-accent)]">Record an invoice</summary>
            <form action={addInvoice} className="mt-3 grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="deal_id" value={deal.id} />
              <label className={labelClass}>
                Number
                <input name="number" className={inputClass} />
              </label>
              <label className={labelClass}>
                Link
                <input name="url" className={inputClass} />
              </label>
              <label className={labelClass}>
                Amount ($)
                <input name="amount" type="number" step="0.01" required className={inputClass} defaultValue={deal.deal_value ?? ""} />
              </label>
              <label className={labelClass}>
                Issued on
                <input name="issued_on" type="date" defaultValue={today} className={inputClass} />
              </label>
              <label className={labelClass}>
                Due on
                <input name="due_on" type="date" className={inputClass} />
              </label>
              <label className={labelClass}>
                Provider
                <select name="provider" className={inputClass} defaultValue="mercury">
                  {INVOICE_PROVIDERS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                Kind
                <select name="kind" className={inputClass} defaultValue={dealInvoice ? "extra_revision" : "deal"}>
                  <option value="deal">Deal invoice</option>
                  <option value="extra_revision">Extra revision</option>
                </select>
              </label>
              <div className="flex items-end">
                <button type="submit" className={buttonClass}>
                  Save invoice
                </button>
              </div>
            </form>
          </details>
        ) : null}
      </section>

      {/* All details ------------------------------------------------------------ */}
      <details className={`${card} mt-6`}>
        <summary className="cursor-pointer text-lg font-semibold">All deal details</summary>
        <form action={updateDeal} className="mt-4">
          <input type="hidden" name="deal_id" value={deal.id} />
          <input
            type="hidden"
            name="fields"
            value={DEAL_STAGES.flatMap((s) => s.fields.map((f) => f.key)).join(",")}
          />
          {DEAL_STAGES.filter((s) => s.fields.length > 0).map((s) => (
            <fieldset key={s.key} className="mt-4 first:mt-0">
              <legend className="text-sm font-semibold text-neutral-800">{s.label}</legend>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                {s.fields.map((f) => (
                  <FieldInput key={f.key} def={f} value={dealValues[f.key]} members={memberList} />
                ))}
              </div>
            </fieldset>
          ))}
          <fieldset className="mt-4">
            <legend className="text-sm font-semibold text-neutral-800">Owner and due date</legend>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>
                Owner
                <select name="owner_member_id" defaultValue={deal.owner_member_id ?? ""} className={inputClass}>
                  <option value="">{deal.owner_role ? ROLE_LABELS[deal.owner_role] : "Unowned"}</option>
                  {memberList.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                Due date
                <input type="date" name="next_due_on" defaultValue={deal.next_due_on ?? ""} className={inputClass} />
              </label>
            </div>
          </fieldset>
          <button type="submit" className={`${buttonClass} mt-4`}>
            Save details
          </button>
        </form>
      </details>

      {/* History ------------------------------------------------------------------ */}
      <section id="history" className={`${card} mt-6`}>
        <h2 className="text-lg font-semibold">History</h2>
        <ol className="mt-3 flex flex-col gap-2 text-sm">
          {(history ?? []).map((h: Row) => {
            const v = dlvs.find((d) => d.id === h.deliverable_id);
            return (
              <li key={h.id} className="flex flex-wrap gap-x-2 border-b border-black/5 pb-2">
                <span className="w-32 shrink-0 text-neutral-500">{fmtMoment(h.moved_at)}</span>
                <span className="text-neutral-900">
                  {v ? <span className="font-medium">{v.label || v.type}: </span> : null}
                  {stageLabel(h.from_stage)} → {stageLabel(h.to_stage)}
                </span>
                <span className="text-neutral-500">
                  by {nameOf(h.moved_by, h.moved_by_email ?? (h.source === "system" ? "the system" : "import"))}
                  {h.source !== "user" ? ` (${h.source})` : ""}
                </span>
                {h.note ? <span className="w-full pl-32 text-neutral-600">“{h.note}”</span> : null}
              </li>
            );
          })}
          {(history ?? []).length === 0 ? <li className="text-neutral-500">No moves yet.</li> : null}
        </ol>
        {(changes ?? []).length > 0 ? (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-medium text-neutral-700">Recent field changes</summary>
            <ul className="mt-2 flex flex-col gap-1 text-xs text-neutral-600">
              {(changes ?? []).map((c: Row, i: number) => (
                <li key={i}>
                  {fmtMoment(c.changed_at)} · {nameOf(c.changed_by, c.changed_by_email)} changed{" "}
                  <span className="font-mono">{c.field}</span>
                  {c.table_name !== "deals" ? ` (${c.table_name})` : ""}: {short(c.old_value)} → {short(c.new_value)}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
      </fieldset>
    </main>
  );
}

// --- Pieces ---------------------------------------------------------------

function shiftDay(day: string, offset: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10);
}

function short(value: unknown): string {
  if (value == null) return "empty";
  const s = typeof value === "string" ? value : JSON.stringify(value);
  return s.length > 40 ? `${s.slice(0, 40)}…` : s;
}

function FieldsForm({
  action,
  hidden,
  fields,
  values,
  members,
}: {
  action: (formData: FormData) => Promise<void>;
  hidden: Record<string, string>;
  fields: FieldDef[];
  values: Row;
  members: Member[];
}) {
  return (
    <form action={action} className="mt-4">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <input type="hidden" name="fields" value={fields.map((f) => f.key).join(",")} />
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => (
          <FieldInput key={f.key} def={f} value={values[f.key]} members={members} />
        ))}
      </div>
      <button type="submit" className={`${quietButtonClass} mt-3`}>
        Save
      </button>
    </form>
  );
}

function Moves({ moves, dealId, physical }: { moves: MoveDef[]; dealId: string; physical: boolean | null }) {
  // Deal Made offers the next stage that matches "physical product".
  const shown = moves.filter(
    (m) =>
      !(m.to === "awaiting_shipment" && physical === false) &&
      !(m.to === "in_production" && physical === true && moves.some((x) => x.to === "awaiting_shipment")),
  );
  return (
    <div className="mt-5 flex flex-wrap items-start gap-3 border-t border-black/5 pt-4">
      {shown
        .filter((m) => m.kind !== "lost")
        .map((m) => (
          <form key={m.to} action={moveDeal}>
            <input type="hidden" name="deal_id" value={dealId} />
            <input type="hidden" name="to" value={m.to} />
            <button type="submit" className={buttonClass}>
              {m.label} →
            </button>
          </form>
        ))}
      {shown.some((m) => m.kind === "lost") ? (
        <details className="ml-auto">
          <summary className="cursor-pointer py-2 text-sm text-red-600">Mark lost</summary>
          <form action={moveDeal} className="mt-2 flex w-72 flex-col gap-2">
            <input type="hidden" name="deal_id" value={dealId} />
            <input type="hidden" name="to" value="lost" />
            <select name="lost_reason" required className={inputClass} defaultValue="">
              <option value="" disabled>
                Reason
              </option>
              {LOST_REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
            <textarea name="note" required placeholder="What happened?" rows={2} className={inputClass} />
            <button type="submit" className="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700">
              Mark lost
            </button>
          </form>
        </details>
      ) : null}
    </div>
  );
}

function DeliverableMoves({ moves, dealId, deliverableId }: { moves: MoveDef[]; dealId: string; deliverableId: string }) {
  return (
    <div className="mt-4 flex flex-wrap items-start gap-3 border-t border-black/5 pt-3">
      {moves.map((m) => {
        if (m.kind === "forward" || m.kind === "approve") {
          return (
            <form key={m.to} action={moveDeliverable}>
              <input type="hidden" name="deal_id" value={dealId} />
              <input type="hidden" name="deliverable_id" value={deliverableId} />
              <input type="hidden" name="to" value={m.to} />
              <button type="submit" className={buttonClass}>
                {m.label} →
              </button>
            </form>
          );
        }
        return (
          <details key={m.to}>
            <summary className={`${quietButtonClass} cursor-pointer list-none`}>{m.label}</summary>
            <form action={moveDeliverable} className="mt-2 flex w-80 flex-col gap-2">
              <input type="hidden" name="deal_id" value={dealId} />
              <input type="hidden" name="deliverable_id" value={deliverableId} />
              <input type="hidden" name="to" value={m.to} />
              {m.kind === "round" ? (
                <textarea
                  name="items"
                  required
                  rows={4}
                  placeholder={"Paste the brand's requested changes, one per line"}
                  className={inputClass}
                />
              ) : (
                <textarea name="note" required rows={3} placeholder="What should the editor fix?" className={inputClass} />
              )}
              <button type="submit" className={buttonClass}>
                {m.kind === "round" ? "Start revision round" : "Send back to editor"}
              </button>
            </form>
          </details>
        );
      })}
    </div>
  );
}

function RoundPanel({
  round,
  items,
  stage,
  dealId,
  deliverableId,
}: {
  round: Row;
  items: Row[];
  stage: string;
  dealId: string;
  deliverableId: string;
}) {
  return (
    <div className="mt-4 rounded-lg border border-[var(--os-border)] bg-[var(--os-muted)]/15 p-4">
      <p className="text-sm font-semibold">
        Round {round.round_number} · {round.type === "refilm_edit" ? "Re-film + edit" : "Edit only"}
        {round.billable ? <span className="ml-2 rounded bg-amber-200 px-1.5 text-xs text-amber-900">Billable</span> : null}
      </p>
      <ul className="mt-2 flex flex-col gap-1">
        {items.map((item) => (
          <li key={item.id}>
            <form action={toggleRevisionItem}>
              <input type="hidden" name="deal_id" value={dealId} />
              <input type="hidden" name="deliverable_id" value={deliverableId} />
              <input type="hidden" name="item_id" value={item.id} />
              <input type="hidden" name="on" value={item.addressed_at ? "0" : "1"} />
              <button type="submit" className="flex items-start gap-2 text-left text-sm">
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] ${
                    item.addressed_at
                      ? "border-[var(--os-accent)] bg-[var(--os-accent)] text-[var(--os-bg)]"
                      : "border-[var(--os-border)] bg-[var(--os-bg)]"
                  }`}
                >
                  {item.addressed_at ? "✓" : ""}
                </span>
                <span className={item.addressed_at ? "text-[var(--os-muted)] line-through" : ""}>{item.text}</span>
              </button>
            </form>
          </li>
        ))}
      </ul>
      <form action={updateRound} className="mt-3 grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="deal_id" value={dealId} />
        <input type="hidden" name="deliverable_id" value={deliverableId} />
        <input type="hidden" name="round_id" value={round.id} />
        {stage === "revision_refilm" ? (
          <label className={labelClass}>
            New footage link
            <input name="new_footage_url" defaultValue={round.new_footage_url ?? ""} className={inputClass} />
          </label>
        ) : (
          <>
            <label className={labelClass}>
              Revised draft link
              <input name="revised_draft_url" defaultValue={round.revised_draft_url ?? ""} className={inputClass} />
            </label>
            <label className={labelClass}>
              Revised draft checked
              <select name="review_checked" defaultValue={round.review_checked_at ? "1" : "0"} className={inputClass}>
                <option value="0">Not yet</option>
                <option value="1">Checked</option>
              </select>
            </label>
          </>
        )}
        <div className="flex items-end">
          <button type="submit" className={quietButtonClass}>
            Save round
          </button>
        </div>
      </form>
    </div>
  );
}

function PostsPanel({
  platforms,
  posts,
  dealId,
  deliverableId,
  adCodes,
}: {
  platforms: string[];
  posts: Row[];
  dealId: string;
  deliverableId: string;
  adCodes: boolean;
}) {
  if (platforms.length === 0) {
    return <p className="mt-3 text-sm text-neutral-500">No required platforms set. Add them at Accepted.</p>;
  }
  return (
    <div className="mt-4 flex flex-col gap-2">
      {platforms.map((platform) => {
        const post = posts.find((p) => p.platform === platform);
        return (
          <form key={platform} action={upsertPost} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="deal_id" value={dealId} />
            <input type="hidden" name="deliverable_id" value={deliverableId} />
            <input type="hidden" name="platform" value={platform} />
            <span className="w-24 pb-2 text-sm font-medium capitalize">{platform}</span>
            <label className={labelClass}>
              Live link
              <input name="live_url" defaultValue={post?.live_url ?? ""} className={inputClass} />
            </label>
            {adCodes ? (
              <>
                <label className={labelClass}>
                  Ad code
                  <input name="ad_code" defaultValue={post?.ad_code ?? ""} className={inputClass} />
                </label>
                <label className={labelClass}>
                  Code expires
                  <input type="date" name="ad_code_expires_on" defaultValue={post?.ad_code_expires_on ?? ""} className={inputClass} />
                </label>
              </>
            ) : null}
            <button type="submit" className={quietButtonClass}>
              Save
            </button>
          </form>
        );
      })}
    </div>
  );
}

function RoundsTable({ rounds, items }: { rounds: Row[]; items: Row[] }) {
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-xs font-medium text-neutral-600">Revision history</summary>
      <table className="mt-2 w-full text-left text-xs">
        <thead className="text-neutral-500">
          <tr>
            <th className="py-1">Round</th>
            <th>Type</th>
            <th>Requested</th>
            <th>Re-filmed</th>
            <th>Sent back</th>
            <th>Brand replied</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {rounds.map((r) => (
            <tr key={r.id} className="border-t border-black/5 align-top">
              <td className="py-1">
                {r.round_number}
                {r.billable ? " · billable" : ""}
              </td>
              <td>{r.type === "refilm_edit" ? "Re-film + edit" : "Edit only"}</td>
              <td>{fmtMoment(r.requested_at)}</td>
              <td>{fmtMoment(r.refilm_done_at)}</td>
              <td>{fmtMoment(r.sent_back_at)}</td>
              <td>{fmtMoment(r.brand_replied_at)}</td>
              <td>
                {items
                  .filter((i) => i.round_id === r.id)
                  .map((i) => i.text)
                  .join("; ")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
