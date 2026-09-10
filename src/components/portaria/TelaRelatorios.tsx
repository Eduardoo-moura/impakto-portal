"use client";

import { useState } from "react";
import {
  CAMPOS_RELATORIO_ACESSO,
  CAMPOS_RELATORIO_MERCADORIA,
} from "@/lib/portaria/constantes";
import { hojeNoFuso, primeiroDiaDoMes } from "@/lib/portaria/datas";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Cartao } from "@/components/ui/Cartao";

type Aba = "acessos" | "mercadorias";

const TODOS_ACESSO = CAMPOS_RELATORIO_ACESSO.map((c) => c.chave as string);
const TODOS_MERCADORIA = CAMPOS_RELATORIO_MERCADORIA.map((c) => c.chave as string);

/**
 * Relatorios. Modelo: Frm_relatorio_personalizado.
 *  - checklist de campos, todos marcados por padrao, com marcar/desmarcar tudo;
 *  - periodo padrao = primeiro dia do mes corrente ate hoje, final >= inicial;
 *  - filtro "somente sem saida" e filtro por porteiro, com (REMOVIDO) e
 *    (SEM USUARIO REGISTRADO);
 *  - o PDF vira paisagem sozinho acima de 6 colunas.
 * A lista de campos e revalidada no servidor contra a whitelist.
 */
export function TelaRelatorios({ porteiros }: { porteiros: { login: string; rotulo: string }[] }) {
  const [aba, setAba] = useState<Aba>("acessos");
  const [de, setDe] = useState(primeiroDiaDoMes());
  const [ate, setAte] = useState(hojeNoFuso());
  const [campos, setCampos] = useState<string[]>(TODOS_ACESSO);
  const [camposMerc, setCamposMerc] = useState<string[]>(TODOS_MERCADORIA);
  const [somenteSemSaida, setSomenteSemSaida] = useState(false);
  const [somentePendentes, setSomentePendentes] = useState(false);
  const [usuario, setUsuario] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);

  const definicoes = aba === "acessos" ? CAMPOS_RELATORIO_ACESSO : CAMPOS_RELATORIO_MERCADORIA;
  const selecionados = aba === "acessos" ? campos : camposMerc;
  const setSelecionados = aba === "acessos" ? setCampos : setCamposMerc;

  const alternar = (chave: string) =>
    setSelecionados((atual) =>
      atual.includes(chave) ? atual.filter((c) => c !== chave) : [...atual, chave],
    );

  const gerar = async (formato: "pdf" | "csv") => {
    setErro(null);
    if (ate < de) {
      setErro("A data final nao pode ser anterior a inicial.");
      return;
    }
    if (selecionados.length === 0) {
      setErro("Escolha ao menos uma coluna.");
      return;
    }

    setGerando(true);
    try {
      const resposta = await fetch(`/api/relatorios/${aba}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          aba === "acessos"
            ? {
                campos: selecionados,
                de,
                ate,
                somenteSemSaida,
                usuario: usuario === "__SEM__" ? undefined : usuario || undefined,
                semUsuario: usuario === "__SEM__",
                formato,
              }
            : { campos: selecionados, de, ate, somentePendentes, formato },
        ),
      });

      if (!resposta.ok) {
        const j = (await resposta.json().catch(() => null)) as { erro?: string } | null;
        setErro(j?.erro ?? "Nao foi possivel gerar o relatorio.");
        return;
      }

      const blob = await resposta.blob();
      const url = URL.createObjectURL(blob);
      if (formato === "pdf") {
        window.open(url, "_blank", "noopener");
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = `${aba}-${de}-a-${ate}.csv`;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } finally {
      setGerando(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-4xl p-4">
      <Cartao
        titulo="Relatorios"
        acoes={
          <div className="flex gap-1 rounded-md border border-borda-forte p-0.5">
            {(["acessos", "mercadorias"] as Aba[]).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setAba(a)}
                className={`rounded px-3 py-1 text-xs font-bold uppercase tracking-wider ${
                  aba === a ? "bg-marca-600 text-white" : "text-texto-2 hover:bg-superficie-3"
                }`}
              >
                {a}
              </button>
            ))}
          </div>
        }
      >
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                Data inicial
              </span>
              <input
                type="date"
                value={de}
                onChange={(e) => setDe(e.target.value)}
                className="rounded-md border border-borda-forte px-3 py-2"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                Data final
              </span>
              <input
                type="date"
                value={ate}
                onChange={(e) => setAte(e.target.value)}
                className="rounded-md border border-borda-forte px-3 py-2"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {aba === "acessos" ? (
              <>
                <label className="flex items-center gap-2 text-sm font-medium text-texto-2">
                  <input
                    type="checkbox"
                    checked={somenteSemSaida}
                    onChange={(e) => setSomenteSemSaida(e.target.checked)}
                    className="h-4 w-4"
                  />
                  Somente sem saida
                </label>
                <label className="flex items-center gap-2 text-sm font-medium text-texto-2">
                  Porteiro
                  <select
                    value={usuario}
                    onChange={(e) => setUsuario(e.target.value)}
                    className="rounded border border-borda-forte px-2 py-1.5"
                  >
                    <option value="">TODOS</option>
                    {porteiros.map((p) => (
                      <option key={p.login} value={p.login}>
                        {p.rotulo}
                      </option>
                    ))}
                    <option value="__SEM__">(SEM USUARIO REGISTRADO)</option>
                  </select>
                </label>
              </>
            ) : (
              <label className="flex items-center gap-2 text-sm font-medium text-texto-2">
                <input
                  type="checkbox"
                  checked={somentePendentes}
                  onChange={(e) => setSomentePendentes(e.target.checked)}
                  className="h-4 w-4"
                />
                Somente pendentes
              </label>
            )}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                Colunas ({selecionados.length} de {definicoes.length})
              </span>
              <span className="flex gap-2">
                <Botao
                  variante="secundario"
                  tamanho="pequeno"
                  onClick={() => setSelecionados(definicoes.map((c) => c.chave as string))}
                >
                  MARCAR TUDO
                </Botao>
                <Botao variante="secundario" tamanho="pequeno" onClick={() => setSelecionados([])}>
                  DESMARCAR TUDO
                </Botao>
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 rounded-md border border-borda p-3 sm:grid-cols-3">
              {definicoes.map((c) => (
                <label
                  key={c.chave}
                  className="flex items-center gap-2 text-sm font-medium text-texto-2"
                >
                  <input
                    type="checkbox"
                    checked={selecionados.includes(c.chave)}
                    onChange={() => alternar(c.chave)}
                    className="h-4 w-4"
                  />
                  {c.rotulo}
                </label>
              ))}
            </div>
            {selecionados.length > 6 ? (
              <p className="mt-1 text-xs text-texto-suave">
                Acima de 6 colunas o PDF sai em paisagem.
              </p>
            ) : null}
          </div>

          {erro ? <Aviso tom="erro">{erro}</Aviso> : null}

          <div className="flex flex-wrap gap-3">
            <Botao tamanho="grande" onClick={() => void gerar("pdf")} disabled={gerando}>
              {gerando ? "GERANDO..." : "GERAR PDF"}
            </Botao>
            <Botao
              tamanho="grande"
              variante="secundario"
              onClick={() => void gerar("csv")}
              disabled={gerando}
            >
              EXPORTAR CSV
            </Botao>
          </div>
        </div>
      </Cartao>
    </main>
  );
}
