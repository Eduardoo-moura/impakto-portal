"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  registrarEntradaVisita,
  registrarSaidaVisita,
  type ResultadoAgendamento,
} from "@/lib/agendamento/acoes";
import type { VisitaPainel } from "@/lib/agendamento/dados";
import { aplicarMascaraPlaca, TAMANHO_PLACA } from "@/lib/portaria/mascaras";
import { formatarData, formatarHora, hojeNoFuso } from "@/lib/portaria/datas";
import { dataEMinutosNoFuso } from "@/lib/recebimento/regras";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";
import { Cartao } from "@/components/ui/Cartao";
import { Confirmacao, Modal } from "@/components/ui/Modal";
import { ModalExcluirVisita } from "./ModalExcluirVisita";
import { situacaoVisita } from "./TelaVisitantes";

const VAZIO = { documento: "", placa: "", veiculo: "", cor: "", observacao: "" };

/**
 * Controle de portaria do Agendamento (ADM-08): visitas do periodo, entrada
 * com os dados conferidos no portao, saida e "reabrir" para a saida marcada
 * por engano. Entrada e saida sao sempre o instante do clique (6.11).
 *
 * A entrada confirmada aqui vai direto para o Movimento da portaria (cria o
 * acesso, 0024), e a saida e lancada no mesmo acesso. "Reabrir" so vale para
 * a visita sem acesso: a saida do Movimento se corrige no Movimento.
 */
