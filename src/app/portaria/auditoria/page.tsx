import { redirect } from "next/navigation";
import { exigirDepartamento } from "@/lib/auth/sessao";
import { obterAuditoria, obterPorteirosParaFiltro } from "@/lib/portaria/dados";
import { DIAS_INICIAIS_AUDITORIA } from "@/lib/portaria/constantes";
import { formatarDataHoraSegundos, hojeNoFuso, somarDias } from "@/lib/portaria/datas";
import { Cartao } from "@/components/ui/Cartao";
import { Botao } from "@/components/ui/Botao";

export const dynamic = "force-dynamic";
export const metadata = { title: "Auditoria — Portaria" };

const TIPOS = ["", "ACESSO", "VEICULO", "MERCADORIA", "USUARIO"];

const CORES_TIPO: Record<string, string> = {
  ACESSO: "bg-superficie-3 text-texto-2",
  VEICULO: "bg-marca-tenue text-marca-contraste",
  MERCADORIA: "bg-ok-tenue text-ok-texto",
  USUARIO: "bg-atencao-tenue text-atencao-texto",
};

export default async function PaginaAuditoria({
  searchParams,
}: {
  searchParams: Promise<{ de?: string; ate?: string; tipo?: string; usuario?: string; pagina?: string }>;
}) {
  // Segunda barreira: o menu fica oculto para o nivel 2 E a rota revalida.
  const { ehAdmin } = await exigirDepartamento("portaria");
  if (!ehAdmin) redirect("/portaria?negado=auditoria");

  const p = await searchParams;
  const de = p.de || somarDias(hojeNoFuso(), -(DIAS_INICIAIS_AUDITORIA - 1));
  const ate = p.ate || hojeNoFuso();
  const pagina = Math.max(Number(p.pagina) || 1, 1);

  const [{ linhas, total }, porteiros] = await Promise.all([
    obterAuditoria({ de, ate, tipo: p.tipo, usuario: p.usuario, pagina, porPagina: 200 }),
    obterPorteirosParaFiltro(),
  ]);

  const paginas = Math.max(Math.ceil(total / 200), 1);

  return (
    <main className="mx-auto w-full max-w-[1500px] p-4">
      <Cartao
        titulo={`Trilha de auditoria — ${total} evento(s)`}
        densidade="compacto"
        acoes={
          <form className="flex flex-wrap items-end gap-2" method="get">
            <label className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
              De
              <input
                type="date"
                name="de"
                defaultValue={de}
                className="ml-1 rounded border border-borda-forte px-2 py-1 text-sm font-normal normal-case"
              />
            </label>
            <label className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
              Ate
              <input
                type="date"
                name="ate"
                defaultValue={ate}
                className="ml-1 rounded border border-borda-forte px-2 py-1 text-sm font-normal normal-case"
              />
            </label>
            <label className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
              Tipo
              <select
                name="tipo"
                defaultValue={p.tipo ?? ""}
                className="ml-1 rounded border border-borda-forte px-2 py-1 text-sm font-normal normal-case"
              >
                {TIPOS.map((t) => (
                  <option key={t} value={t}>
                    {t || "TODOS"}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
              Usuario
              <select
                name="usuario"
                defaultValue={p.usuario ?? ""}
                className="ml-1 rounded border border-borda-forte px-2 py-1 text-sm font-normal normal-case"
              >
                <option value="">TODOS</option>
                {porteiros.map((u) => (
                  <option key={u.login} value={u.login}>
                    {u.rotulo}
                  </option>
                ))}
              </select>
            </label>
            <Botao type="submit" tamanho="pequeno">
              FILTRAR
            </Botao>
          </form>
        }
      >
        <div className="max-h-[72vh] overflow-auto rounded border border-borda">
          <table className="w-full border-collapse text-sm">
            <thead className="sticky top-0 z-10 bg-superficie-3 text-[11px] uppercase tracking-wider text-texto-2">
              <tr>
                <th className="px-2 py-2 text-left font-bold">Quando</th>
                <th className="px-2 py-2 text-left font-bold">Usuario</th>
                <th className="px-2 py-2 text-left font-bold">Tipo</th>
                <th className="px-2 py-2 text-left font-bold">Acao</th>
                <th className="px-2 py-2 text-left font-bold">Registro</th>
                <th className="px-2 py-2 text-left font-bold">Detalhe</th>
              </tr>
            </thead>
            <tbody>
              {linhas.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-texto-suave">
                    Nenhum evento no periodo.
                  </td>
                </tr>
              ) : (
                linhas.map((l) => (
                  <tr key={l.id} className="border-t border-borda">
                    <td className="whitespace-nowrap px-2 py-1.5 tabular">
                      {formatarDataHoraSegundos(l.em)}
                    </td>
                    <td className="px-2 py-1.5">
                      <span className="font-semibold">{l.usuario_login || "—"}</span>
                      {l.usuario_nome ? (
                        <span className="ml-1 text-texto-suave">({l.usuario_nome})</span>
                      ) : null}
                    </td>
                    <td className="px-2 py-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${CORES_TIPO[l.tipo] ?? ""}`}
                      >
                        {l.tipo}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 font-medium">{l.acao}</td>
                    <td className="px-2 py-1.5">{l.registro || "—"}</td>
                    <td className="px-2 py-1.5 text-texto-2">{l.detalhe || "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {paginas > 1 ? (
          <nav className="mt-2 flex items-center justify-center gap-3 text-sm">
            {pagina > 1 ? (
              <a
                className="text-marca-link hover:underline"
                href={`?de=${de}&ate=${ate}&tipo=${p.tipo ?? ""}&usuario=${p.usuario ?? ""}&pagina=${pagina - 1}`}
              >
                ← anterior
              </a>
            ) : null}
            <span className="text-texto-suave">
              pagina {pagina} de {paginas}
            </span>
            {pagina < paginas ? (
              <a
                className="text-marca-link hover:underline"
                href={`?de=${de}&ate=${ate}&tipo=${p.tipo ?? ""}&usuario=${p.usuario ?? ""}&pagina=${pagina + 1}`}
              >
                proxima →
              </a>
            ) : null}
          </nav>
        ) : null}
      </Cartao>
    </main>
  );
}
