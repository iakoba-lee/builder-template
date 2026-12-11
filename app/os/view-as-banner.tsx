import { exitViewAs } from "./view-as-actions";

export function ViewAsBanner({
  name,
  roleLabel,
}: {
  name: string;
  roleLabel: string;
}) {
  return (
    <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--os-accent)] bg-[var(--os-accent)] px-4 py-2 text-sm text-[var(--os-bg)]">
      <p className="min-w-0 truncate">
        Viewing as <span className="font-semibold">{name}</span>
        <span className="opacity-80"> ({roleLabel})</span>
        <span className="opacity-80"> · look-around only</span>
      </p>
      <form action={exitViewAs}>
        <button
          type="submit"
          className="shrink-0 rounded-md bg-[var(--os-bg)] px-3 py-1 text-xs font-medium text-[var(--os-accent)] hover:bg-white"
        >
          Exit view
        </button>
      </form>
    </div>
  );
}
