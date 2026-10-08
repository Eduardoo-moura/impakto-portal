"use client";

import { useEffect, useState, useTransition } from "react";
import {
  criarChave,
  listarChaves,
  revogarChave,
  type ChaveApi,
} from "@/lib/admin/chaves-api";
import { LIMITE_POR_MINUTO, type RecursoApi } from "@/lib/api/catalogo";
import { formatarDataHora } from "@/lib/portaria/datas";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo, Seletor } from "@/components/ui/Campo";
import { Confirmacao, Modal } from "@/components/ui/Modal";

const VALIDADES = [
  { valor: "90", rotulo: "90 dias" },
  { valor: "365", rotulo: "1 ano" },
  { valor: "30", rotulo: "30 dias" },
  { valor: "0", rotulo: "Sem validade" },
];

/**
 * Botao "API REST" da tela principal de cada modulo.
 *
 * So o administrador da plataforma o enxerga - e a rota que ele abre tambem
 * revalida no servidor, como todo o resto do sistema: esconder botao nao e
 * autorizacao.
 */
export function BotaoApiRest(props: PropsApiRest) {
  const [aberto, setAberto] = useState(false);

  return (
    <>
      <Botao variante="secundario" tamanho="pequeno" onClick={() => setAberto(true)}>
        API REST
      </Botao>
      <ModalApiRest {...props} aberto={aberto} onFechar={() => setAberto(false)} />
    </>
  );
}

export type PropsApiRest = {
  moduloSlug: string;
  moduloNome: string;
  recursos: RecursoApi[];
  baseUrl: string;
};

/**
 * A janela da API REST, separada do botao para quem a abre de outro lugar (o
 * menu do chip do usuario, na portaria). Recarrega as chaves a cada abertura.
 */
