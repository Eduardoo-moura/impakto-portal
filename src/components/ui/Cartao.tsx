export function Cartao({
  titulo,
  acoes,
  children,
  className = "",
  densidade = "normal",
}: {
  titulo?: React.ReactNode;
  acoes?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  densidade?: "normal" | "compacto";
}) {
  return (
    <section
      className={`flex min-h-0 flex-col overflow-hidden rounded-lg border border-borda bg-superficie shadow-sm ${className}`}
    >
      {(titulo || acoes) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-borda bg-superficie-2 px-3 py-2">
          <h2 className="text-xs font-bold uppercase tracking-widest text-texto-2">{titulo}</h2>
          {acoes ? <div className="flex flex-wrap items-center gap-2">{acoes}</div> : null}
        </header>
      )}
      <div className={`min-h-0 flex-1 ${densidade === "compacto" ? "p-2" : "p-3"}`}>{children}</div>
    </section>
  );
}
