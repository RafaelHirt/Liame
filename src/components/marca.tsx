/** Marca do Liame: dois elos entrelaçados. */
export function Marca({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 font-semibold tracking-tight ${className}`}>
      <svg viewBox="0 0 32 20" aria-hidden="true" className="h-5 w-8">
        <rect x="1.5" y="3" width="17" height="14" rx="7" fill="none" stroke="currentColor" strokeWidth="2.6" />
        <rect x="13.5" y="3" width="17" height="14" rx="7" fill="none" stroke="#5fc3a8" strokeWidth="2.6" />
      </svg>
      Liame
    </span>
  );
}