export function ModalApiRest({
  moduloSlug,
  moduloNome,
  recursos,
  baseUrl,
  aberto,
  onFechar,
}: PropsApiRest & { aberto: boolean; onFechar: () => void }) {
  const [pendente, iniciar] = useTransition();
  const [chaves, setChaves] = useState<ChaveApi[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [tokenNovo, setTokenNovo] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [validade, setValidade] = useState("90");
  const [revogando, setRevogando] = useState<ChaveApi | null>(null);

  const expoeApi = recursos.length > 0;

  useEffect(() => {
    if (!aberto) return;
    setErro(null);
    setTokenNovo(null);
    iniciar(async () => setChaves(await listarChaves(moduloSlug)));
  }, [aberto, moduloSlug]);

  const copiar = async (texto: string, marca: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(marca);
      setTimeout(() => setCopiado(null), 2000);
    } catch {
      setErro("O navegador nao liberou a area de transferencia. Copie manualmente.");
    }
  };

  const criar = () =>
    iniciar(async () => {
      setErro(null);
      const r = await criarChave({ moduloSlug, nome, validadeDias: Number(validade) });
      if (!r.ok) {
        setErro(r.erro ?? "Nao foi possivel criar a chave.");
        return;
      }
      setTokenNovo(r.token ?? null);
      setNome("");
      setChaves(await listarChaves(moduloSlug));
    });

  const revogar = (chave: ChaveApi) =>
    iniciar(async () => {
      setErro(null);
      const r = await revogarChave(chave.id);
      if (!r.ok) setErro(r.erro ?? "Nao foi possivel revogar.");
      setRevogando(null);
      setChaves(await listarChaves(moduloSlug));
    });

  const exemploCurl = (recurso: string) =>
    `curl -H "X-API-Key: ${tokenNovo ?? "SUA_CHAVE"}" \\\n  "${baseUrl}/api/v1/${moduloSlug}/${recurso}"`;

  return (
    <>
      <Modal
        aberto={aberto}
        titulo={`API REST — ${moduloNome}`}
        largura="max-w-3xl"
        onFechar={onFechar}
        rodape={
          <Botao variante="secundario" onClick={onFechar}>
            FECHAR
          </Botao>
        }
      >
        <div className="flex flex-col gap-5">
          {erro ? <Aviso tom="erro">{erro}</Aviso> : null}

          {/* -------------------------------------------------- token recem-criado */}
          {tokenNovo ? (
            <div className="rounded-md border border-atencao-borda bg-atencao-tenue p-3">
              <p className="text-sm font-bold text-atencao-texto">
                Copie agora. Esta chave nao aparece de novo.
              </p>
              <p className="mt-1 text-xs text-atencao-texto">
                O sistema guarda só o resumo criptográfico do token. Se perder, revogue e gere
                outra.
              </p>
              <div className="mt-2 flex items-center gap-2">
                <code className="min-w-0 flex-1 overflow-x-auto rounded border border-borda bg-superficie px-2 py-1.5 text-xs">
                  {tokenNovo}
                </code>
                <Botao tamanho="pequeno" onClick={() => void copiar(tokenNovo, "token")}>
                  {copiado === "token" ? "COPIADO" : "COPIAR"}
                </Botao>
              </div>
            </div>
          ) : null}

          {/* ------------------------------------------------------------ criar */}
          {expoeApi ? (
            <section className="rounded-md border border-borda p-3">
              <h3 className="mb-3 text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                Nova chave
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
                <Campo
                  rotulo="Nome"
                  value={nome}
                  onChange={(e) => setNome(e.target.value.toUpperCase())}
                  dica="Quem vai usar: ERP-FISCAL, POWERBI, PLANILHA-COMPRAS."
                />
                <Seletor
                  rotulo="Validade"
                  value={validade}
                  onChange={(e) => setValidade(e.target.value)}
                  opcoes={VALIDADES}
                />
                <Botao onClick={criar} disabled={pendente || !nome.trim()}>
                  GERAR
                </Botao>
              </div>
              <p className="mt-2 text-xs text-texto-suave">
                Toda chave nasce <strong>somente de leitura</strong> e presa a este módulo.
                Limite de {LIMITE_POR_MINUTO} requisições por minuto.
              </p>
            </section>
          ) : (
            <Aviso tom="atencao">
              O módulo <strong>{moduloNome}</strong> ainda não expõe dados por API, então uma
              chave aqui não teria o que ler. Ela poderá ser gerada quando o módulo for
              implementado.
            </Aviso>
          )}

          {/* ----------------------------------------------------------- chaves */}
          {chaves.length > 0 ? (
            <section>
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                Chaves deste módulo ({chaves.length})
              </h3>
              <div className="overflow-auto rounded border border-borda">
                <table className="w-full border-collapse text-sm">
                  <thead className="bg-superficie-3 text-[11px] uppercase tracking-wider text-texto-2">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-bold">Nome</th>
                      <th className="px-2 py-1.5 text-left font-bold">Chave</th>
                      <th className="px-2 py-1.5 text-left font-bold">Situação</th>
                      <th className="px-2 py-1.5 text-left font-bold">Último uso</th>
                      <th className="px-2 py-1.5 text-right font-bold">Req.</th>
                      <th className="px-2 py-1.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {chaves.map((c) => {
                      const expirada =
                        !!c.expiraEm && new Date(c.expiraEm).getTime() < Date.now();
                      const viva = c.ativo && !c.revogadaEm && !expirada;
                      return (
                        <tr key={c.id} className="border-t border-borda">
                          <td className="px-2 py-1.5 font-semibold">{c.nome}</td>
                          <td className="px-2 py-1.5">
                            <code className="text-xs text-texto-suave">{c.prefixo}…</code>
                          </td>
                          <td className="px-2 py-1.5">
                            {viva ? (
                              <span className="rounded bg-ok-tenue px-2 py-0.5 text-xs font-bold text-ok-texto">
                                ATIVA
                              </span>
                            ) : (
                              <span className="rounded bg-superficie-4 px-2 py-0.5 text-xs font-bold text-texto-2">
                                {c.revogadaEm ? "REVOGADA" : "EXPIRADA"}
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 tabular">
                            {formatarDataHora(c.ultimoUsoEm, "nunca")}
                          </td>
                          <td className="px-2 py-1.5 text-right tabular">
                            {c.totalRequisicoes}
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            {viva ? (
                              <Botao
                                tamanho="pequeno"
                                variante="perigo"
                                disabled={pendente}
                                onClick={() => setRevogando(c)}
                              >
                                REVOGAR
                              </Botao>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {/* -------------------------------------------------------- endpoints */}
          {expoeApi ? (
            <section>
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                Endpoints
              </h3>
              <ul className="flex flex-col gap-3">
                {recursos.map((r) => (
                  <li key={r.recurso} className="rounded-md border border-borda p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <code className="text-sm font-semibold">
                        <span className="mr-2 rounded bg-marca-tenue px-1.5 py-0.5 text-[11px] text-marca-contraste">
                          GET
                        </span>
                        /api/v1/{moduloSlug}/{r.recurso}
                      </code>
                      <Botao
                        variante="secundario"
                        tamanho="pequeno"
                        onClick={() => void copiar(exemploCurl(r.recurso), r.recurso)}
                      >
                        {copiado === r.recurso ? "COPIADO" : "COPIAR CURL"}
                      </Botao>
                    </div>
                    <p className="mt-1 text-sm text-texto-2">{r.descricao}</p>
                    {r.parametros.length > 0 ? (
                      <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
                        {r.parametros.map((p) => (
                          <div key={p.nome} className="flex gap-2">
                            <dt className="shrink-0 font-mono font-semibold text-marca-link">
                              {p.nome}
                            </dt>
                            <dd className="text-texto-suave">
                              {p.descricao}
                              {p.exemplo ? <em className="ml-1">(ex.: {p.exemplo})</em> : null}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                  </li>
                ))}
              </ul>

              <p className="mt-3 text-xs text-texto-suave">
                Autenticação pelo cabeçalho <code>X-API-Key</code> ou{" "}
                <code>Authorization: Bearer</code>. Resposta em JSON, paginada, com o total no
                campo <code>total</code>.
              </p>
            </section>
          ) : null}
        </div>
      </Modal>

      <Confirmacao
        aberto={revogando !== null}
        titulo="Revogar chave"
        perigo
        mensagem={`Revogar a chave ${revogando?.nome ?? ""}? O sistema que a usa para de funcionar na hora, e a revogação é definitiva — não dá para reativar, só gerar outra.`}
        rotuloConfirmar="REVOGAR"
        onCancelar={() => setRevogando(null)}
        onConfirmar={() => revogando && revogar(revogando)}
      />
    </>
  );
}
