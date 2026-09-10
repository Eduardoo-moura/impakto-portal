"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  cancelarAgendamento,
  criarAgendamento,
  type ResultadoAgendamento,
} from "@/lib/agendamento/acoes";
import type { MeuAgendamento } from "@/lib/agendamento/dados";
import {
  aplicarMascaraCelular,
  aplicarMascaraDocumento,
  conferirDocumento,
  maiusculas,
  MAX_CELULAR_FORMATADO,
  MAX_DOCUMENTO,
} from "@/lib/portaria/mascaras";
import { doFusoParaInstante, formatarDataHora, hojeNoFuso } from "@/lib/portaria/datas";
import { FUSO_PORTARIA } from "@/lib/portaria/constantes";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";
import { Cartao } from "@/components/ui/Cartao";
import { Confirmacao } from "@/components/ui/Modal";

const VAZIO = {
  visitanteNome: "",
  visitanteDocumento: "",
  visitanteTelefone: "",
  empresa: "",
  previstoEm: "",
  previstoAte: "",
  motivo: "",
  observacao: "",
};

const ROTULO_SITUACAO: Record<string, { texto: string; classe: string }> = {
  AGENDADO: { texto: "AGENDADO", classe: "bg-marca-tenue text-marca-contraste" },
  CHEGOU: { texto: "CHEGOU", classe: "bg-ok-tenue text-ok-texto" },
  CANCELADO: { texto: "CANCELADO", classe: "bg-superficie-4 text-texto-2" },
  NAO_COMPARECEU: { texto: "NAO COMPARECEU", classe: "bg-atencao-tenue text-atencao-texto" },
};

/**
 * `datetime-local` devolve o horario de parede do NAVEGADOR. O que vale e o
 * horario da portaria: quem agenda de casa, de outro fuso, ainda esta marcando
 * uma visita que acontece no portao.
 */
function paraInstanteDaPortaria(valor: string): string {
  const [data, hora] = valor.split("T");
  if (!data || !hora) return "";
  const [a, m, d] = data.split("-").map(Number);
  const [h, min] = hora.split(":").map(Number);
  return doFusoParaInstante(a, m, d, h, min, 0, FUSO_PORTARIA).toISOString();
}

