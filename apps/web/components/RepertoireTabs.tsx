/** Les onglets du répertoire : tes fichiers, tes progrès, le test éclair. */
export function RepertoireTabs({ active }: { active: "files" | "stats" | "test" }) {
  const tabs = [["files", "/repertoire", "Mes fichiers"], ["stats", "/repertoire/progres", "Mes progrès"], ["test", "/repertoire/test", "Test éclair"]] as const;
  return (
    <nav className="-mb-1 flex items-center gap-1 overflow-x-auto text-sm" aria-label="Répertoire">
      {tabs.map(([k, href, label]) => k === active
        ? <span key={k} aria-current="page" className="shrink-0 rounded-lg bg-surface-2 px-2.5 py-1 font-semibold ring-1 ring-neon/40">{label}</span>
        : <a key={k} href={href} className="shrink-0 rounded-lg px-2.5 py-1 text-muted hover:bg-surface-2 hover:text-text">{label}</a>)}
    </nav>
  );
}
