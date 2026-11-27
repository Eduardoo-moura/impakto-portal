"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  atualizarVisita,
  criarAgendamento,
  type ResultadoAgendamento,
} from "@/lib/agendamento/acoes";
import type { VisitaPainel } from "@/lib/agendamento/dados";
import { doFusoParaInstante, formatarHora, hojeNoFuso } from "@/lib/portaria/datas";
import { dataCurta, dataEMinutosNoFuso, diaDaSemanaIso, diasDoMes } from "@/lib/recebimento/regras";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo, Seletor } from "@/components/ui/Campo";
import { Cartao } from "@/components/ui/Cartao";
import { Modal } from "@/components/ui/Modal";
import { feriadoEm } from "@/lib/agendamento/feriados";
import { ModalExcluirVisita } from "./ModalExcluirVisita";

/** 6.11: reunioes de 1 hora, nestes horarios (D-13: fixos, como no prototipo). */
export const HORARIOS_VISITA = ["08:00", "09:00", "10:00", "11:00", "13:00", "14:00", "15:00", "16:00"];

const NOMES_MES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const SEMANA = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

const VAZIO = { visitante: "", empresa: "", data: "", hora: "", assunto: "" };

/** "yyyy-MM-dd" + "HH:MM" no fuso da portaria -> ISO. */
function instante(data: string, hora: string): string {
  const [a, m, d] = data.split("-").map(Number);
  const [h, min] = hora.split(":").map(Number);
  return doFusoParaInstante(a, m, d, h, min).toISOString();
}

/** Aviso de feriado para a data escolhida; nao bloqueia, so informa. */
function AvisoFeriado({ data }: { data: string }) {
  const f = feriadoEm(data);
  if (!f) return null;
  return (
    <Aviso tom="atencao">
      {dataCurta(data)} é {f.facultativo ? "ponto facultativo" : "feriado nacional"} ({f.nome}). Confirme se
      haverá expediente antes de marcar.
    </Aviso>
  );
}

export function situacaoVisita(v: VisitaPainel): { rotulo: string; classe: string; marca: string } {
  if (v.situacao === "CANCELADO") return { rotulo: "Cancelada", classe: "bg-superficie-4 text-texto-2", marca: "✕" };
  if (v.situacao === "NAO_COMPARECEU") {
    return { rotulo: "Não compareceu", classe: "bg-atencao-tenue text-atencao-texto", marca: "!" };
  }
  if (v.saida_em) return { rotulo: "Visita encerrada", classe: "bg-ok-tenue text-ok-texto", marca: "✓" };
  if (v.chegada_em) return { rotulo: "Dentro da empresa", classe: "bg-marca-tenue text-marca-contraste", marca: "●" };
  return { rotulo: "Aguardando chegada", classe: "bg-atencao-tenue text-atencao-texto", marca: "" };
}

/**
 * Agenda de visitantes (ADM-07): calendario do mes com as visitas e o
 * formulario de nova reuniao. Qualquer departamento marca; a entrada e a saida
 * sao no Controle de portaria.
 */
