export function Cartao({
  titulo,
  centro,
  acoes,
  children,
  className = "",
  densidade = "normal",
}: {
  titulo?: React.ReactNode;
  /** Vai no meio do cabecalho, entre o titulo e as acoes (ex.: pesquisa). */
  centro?: React.ReactNode;
  acoes?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  densidade?: "normal" | "compacto";
}) {
  return (
    <section
      className={`flex min-h-0 flex-col overflow-hidden rounded-lg border border-borda bg-superficie shadow-sm ${className}`}
    >
      {(titulo || centro || acoes) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-borda bg-superficie-2 px-3 py-2">
          <h2 className="text-xs font-bold uppercase tracking-widest text-texto-2">{titulo}</h2>
          {centro ? (
            <div className="flex min-w-[12rem] flex-1 justify-center">{centro}</div>
          ) : null}
          {acoes ? <div className="flex flex-wrap items-center gap-2">{acoes}</div> : null}
        </header>
      )}
      <div className={`min-h-0 flex-1 ${densidade === "compacto" ? "p-2" : "p-3"}`}>{children}</div>
    </section>
  );
}