export function TelaAgendamento({
  iniciais,
  podeVerTudo,
}: {
  iniciais: MeuAgendamento[];
  podeVerTudo: boolean;
}) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [form, setForm] = useState(VAZIO);
  const [aviso, setAviso] = useState<{ tom: "erro" | "sucesso"; texto: string } | null>(null);
  const [cancelando, setCancelando] = useState<MeuAgendamento | null>(null);

  const proximos = useMemo(
    () => iniciais.filter((a) => a.situacao === "AGENDADO"),
    [iniciais],
  );

  const alterar = <K extends keyof typeof VAZIO>(campo: K, valor: string) =>
    setForm((f) => ({ ...f, [campo]: valor }));

  const executar = (fn: () => Promise<ResultadoAgendamento>, sucesso: string) =>
    iniciar(async () => {
      const r = await fn();
      if (!r.ok) {
        setAviso({ tom: "erro", texto: r.erro ?? "Nao foi possivel concluir." });
        return;
      }
      setAviso({ tom: "sucesso", texto: sucesso });
      router.refresh();
    });

  const agendar = () => {
    if (!form.visitanteNome.trim()) {
      setAviso({ tom: "erro", texto: "Informe o nome de quem vai visitar." });
      return;
    }
    if (!form.previstoEm) {
      setAviso({ tom: "erro", texto: "Informe a data e a hora previstas." });
      return;
    }
    executar(async () => {
      const r = await criarAgendamento({
        ...form,
        previstoEm: paraInstanteDaPortaria(form.previstoEm),
        previstoAte: form.previstoAte ? paraInstanteDaPortaria(form.previstoAte) : undefined,
      });
      if (r.ok) setForm(VAZIO);
      return r;
    }, "VISITA AGENDADA! A portaria ja consegue ver.");
  };

  return (
    <main className="mx-auto grid w-full max-w-[1500px] grid-cols-1 gap-4 p-4 lg:grid-cols-[minmax(360px,460px)_1fr]">
      <Cartao titulo="Agendar visita">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            agendar();
          }}
        >
          <Campo
            rotulo="Quem vai visitar *"
            value={form.visitanteNome}
            autoFocus
            onChange={(e) => alterar("visitanteNome", maiusculas(e.target.value))}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo
              rotulo="CPF"
              value={form.visitanteDocumento}
              inputMode="numeric"
              maxLength={MAX_DOCUMENTO}
              suspeito={conferirDocumento(form.visitanteDocumento) === "conferir"}
              onChange={(e) =>
                alterar("visitanteDocumento", aplicarMascaraDocumento(e.target.value))
              }
              dica={
                conferirDocumento(form.visitanteDocumento) === "conferir"
                  ? "CONFIRA O CPF — pode agendar assim mesmo."
                  : "Agiliza a entrada no portao."
              }
            />
            <Campo
              rotulo="Telefone"
              value={form.visitanteTelefone}
              inputMode="tel"
              maxLength={MAX_CELULAR_FORMATADO}
              onChange={(e) =>
                alterar("visitanteTelefone", aplicarMascaraCelular(e.target.value))
              }
            />
            <Campo
              rotulo="Empresa"
              value={form.empresa}
              onChange={(e) => alterar("empresa", maiusculas(e.target.value))}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                Previsto para *
              </span>
              <input
                type="datetime-local"
                value={form.previstoEm}
                min={`${hojeNoFuso()}T00:00`}
                onChange={(e) => alterar("previstoEm", e.target.value)}
                className="rounded-md border border-borda-forte bg-superficie px-3 py-2 text-base"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                Ate (opcional)
              </span>
              <input
                type="datetime-local"
                value={form.previstoAte}
                min={form.previstoEm || undefined}
                onChange={(e) => alterar("previstoAte", e.target.value)}
                className="rounded-md border border-borda-forte bg-superficie px-3 py-2 text-base"
              />
            </label>
          </div>
          <p className="-mt-1 text-xs text-texto-suave">
            Horario da portaria ({FUSO_PORTARIA.replace("_", " ")}).
          </p>

          <Campo
            rotulo="Motivo"
            value={form.motivo}
            onChange={(e) => alterar("motivo", maiusculas(e.target.value))}
            dica="Ex.: ENTREGA DE AMOSTRA, ENTREVISTA, MANUTENCAO."
          />
          <Campo
            rotulo="Observacao para a portaria"
            value={form.observacao}
            caixaAlta={false}
            onChange={(e) => alterar("observacao", e.target.value)}
          />

          {aviso ? <Aviso tom={aviso.tom}>{aviso.texto}</Aviso> : null}

          <Botao type="submit" tamanho="grande" disabled={pendente}>
            {pendente ? "AGENDANDO..." : "AGENDAR VISITA"}
          </Botao>
        </form>
      </Cartao>

      <Cartao
        titulo={`${podeVerTudo ? "Agendamentos" : "Meus agendamentos"} — ${proximos.length} em aberto`}
        densidade="compacto"
      >
        <div className="max-h-[70vh] overflow-auto rounded border border-borda">
          <table className="w-full border-collapse text-[15px]">
            <thead className="sticky top-0 z-10 bg-superficie-3 text-[11px] uppercase tracking-wider text-texto-2">
              <tr>
                <th className="px-2 py-2 text-left font-bold">Previsto</th>
                <th className="px-2 py-2 text-left font-bold">Visitante</th>
                <th className="px-2 py-2 text-left font-bold">Empresa</th>
                <th className="px-2 py-2 text-left font-bold">Situacao</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {iniciais.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-sm text-texto-suave">
                    Nenhuma visita agendada.
                  </td>
                </tr>
              ) : (
                iniciais.map((a) => {
                  const s = ROTULO_SITUACAO[a.situacao] ?? ROTULO_SITUACAO.AGENDADO;
                  return (
                    <tr key={a.id} className="border-t border-borda align-top">
                      <td className="whitespace-nowrap px-2 py-1.5 tabular">
                        {formatarDataHora(a.previsto_em)}
                      </td>
                      <td className="px-2 py-1.5">
                        <span className="block font-semibold">{a.visitante_nome}</span>
                        {a.motivo ? (
                          <span className="block text-xs text-texto-suave">{a.motivo}</span>
                        ) : null}
                      </td>
                      <td className="px-2 py-1.5">{a.empresa || "—"}</td>
                      <td className="px-2 py-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${s.classe}`}
                        >
                          {s.texto}
                        </span>
                        {a.situacao === "CHEGOU" && a.chegada_em ? (
                          <span className="ml-1 text-xs text-texto-suave">
                            {formatarDataHora(a.chegada_em)}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        {a.situacao === "AGENDADO" ? (
                          <Botao
                            tamanho="pequeno"
                            variante="secundario"
                            disabled={pendente}
                            onClick={() => setCancelando(a)}
                          >
                            CANCELAR
                          </Botao>
                        ) : null}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Cartao>

      <Confirmacao
        aberto={cancelando !== null}
        titulo="Cancelar visita"
        perigo
        mensagem={`Cancelar a visita de ${cancelando?.visitante_nome ?? ""}? A portaria deixa de ve-la na agenda do dia.`}
        rotuloConfirmar="CANCELAR VISITA"
        rotuloCancelar="VOLTAR"
        onCancelar={() => setCancelando(null)}
        onConfirmar={() => {
          const alvo = cancelando;
          setCancelando(null);
          if (alvo) executar(() => cancelarAgendamento(alvo.id), "Visita cancelada.");
        }}
      />
    </main>
  );
}