export function TelaVisitantes({
  visitas,
  ano,
  mes,
}: {
  visitas: VisitaPainel[];
  ano: number;
  mes: number;
}) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [form, setForm] = useState(VAZIO);
  const [aviso, setAviso] = useState<{ tom: "erro" | "sucesso"; texto: string } | null>(null);
  const [detalhe, setDetalhe] = useState<VisitaPainel | null>(null);
  const [edicao, setEdicao] = useState(VAZIO);
  const [erroDetalhe, setErroDetalhe] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState<VisitaPainel | null>(null);
  const hoje = hojeNoFuso();

  const porDia = useMemo(() => {
    const mapa = new Map<string, VisitaPainel[]>();
    for (const v of visitas) {
      if (v.situacao === "CANCELADO") continue;
      const dia = dataEMinutosNoFuso(new Date(v.previsto_em)).data;
      mapa.set(dia, [...(mapa.get(dia) ?? []), v]);
    }
    return mapa;
  }, [visitas]);

  const irPara = (a: number, m: number) =>
    router.push(`/agendamento/visitantes?mes=${a}-${String(m).padStart(2, "0")}`);

  const executar = (fn: () => Promise<ResultadoAgendamento>, sucesso: string, depois?: () => void) =>
    iniciar(async () => {
      const r = await fn();
      if (!r.ok) {
        setAviso({ tom: "erro", texto: r.erro ?? "Não foi possível concluir." });
        return;
      }
      setAviso({ tom: "sucesso", texto: sucesso });
      depois?.();
      router.refresh();
    });

  const agendar = () => {
    setAviso(null);
    if (!form.visitante.trim() || !form.empresa.trim()) {
      setAviso({ tom: "erro", texto: "Informe o nome do visitante e a empresa." });
      return;
    }
    if (!form.data || !form.hora) {
      setAviso({ tom: "erro", texto: "Informe a data e o horário." });
      return;
    }
    const inicio = instante(form.data, form.hora);
    executar(
      () =>
        criarAgendamento({
          visitanteNome: form.visitante,
          empresa: form.empresa,
          previstoEm: inicio,
          previstoAte: new Date(new Date(inicio).getTime() + 3_600_000).toISOString(),
          motivo: form.assunto,
        }),
      "Reunião agendada. A portaria já vê a visita.",
      () => setForm(VAZIO),
    );
  };

  const abrir = (v: VisitaPainel) => {
    const { data, minutos } = dataEMinutosNoFuso(new Date(v.previsto_em));
    setEdicao({
      visitante: v.visitante_nome,
      empresa: v.empresa ?? "",
      data,
      hora: `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`,
      assunto: v.motivo ?? "",
    });
    setErroDetalhe(null);
    setDetalhe(v);
  };

  const salvar = () => {
    if (!detalhe) return;
    if (!edicao.visitante.trim() || !edicao.data || !edicao.hora) {
      setErroDetalhe("Informe visitante, data e horário.");
      return;
    }
    iniciar(async () => {
      const r = await atualizarVisita(detalhe.id, {
        visitanteNome: edicao.visitante,
        empresa: edicao.empresa,
        previstoEm: instante(edicao.data, edicao.hora),
        motivo: edicao.assunto,
      });
      if (!r.ok) {
        setErroDetalhe(r.erro ?? "Não foi possível salvar.");
        return;
      }
      setDetalhe(null);
      setAviso({ tom: "sucesso", texto: "Reunião atualizada." });
      router.refresh();
    });
  };

  const opcoesHora = (atual: string) => [
    { valor: "", rotulo: "Selecione" },
    ...HORARIOS_VISITA.map((h) => ({ valor: h, rotulo: h })),
    ...(atual && !HORARIOS_VISITA.includes(atual) ? [{ valor: atual, rotulo: atual }] : []),
  ];

  const anterior = mes === 1 ? [ano - 1, 12] : [ano, mes - 1];
  const proximo = mes === 12 ? [ano + 1, 1] : [ano, mes + 1];

  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 p-4">
      <Aviso tom="info">
        Qualquer departamento marca aqui a visita de fornecedores e visitantes. Cada reunião ocupa{" "}
        <strong>1 hora</strong> e não é possível marcar duas no mesmo horário. A entrada e a saída do
        visitante são registradas no Controle de portaria.
      </Aviso>
      {aviso ? <Aviso tom={aviso.tom}>{aviso.texto}</Aviso> : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_360px]">
        <Cartao
          titulo="Calendário de visitantes"
          acoes={
            <div className="flex items-center gap-2">
              <Botao tamanho="pequeno" variante="secundario" onClick={() => irPara(anterior[0], anterior[1])} aria-label="Mês anterior">
                ‹
              </Botao>
              <strong className="min-w-[150px] text-center text-sm text-texto">
                {NOMES_MES[mes - 1]} de {ano}
              </strong>
              <Botao tamanho="pequeno" variante="secundario" onClick={() => irPara(proximo[0], proximo[1])} aria-label="Próximo mês">
                ›
              </Botao>
            </div>
          }
        >
          <p className="mb-2 text-xs text-texto-suave">
            Visitas marcadas por qualquer departamento, dia a dia. Feriados nacionais em{" "}
            <span className="font-semibold text-erro-texto">vermelho</span>; pontos facultativos em{" "}
            <span className="font-semibold text-atencao-texto">âmbar</span>.
          </p>
          <div className="grid grid-cols-7 gap-1">
            {SEMANA.map((d) => (
              <span key={d} className="py-1 text-center text-[11px] font-bold uppercase text-texto-suave">
                {d}
              </span>
            ))}
            {diasDoMes(ano, mes).map((dia, i) => {
              if (!dia) return <span key={`v${i}`} />;
              const fimDeSemana = diaDaSemanaIso(dia) >= 6;
              const feriado = feriadoEm(dia);
              const corFeriado = feriado?.facultativo ? "text-atencao-texto" : "text-erro-texto";
              const itens = porDia.get(dia) ?? [];
              return (
                <div
                  key={dia}
                  className={`min-h-24 rounded-md border p-1 ${
                    dia === hoje
                      ? "border-marca-500 bg-marca-tenue"
                      : fimDeSemana || (feriado && !feriado.facultativo)
                        ? "border-borda bg-superficie-3"
                        : "border-borda bg-superficie"
                  }`}
                >
                  <div className="flex items-baseline gap-1">
                    <span
                      className={`text-xs font-bold tabular ${
                        feriado ? corFeriado : fimDeSemana ? "text-texto-fraco" : "text-texto-2"
                      }`}
                    >
                      {Number(dia.slice(8))}
                    </span>
                    {feriado ? (
                      <span
                        className={`truncate text-[10px] font-semibold ${corFeriado}`}
                        title={`${feriado.nome} — ${feriado.facultativo ? "ponto facultativo" : "feriado nacional"}`}
                      >
                        {feriado.nome}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 flex flex-col gap-0.5">
                    {itens.map((v) => {
                      const s = situacaoVisita(v);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => abrir(v)}
                          title={`${v.visitante_nome}${v.empresa ? ` — ${v.empresa}` : ""} (${s.rotulo})`}
                          className={`truncate rounded px-1 py-0.5 text-left text-[11px] font-semibold ${s.classe}`}
                        >
                          {s.marca ? `${s.marca} ` : ""}
                          {formatarHora(v.previsto_em)} {v.visitante_nome}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </Cartao>

        <Cartao titulo="Nova reunião">
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              agendar();
            }}
          >
            <p className="text-xs text-texto-suave">Reserve um horário de 1 hora para receber o visitante.</p>
            <Campo
              rotulo="Nome do visitante *"
              value={form.visitante}
              onChange={(e) => setForm({ ...form, visitante: e.target.value.toUpperCase() })}
            />
            <Campo
              rotulo="Empresa *"
              value={form.empresa}
              onChange={(e) => setForm({ ...form, empresa: e.target.value.toUpperCase() })}
            />
            <div className="grid grid-cols-2 gap-3">
              <Campo
                rotulo="Data *"
                type="date"
                min={hoje}
                value={form.data}
                onChange={(e) => setForm({ ...form, data: e.target.value })}
              />
              <Seletor
                rotulo="Horário *"
                value={form.hora}
                onChange={(e) => setForm({ ...form, hora: e.target.value })}
                opcoes={opcoesHora("")}
              />
            </div>
            <AvisoFeriado data={form.data} />
            <Campo
              rotulo="Assunto (opcional)"
              value={form.assunto}
              onChange={(e) => setForm({ ...form, assunto: e.target.value.toUpperCase() })}
            />
            <Botao type="submit" disabled={pendente}>
              {pendente ? "Agendando..." : "+ Agendar reunião"}
            </Botao>
          </form>
        </Cartao>
      </div>

      <Modal
        aberto={detalhe !== null}
        titulo="Detalhes da reunião"
        onFechar={() => setDetalhe(null)}
        largura="max-w-xl"
        rodape={
          <>
            {detalhe && (detalhe.situacao === "AGENDADO" || detalhe.situacao === "CHEGOU") ? (
              <Botao
                variante="fantasma"
                className="mr-auto text-erro-texto"
                onClick={() => {
                  setExcluindo(detalhe);
                  setDetalhe(null);
                }}
              >
                🗑 Excluir reunião
              </Botao>
            ) : null}
            <Botao variante="secundario" onClick={() => setDetalhe(null)}>
              Fechar
            </Botao>
            <Botao onClick={salvar} disabled={pendente}>
              Salvar
            </Botao>
          </>
        }
      >
        {detalhe ? (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Campo
                rotulo="Visitante"
                value={edicao.visitante}
                onChange={(e) => setEdicao({ ...edicao, visitante: e.target.value.toUpperCase() })}
              />
              <Campo
                rotulo="Empresa"
                value={edicao.empresa}
                onChange={(e) => setEdicao({ ...edicao, empresa: e.target.value.toUpperCase() })}
              />
              <Campo
                rotulo="Data"
                type="date"
                value={edicao.data}
                onChange={(e) => setEdicao({ ...edicao, data: e.target.value })}
              />
              <Seletor
                rotulo="Horário"
                value={edicao.hora}
                onChange={(e) => setEdicao({ ...edicao, hora: e.target.value })}
                opcoes={opcoesHora(edicao.hora)}
              />
            </div>
            <AvisoFeriado data={edicao.data} />
            <Campo
              rotulo="Assunto"
              value={edicao.assunto}
              onChange={(e) => setEdicao({ ...edicao, assunto: e.target.value.toUpperCase() })}
            />
            <Campo
              rotulo="Responsável"
              disabled
              value={`${detalhe.anfitriao_nome ?? "—"}${detalhe.setor ? ` — ${detalhe.setor}` : ""}`}
            />
            <div className="rounded-md border border-borda bg-superficie-2 p-3 text-sm text-texto-2">
              <p className="font-semibold text-texto">{situacaoVisita(detalhe).rotulo}</p>
              <p>
                Entrada: {formatarHora(detalhe.chegada_em)} · Saída: {formatarHora(detalhe.saida_em)}
              </p>
              {detalhe.visitante_documento || detalhe.placa || detalhe.veiculo ? (
                <p>
                  {[detalhe.visitante_documento, detalhe.placa, detalhe.veiculo, detalhe.cor]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              ) : null}
              {detalhe.observacao ? <p>Obs.: {detalhe.observacao}</p> : null}
              <p className="mt-1 text-xs text-texto-suave">
                Os dados da chegada são preenchidos no Controle de portaria.
              </p>
            </div>
            {erroDetalhe ? <Aviso tom="erro">{erroDetalhe}</Aviso> : null}
          </div>
        ) : null}
      </Modal>

      <ModalExcluirVisita
        visita={excluindo}
        onFechar={() => setExcluindo(null)}
        onExcluida={(mensagem) => {
          setExcluindo(null);
          setAviso({ tom: "sucesso", texto: mensagem });
          router.refresh();
        }}
      />
    </main>
  );
}
