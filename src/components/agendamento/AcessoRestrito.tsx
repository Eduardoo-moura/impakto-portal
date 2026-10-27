/** "Acesso restrito" do prototipo: a pagina existe, o nivel do usuario nao alcanca. */
export function AcessoRestrito({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-[1600px] p-4">
      <section className="rounded-lg border border-borda bg-superficie px-6 py-14 text-center shadow-sm">
        <div className="text-4xl" aria-hidden>
          🔒
        </div>
        <h2 className="mt-3 text-lg font-bold text-texto">Acesso restrito</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-texto-2">{children}</p>
      </section>
    </main>
  );
}
