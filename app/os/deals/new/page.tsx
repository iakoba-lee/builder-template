import { requireTeamMember } from "@/lib/data";
import { createDeal } from "../../actions";
import { DELIVERABLE_REQUEST_OPTIONS } from "@/lib/agency-os/stages";
import { MultiSelect, buttonClass, inputClass, labelClass } from "../../ui";

export default async function NewDealPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { supabase, member } = await requireTeamMember();
  const { error } = await searchParams;

  // Clients this person is assigned to (admins: all).
  const [{ data: clients }, { data: assigned }] = await Promise.all([
    supabase.from("clients").select("id, name").order("name"),
    member.id
      ? supabase.from("team_member_clients").select("client_id").eq("team_member_id", member.id)
      : Promise.resolve({ data: [] as { client_id: string }[] }),
  ]);
  const assignedIds = new Set((assigned ?? []).map((a) => a.client_id));
  const options = (clients ?? []).filter((c) => member.isAdmin || assignedIds.has(c.id));

  return (
    <main className="max-w-2xl px-8 py-8">
      <h1 className="text-3xl font-bold text-[#2f6bff]">New deal</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Starts in New Contact. You can fill in the rest on the deal page.
      </p>
      {error ? (
        <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      ) : null}

      <form action={createDeal} className="mt-6 grid gap-4 rounded-xl bg-white p-6 shadow-sm sm:grid-cols-2">
        <label className={`${labelClass} sm:col-span-2`}>
          Client
          <select name="client_id" required className={inputClass} defaultValue="">
            <option value="" disabled>
              Choose a client
            </option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          Deal title
          <input name="title" required placeholder="CA: Speedtest (Ookla)" className={inputClass} />
        </label>
        <label className={labelClass}>
          Brand
          <input name="brand_name" placeholder="Speedtest (Ookla)" className={inputClass} />
        </label>
        <label className={labelClass}>
          Inbound or outbound
          <select name="direction" className={inputClass} defaultValue="">
            <option value="">Not set</option>
            <option value="inbound">Inbound</option>
            <option value="outbound">Outbound</option>
          </select>
        </label>
        <label className={labelClass}>
          Contact name
          <input name="contact_name" className={inputClass} />
        </label>
        <label className={labelClass}>
          Contact email
          <input name="contact_email" type="email" className={inputClass} />
        </label>
        <label className={labelClass}>
          Channel
          <input name="channel" placeholder="Email, IG DM, Upfluence…" className={inputClass} />
        </label>
        <label className={labelClass}>
          Gmail thread link
          <input name="gmail_thread_url" className={inputClass} />
        </label>
        <div className="sm:col-span-2">
          <MultiSelect
            name="deliverable_requested"
            label="Deliverable requested"
            options={DELIVERABLE_REQUEST_OPTIONS}
            selected={[]}
          />
        </div>
        <div className="sm:col-span-2">
          <button type="submit" className={buttonClass}>
            Create deal
          </button>
        </div>
      </form>
    </main>
  );
}