export function TelaControlePortaria({
  visitas: todas,
  de,
  ate,
  dentroAgora,
}: {
  visitas: VisitaPainel[];
  de: string;
  ate: string;
  dentroAgora: number;
}) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [filtro, setFiltro] = useState({ de, ate });
  const [aviso, setAviso] = useState<{ tom: "erro" | "sucesso"; texto: string } | null>(null);
  const [editando, setEditando] = useState<VisitaPainel | null>(null);
  const [form, setForm] = useState(VAZIO);
  const [saindo, setSaindo] = useState<VisitaPainel | null>(null);
  const [excluindo, setExcluindo] = useState<VisitaPainel | null>(null);
  const hoje = hojeNoFuso();
  // excluir = sair da lista; a visita cancelada fica so no historico
  const visitas = todas.filter((v) => v.situacao !== "CANCELADO");

  const doDia = visitas.filter((v) => dataEMinutosNoFuso(new Date(v.previsto_em)).data === hoje);
  const kpis = [
    {
      rotulo: "Aguardando chegada hoje",
      valor: doDia.filter((v) => v.situacao === "AGENDADO" && !v.chegada_em).length,
    },
    { rotulo: "Dentro da empresa agora", valor: dentroAgora },
    { rotulo: "Visitas encerradas hoje", valor: doDia.filter((v) => !!v.saida_em).length },
  ];

  const filtrar = (d: string, a: string) => {
    const [ini, fim] = d <= a ? [d, a] : [a, d];
    router.push(`/agendamento/portaria?de=${ini}&ate=${fim}`);
  };

  const executar = (fn: () => Promise<ResultadoAgendamento>, sucesso: string) =>
    iniciar(async () => {
      const r = await fn();
      setAviso(r.ok ? { tom: "sucesso", texto: sucesso } : { tom: "erro", texto: r.erro ?? "Não foi possível concluir." });
      if (r.ok) router.refresh();
    });

  const abrir = (v: VisitaPainel) => {
    setForm({
      documento: v.visitante_documento ?? "",
      placa: v.placa ?? "",
      veiculo: v.veiculo ?? "",
      cor: v.cor ?? "",
      observacao: v.observacao ?? "",
    });
    setErroEntrada(null);
    setEditando(v);
  };

  const [erroEntrada, setErroEntrada] = useState<string | null>(null);

  const confirmarEntrada = () => {
    const alvo = editando;
    if (!alvo) return;
    if (!alvo.chegada_em && !form.documento.trim()) {
      setErroEntrada("Informe o documento do visitante (CNH, CPF ou RG).");
      return;
    }
    setEditando(null);
    executar(
      () => registrarEntradaVisita(alvo.id, form),
      alvo.chegada_em ? "Dados do visitante salvos." : `Entrada de ${alvo.visitante_nome} registrada.`,
    );
  };

  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {kpis.map((k) => (
          <div key={k.rotulo} className="rounded-lg border border-borda bg-superficie p-3 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">{k.rotulo}</p>
            <p className="text-3xl font-bold text-texto tabular">{k.valor}</p>
          </div>
        ))}
      </div>

      {aviso ? <Aviso tom={aviso.tom}>{aviso.texto}</Aviso> : null}

      <Cartao
        titulo="Visitantes agendados"
        acoes={
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              filtrar(filtro.de, filtro.ate);
            }}
          >
            <div className="w-40">
              <Campo rotulo="De" type="date" value={filtro.de} onChange={(e) => setFiltro({ ...filtro, de: e.target.value })} />
            </div>
            <div className="w-40">
              <Campo rotulo="Até" type="date" value={filtro.ate} onChange={(e) => setFiltro({ ...filtro, ate: e.target.value })} />
            </div>
            <Botao
              type="button"
              variante="secundario"
              onClick={() => {
                setFiltro({ de: hoje, ate: hoje });
                filtrar(hoje, hoje);
              }}
            >
              Hoje
            </Botao>
            <Botao type="submit">Filtrar</Botao>
          </form>
        }
        densidade="compacto"
      >
        <p className="mb-2 px-1 text-xs text-texto-suave">
          Agendados por qualquer departamento — dê entrada preenchendo os dados do visitante e não
          esqueça de registrar a saída.
        </p>
        <div className="overflow-auto rounded border border-borda">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-superficie-3 text-[11px] uppercase tracking-wider text-texto-2">
              <tr>
                <th className="px-2 py-2 text-left font-bold">Visitante</th>
                <th className="px-2 py-2 text-left font-bold">Responsável / depto.</th>
                <th className="px-2 py-2 text-left font-bold">Horário previsto</th>
                <th className="px-2 py-2 text-left font-bold">Status</th>
                <th className="px-2 py-2 text-left font-bold">Entrada</th>
                <th className="px-2 py-2 text-left font-bold">Saída</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {visitas.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-texto-suave">
                    Nenhum visitante agendado no período selecionado.
                  </td>
                </tr>
              ) : (
                visitas.map((v) => {
                  const s = situacaoVisita(v);
                  const ativa = v.situacao === "AGENDADO" || v.situacao === "CHEGOU";
                  return (
                    <tr key={v.id} className="border-t border-borda align-middle">
                      <td className="px-2 py-1.5">
                        <span className="block font-semibold">{v.visitante_nome}</span>
                        <span className="block text-xs text-texto-suave">{v.empresa || "—"}</span>
                      </td>
                      <td className="px-2 py-1.5">
                        <span className="block">{v.anfitriao_nome || "—"}</span>
                        <span className="block text-xs text-texto-suave">{v.setor || "—"}</span>
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 tabular">
                        {formatarData(v.previsto_em)} {formatarHora(v.previsto_em)}
                      </td>
                      <td className="px-2 py-1.5">
                        <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${s.classe}`}>
                          {s.rotulo.toUpperCase()}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 tabular">{formatarHora(v.chegada_em)}</td>
                      <td className="px-2 py-1.5 tabular">{formatarHora(v.saida_em)}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right">
                        {ativa ? (
                          <span className="flex justify-end gap-1">
                            {!v.chegada_em ? (
                              <Botao tamanho="pequeno" disabled={pendente} onClick={() => abrir(v)}>
                                Registrar entrada
                              </Botao>
                            ) : (
                              <Botao
                                tamanho="pequeno"
                                variante="fantasma"
                                disabled={pendente}
                                title="Dados do visitante"
                                onClick={() => abrir(v)}
                              >
                                🔍 Dados
                              </Botao>
                            )}
                            {v.chegada_em && !v.saida_em ? (
                              <Botao tamanho="pequeno" variante="secundario" disabled={pendente} onClick={() => setSaindo(v)}>
                                Registrar saída
                              </Botao>
                            ) : null}
                            {v.saida_em && !v.acesso_id ? (
                              <Botao
                                tamanho="pequeno"
                                variante="fantasma"
                                disabled={pendente}
                                title="Desfazer a saída registrada por engano"
                                onClick={() =>
                                  executar(() => registrarSaidaVisita(v.id, true), "Saída desfeita.")
                                }
                              >
                                ↺ Reabrir
                              </Botao>
                            ) : null}
                            <Botao
                              tamanho="pequeno"
                              variante="fantasma"
                              className="text-erro-texto"
                              disabled={pendente}
                              title={
                                v.acesso_id
                                  ? "Excluir a visita e a entrada no Movimento da portaria"
                                  : "Excluir a visita"
                              }
                              aria-label={`Excluir a visita de ${v.visitante_nome}`}
                              onClick={() => setExcluindo(v)}
                            >
                              🗑
                            </Botao>
                          </span>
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

      <Modal
        aberto={editando !== null}
        titulo={editando?.chegada_em ? "Dados do visitante" : "Liberar entrada do visitante"}
        onFechar={() => setEditando(null)}
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setEditando(null)}>
              Fechar
            </Botao>
            <Botao onClick={confirmarEntrada} disabled={pendente}>
              {editando?.chegada_em ? "💾 Salvar dados" : "✓ Confirmar entrada"}
            </Botao>
          </>
        }
      >
        {editando ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              confirmarEntrada();
            }}
          >
            <p className="rounded-md bg-superficie-2 px-3 py-2 text-sm text-texto-2">
              <strong className="text-texto">{editando.visitante_nome}</strong>
              {editando.empresa ? ` — ${editando.empresa}` : ""} · previsto para{" "}
              {formatarHora(editando.previsto_em)}
              {editando.anfitriao_nome ? ` · com ${editando.anfitriao_nome}` : ""}
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Campo
                rotulo={editando.chegada_em ? "CNH, CPF ou RG" : "CNH, CPF ou RG *"}
                value={form.documento}
                autoFocus
                onChange={(e) => {
                  setForm({ ...form, documento: e.target.value.toUpperCase() });
                  setErroEntrada(null);
                }}
              />
              <Campo
                rotulo="Placa do veículo"
                value={form.placa}
                maxLength={TAMANHO_PLACA}
                onChange={(e) => setForm({ ...form, placa: aplicarMascaraPlaca(e.target.value) })}
              />
              <Campo
                rotulo="Veículo"
                value={form.veiculo}
                placeholder="CARRO, MOTO..."
                onChange={(e) => setForm({ ...form, veiculo: e.target.value.toUpperCase() })}
              />
              <Campo
                rotulo="Cor"
                value={form.cor}
                onChange={(e) => setForm({ ...form, cor: e.target.value.toUpperCase() })}
              />
            </div>
            <Campo
              rotulo="Observação (opcional)"
              value={form.observacao}
              caixaAlta={false}
              onChange={(e) => setForm({ ...form, observacao: e.target.value })}
            />
            <p className="text-xs text-texto-suave">
              {editando.chegada_em
                ? `Entrada registrada às ${formatarHora(editando.chegada_em)}.`
                : "A entrada é lançada no Movimento da portaria com o horário do clique."}
            </p>
            {erroEntrada ? <Aviso tom="erro">{erroEntrada}</Aviso> : null}
            <button type="submit" hidden />
          </form>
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

      <Confirmacao
        aberto={saindo !== null}
        titulo="Registrar saída"
        mensagem={`Confirmar saída de ${saindo?.visitante_nome ?? ""}?`}
        rotuloConfirmar="CONFIRMAR SAÍDA"
        rotuloCancelar="VOLTAR"
        onCancelar={() => setSaindo(null)}
        onConfirmar={() => {
          const alvo = saindo;
          setSaindo(null);
          if (alvo) executar(() => registrarSaidaVisita(alvo.id), `Saída de ${alvo.visitante_nome} registrada.`);
        }}
      />
    </main>
  );
}
