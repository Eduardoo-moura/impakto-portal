"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { excluirSugestao, tratarSugestao, type ResultadoSugestao } from "@/lib/sugestoes/acoes";
import {
  CLASSE_SITUACAO,
  rotuloSituacao,
  SITUACOES_SUGESTAO,
  TEXTO_MAXIMO_SUGESTAO,
} from "@/lib/sugestoes/constantes";
import { formatarDataHora } from "@/lib/portaria/datas";
import type { SituacaoSugestao, SugestaoRow } from "@/lib/tipos/database";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Cartao } from "@/components/ui/Cartao";
import { Seletor } from "@/components/ui/Campo";
import { Confirmacao } from "@/components/ui/Modal";

type FiltroSituacao = "ABERTAS" | "TODAS" | SituacaoSugestao;

const FILTROS: ReadonlyArray<{ valor: FiltroSituacao; rotulo: string }> = [
  { valor: "ABERTAS", rotulo: "Em aberto (nova ou em analise)" },
  ...SITUACOES_SUGESTAO,
  { valor: "TODAS", rotulo: "Todas" },
];

const selo = "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider";

/**
 * Sugestoes solicitadas, para o administrador da plataforma.
 *
 * Abre em "em aberto": o que ja foi feito ou recusado nao precisa disputar
 * atencao com o que ainda espera resposta. A resposta aparece para quem
 * sugeriu, na aba MINHAS do botao de sugestao.
 */
export function TelaSugestoes({
  sugestoes,
  nomesModulo,
}: {
  sugestoes: SugestaoRow[];
  nomesModulo: Record<string, string>;
}) {
  const [filtroSituacao, setFiltroSituacao] = useState<FiltroSituacao>("ABERTAS");
  const [filtroModulo, setFiltroModulo] = useState("");

  const nomeModulo = (m: string) => nomesModulo[m] ?? m;

  const modulos = useMemo(
    () => [...new Set(sugestoes.map((s) => s.modulo))].sort(),
    [sugestoes],
  );

  const contagem = useMemo(() => {
    const c: Record<SituacaoSugestao, number> = { NOVA: 0, EM_ANALISE: 0, FEITA: 0, RECUSADA: 0 };
    for (const s of sugestoes) c[s.situacao] += 1;
    return c;
  }, [sugestoes]);

  const filtradas = useMemo(
    () =>
      sugestoes.filter((s) => {
        if (filtroModulo && s.modulo !== filtroModulo) return false;
        if (filtroSituacao === "TODAS") return true;
        if (filtroSituacao === "ABERTAS") return s.situacao === "NOVA" || s.situacao === "EM_ANALISE";
        return s.situacao === filtroSituacao;
      }),
    [sugestoes, filtroModulo, filtroSituacao],
  );

  return (
    <main className="mx-auto w-full max-w-5xl p-4">
      <Cartao titulo={`Sugestoes solicitadas (${filtradas.length} de ${sugestoes.length})`}>
        <div className="mb-3 flex flex-wrap gap-2">
          {SITUACOES_SUGESTAO.map((s) => (
            <span key={s.valor} className={`${selo} ${CLASSE_SITUACAO[s.valor]}`}>
              {s.rotulo}: {contagem[s.valor]}
            </span>
          ))}
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Seletor
            id="filtro-situacao"
            rotulo="Situacao"
            value={filtroSituacao}
            onChange={(e) => setFiltroSituacao(e.target.value as FiltroSituacao)}
            opcoes={FILTROS}
          />
          <Seletor
            id="filtro-setor"
            rotulo="Setor"
            value={filtroModulo}
            onChange={(e) => setFiltroModulo(e.target.value)}
            opcoes={[
              { valor: "", rotulo: "Todos" },
              ...modulos.map((m) => ({ valor: m, rotulo: nomeModulo(m) })),
            ]}
          />
        </div>

        {filtradas.length === 0 ? (
          <p className="py-8 text-center text-sm text-texto-suave">
            {sugestoes.length === 0
              ? "Ninguem mandou sugestao ainda."
              : "Nenhuma sugestao com esses filtros."}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {filtradas.map((s) => (
              <ItemSugestao key={s.id} sugestao={s} nomeModulo={nomeModulo(s.modulo)} />
            ))}
          </ul>
        )}
      </Cartao>
    </main>
  );
}

function ItemSugestao({ sugestao: s, nomeModulo }: { sugestao: SugestaoRow; nomeModulo: string }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [situacao, setSituacao] = useState<SituacaoSugestao>(s.situacao);
  const [resposta, setResposta] = useState(s.resposta ?? "");
  const [resultado, setResultado] = useState<ResultadoSugestao | null>(null);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);

  // o banco apara a resposta: comparar aparado evita um SALVAR aceso a toa
  const mudou = situacao !== s.situacao || resposta.trim() !== (s.resposta ?? "");

  const salvar = () =>
    iniciar(async () => {
      const r = await tratarSugestao(s.id, { situacao, resposta });
      setResultado(r);
      if (r.ok) router.refresh();
    });

  const excluir = () =>
    iniciar(async () => {
      setConfirmarExclusao(false);
      const r = await excluirSugestao(s.id);
      // excluida, some da lista no refresh; so a falha precisa de aviso
      if (r.ok) router.refresh();
      else setResultado(r);
    });

  return (
    <li className="rounded-lg border border-borda bg-superficie p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-texto-suave">
          <span className="font-bold uppercase tracking-wider text-texto-2">
            {s.autor_nome || s.autor_login || "—"}
          </span>
          {s.autor_login ? ` · ${s.autor_login}` : null} · {formatarDataHora(s.criado_em)}
        </span>
        <span className="flex items-center gap-2">
          <span className={`${selo} bg-superficie-3 text-texto-2`} title={s.pagina ?? undefined}>
            {nomeModulo}
          </span>
          <span className={`${selo} ${CLASSE_SITUACAO[s.situacao]}`}>{rotuloSituacao(s.situacao)}</span>
        </span>
      </div>

      <p className="whitespace-pre-wrap text-sm text-texto">{s.texto}</p>
      {s.pagina ? <p className="mt-1 text-xs text-texto-suave">Enviada de {s.pagina}</p> : null}

      <div className="mt-3 grid grid-cols-1 gap-2 border-t border-borda pt-3 sm:grid-cols-[12rem_1fr_auto] sm:items-end">
        <Seletor
          id={`situacao-${s.id}`}
          rotulo="Situacao"
          value={situacao}
          onChange={(e) => setSituacao(e.target.value as SituacaoSugestao)}
          opcoes={SITUACOES_SUGESTAO}
        />
        <label className="flex flex-col gap-1" htmlFor={`resposta-${s.id}`}>
          <span className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
            Resposta para quem sugeriu
          </span>
          <textarea
            id={`resposta-${s.id}`}
            rows={2}
            value={resposta}
            maxLength={TEXTO_MAXIMO_SUGESTAO}
            onChange={(e) => setResposta(e.target.value)}
            className="w-full resize-y rounded-md border border-borda-forte bg-superficie px-3 py-2 text-sm text-texto placeholder:text-texto-fraco focus:border-marca-500"
          />
        </label>
        <div className="flex gap-2">
          <Botao
            type="button"
            variante="perigo"
            disabled={pendente}
            onClick={() => setConfirmarExclusao(true)}
          >
            EXCLUIR
          </Botao>
          <Botao type="button" disabled={!mudou || pendente} onClick={salvar}>
            {pendente ? "SALVANDO..." : "SALVAR"}
          </Botao>
        </div>
      </div>

      {s.respondida_em ? (
        <p className="mt-2 text-xs text-texto-suave">
          Ultima alteracao por {s.respondida_por_login || "—"} em{" "}
          {formatarDataHora(s.respondida_em)}.
        </p>
      ) : null}

      {resultado ? (
        <Aviso tom={resultado.ok ? "sucesso" : "erro"} className="mt-2">
          {resultado.ok
            ? "Salvo. Quem sugeriu ja ve a situacao e a resposta no botao de sugestao."
            : resultado.erro}
        </Aviso>
      ) : null}

      <Confirmacao
        aberto={confirmarExclusao}
        titulo="Excluir sugestao"
        perigo
        mensagem="A sugestao some desta lista e da aba MINHAS de quem escreveu. Nao da para desfazer."
        rotuloConfirmar="EXCLUIR"
        rotuloCancelar="CANCELAR"
        onCancelar={() => setConfirmarExclusao(false)}
        onConfirmar={excluir}
      />
    </li>
  );
}
