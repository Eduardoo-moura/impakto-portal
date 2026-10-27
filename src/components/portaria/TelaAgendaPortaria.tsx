"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/client";
import { marcarChegada, registrarEntradaDaAgenda } from "@/lib/agendamento/acoes";
import type { LinhaAgenda } from "@/lib/agendamento/dados";
import { FUSO_PORTARIA } from "@/lib/portaria/constantes";
import { formatarDataHora, formatarHora } from "@/lib/portaria/datas";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Cartao } from "@/components/ui/Cartao";
import { Confirmacao, Modal } from "@/components/ui/Modal";
import { Campo } from "@/components/ui/Campo";
import { ModalExcluirVisita } from "@/components/agendamento/ModalExcluirVisita";
import {
  aplicarMascaraCpf,
  aplicarMascaraPlaca,
  cpfValido,
  maiusculas,
  MAX_CPF_FORMATADO,
  TAMANHO_PLACA,
} from "@/lib/portaria/mascaras";

/**
 * Agenda do portao. O porteiro consulta quem e esperado hoje e, na chegada,
 * abre a entrada ja pre-preenchida com o que o outro setor combinou - assim
 * ninguem redigita nome, CPF e empresa com a visita parada no portao.
 * A placa nao vem daqui: quem anota e o porteiro, vendo o veiculo que chegou.
 *
 * A portaria NAO edita a visita: ela so registra a chegada. Corrigir o que foi
 * combinado e de quem agendou, e o banco garante isso, nao a tela.
 */
export function TelaAgendaPortaria({
  iniciais,
  dias,
  tipos,
  ehAdmin = false,
}: {
  iniciais: LinhaAgenda[];
  dias: number;
  tipos: string[];
  /** Nivel 1: exclui a visita (e a entrada no Movimento, se ja entrou - 0025). */
  ehAdmin?: boolean;
}) {
  const supabase = supabaseNavegador();
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [agenda, setAgenda] = useState(iniciais);
  const [ocultarEncerrados, setOcultarEncerrados] = useState(true);
  const [aviso, setAviso] = useState<{ tom: "erro" | "sucesso"; texto: string } | null>(null);
  const [confirmando, setConfirmando] = useState<LinhaAgenda | null>(null);
  /** Visita em recebimento: a entrada se conclui aqui, sem trocar de tela. */
  const [recebendo, setRecebendo] = useState<LinhaAgenda | null>(null);
  const [placa, setPlaca] = useState("");
  const [tipo, setTipo] = useState("");
  /** CPF informado no portao, para a visita agendada sem documento (0024). */
  const [cpf, setCpf] = useState("");
  const [erroEntrada, setErroEntrada] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState<LinhaAgenda | null>(null);

  useEffect(() => setAgenda(iniciais), [iniciais]);

  const recarregar = useCallback(async () => {
    const { data } = await supabase.rpc("agendamento_agenda", {
      p_dias: dias,
      p_fuso: FUSO_PORTARIA,
    });
    if (data) setAgenda(data as LinhaAgenda[]);
  }, [supabase, dias]);

  // a agenda muda enquanto o turno corre: outro setor pode agendar agora
  useEffect(() => {
    const canal = supabase
      .channel("agenda-portaria")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "agendamento" },
        () => void recarregar(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(canal);
    };
  }, [supabase, recarregar]);

  const visiveis = useMemo(
    () =>
      ocultarEncerrados
        ? agenda.filter((a) => a.situacao === "AGENDADO")
        : agenda,
    [agenda, ocultarEncerrados],
  );

  const esperados = agenda.filter((a) => a.situacao === "AGENDADO").length;
  const atrasados = agenda.filter((a) => a.atrasado).length;

  /** Formulario completo: ajudantes, prestador, agregado. Caso de excecao. */
  const abrirFormulario = (a: LinhaAgenda) => router.push(`/portaria?agendamento=${a.id}`);

  const abrirRecebimento = (a: LinhaAgenda) => {
    setRecebendo(a);
    setPlaca("");
    setTipo("");
    setCpf("");
    setErroEntrada(null);
    setAviso(null);
  };

  const concluirEntrada = () => {
    const alvo = recebendo!;
    // Agendada sem CPF: pede aqui mesmo, e a entrada vai direto para o
    // Movimento. Antes, o porteiro era mandado ao formulario completo.
    if (!alvo.visitante_documento && !cpfValido(cpf)) {
      setErroEntrada(cpf ? "CPF invalido. Confira os numeros." : "Informe o CPF do visitante.");
      return;
    }
    iniciar(async () => {
      const r = await registrarEntradaDaAgenda(alvo.id, {
        placa,
        tipoVeiculo: tipo,
        documento: alvo.visitante_documento ? undefined : cpf,
      });

      if (!r.ok) {
        setErroEntrada(
          r.semDocumento ? "Informe o CPF do visitante." : (r.erro ?? "Nao foi possivel registrar a entrada."),
        );
        return;
      }

      setRecebendo(null);
      setAviso({
        tom: "sucesso",
        texto: `Entrada de ${alvo.visitante_nome} registrada no movimento e baixa dada na agenda.`,
      });
      await recarregar();
      router.refresh();
    });
  };

  const registrarSoChegada = (a: LinhaAgenda) =>
    iniciar(async () => {
      const r = await marcarChegada(a.id);
      if (!r.ok) {
        setAviso({ tom: "erro", texto: r.erro ?? "Nao foi possivel registrar." });
        return;
      }
      setAviso({ tom: "sucesso", texto: `Chegada de ${a.visitante_nome} registrada.` });
      await recarregar();
      router.refresh();
    });

  return (
    <main className="mx-auto w-full max-w-[1500px] p-4">
      <Cartao
        titulo={`Visitas esperadas — ${esperados} em aberto${atrasados ? ` · ${atrasados} atrasada(s)` : ""}`}
        densidade="compacto"
        acoes={
          <>
            <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-texto-2">
              <input
                type="checkbox"
                checked={ocultarEncerrados}
                onChange={(e) => setOcultarEncerrados(e.target.checked)}
                className="h-4 w-4"
              />
              Ocultar encerrados
            </label>
            <Botao
              variante="secundario"
              tamanho="pequeno"
              onClick={() => void recarregar()}
              disabled={pendente}
            >
              ATUALIZAR
            </Botao>
          </>
        }
      >
        {aviso ? (
          <Aviso tom={aviso.tom} className="mb-2">
            {aviso.texto}
          </Aviso>
        ) : null}

        <div className="max-h-[72vh] overflow-auto rounded border border-borda">
          <table className="w-full border-collapse text-[15px]">
            <thead className="sticky top-0 z-10 bg-superficie-3 text-[11px] uppercase tracking-wider text-texto-2">
              <tr>
                <th className="px-2 py-2 text-left font-bold">Previsto</th>
                <th className="px-2 py-2 text-left font-bold">Visitante</th>
                <th className="px-2 py-2 text-left font-bold">CPF</th>
                <th className="px-2 py-2 text-left font-bold">Empresa</th>
                <th className="px-2 py-2 text-left font-bold">Vai falar com</th>
                <th className="px-2 py-2 text-left font-bold">Situacao</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {visiveis.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-sm text-texto-suave">
                    Nenhuma visita esperada no periodo.
                  </td>
                </tr>
              ) : (
                visiveis.map((a) => (
                  <tr
                    key={a.id}
                    className={`border-t border-borda align-top ${
                      a.atrasado ? "linha-pendencia" : ""
                    }`}
                    title={a.atrasado ? "Era esperado antes de hoje e nao chegou" : undefined}
                  >
                    <td className="whitespace-nowrap px-2 py-1.5 tabular">
                      {formatarDataHora(a.previsto_em)}
                      {a.previsto_ate ? (
                        <span className="text-texto-suave"> — {formatarHora(a.previsto_ate)}</span>
                      ) : null}
                    </td>
                    <td className="px-2 py-1.5">
                      <span className="block font-semibold">{a.visitante_nome}</span>
                      {a.motivo ? (
                        <span className="block text-xs opacity-80">{a.motivo}</span>
                      ) : null}
                      {a.observacao ? (
                        <span className="block text-xs opacity-80">{a.observacao}</span>
                      ) : null}
                    </td>
                    <td className="px-2 py-1.5 tabular">{a.visitante_documento || "—"}</td>
                    <td className="px-2 py-1.5">{a.empresa || "—"}</td>
                    <td className="px-2 py-1.5">
                      <span className="block">{a.anfitriao_nome || a.anfitriao_login || "—"}</span>
                      {a.setor ? (
                        <span className="block text-xs opacity-80">{a.setor}</span>
                      ) : null}
                    </td>
                    <td className="px-2 py-1.5">
                      {a.situacao === "CHEGOU" ? (
                        <span className="rounded bg-ok-tenue px-1.5 py-0.5 text-[11px] font-bold text-ok-texto">
                          CHEGOU {formatarHora(a.chegada_em)}
                        </span>
                      ) : a.situacao === "CANCELADO" ? (
                        <span className="rounded bg-superficie-4 px-1.5 py-0.5 text-[11px] font-bold text-texto-2">
                          CANCELADO
                        </span>
                      ) : a.atrasado ? (
                        <span className="text-[11px] font-bold">ATRASADO</span>
                      ) : (
                        <span className="text-[11px] font-bold opacity-70">AGUARDANDO</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right">
                      {ehAdmin && (a.situacao === "AGENDADO" || a.situacao === "CHEGOU") ? (
                        <Botao
                          tamanho="pequeno"
                          variante="fantasma"
                          className="mr-2 text-erro-texto"
                          disabled={pendente}
                          title={
                            a.acesso_id
                              ? "Excluir a visita e a entrada no movimento"
                              : "Excluir a visita"
                          }
                          onClick={() => setExcluindo(a)}
                        >
                          EXCLUIR
                        </Botao>
                      ) : null}
                      {a.situacao === "AGENDADO" ? (
                        <>
                          <Botao tamanho="pequeno" onClick={() => abrirRecebimento(a)}>
                            REGISTRAR ENTRADA
                          </Botao>
                          <Botao
                            tamanho="pequeno"
                            variante="secundario"
                            className="ml-2"
                            disabled={pendente}
                            onClick={() => setConfirmando(a)}
                          >
                            SO CHEGADA
                          </Botao>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <p className="mt-2 text-xs text-texto-suave">
          <span className="amostra-pendencia mr-1 inline-block h-3 w-3 rounded-sm align-middle" />
          Esperado antes de hoje e ainda sem baixa. <strong>REGISTRAR ENTRADA</strong> cria o
          acesso e dá baixa na agenda de uma vez, sem passar pelo movimento.
          <strong> SÓ CHEGADA</strong> dá baixa sem gerar registro de acesso — para quem foi
          atendido na recepção e não entrou.
        </p>
      </Cartao>

      {/* Recebimento: conclui a entrada aqui mesmo. So a placa e o tipo sao
          digitados - o resto ja foi combinado por quem agendou. */}
      <Modal
        aberto={recebendo !== null}
        titulo="Registrar entrada da visita"
        largura="max-w-md"
        onFechar={() => setRecebendo(null)}
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setRecebendo(null)}>
              CANCELAR
            </Botao>
            <Botao onClick={concluirEntrada} disabled={pendente}>
              {pendente ? "REGISTRANDO..." : "CONFIRMAR ENTRADA"}
            </Botao>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="rounded-md border border-borda bg-superficie-2 p-3 text-sm">
            <p className="text-base font-bold text-texto">{recebendo?.visitante_nome}</p>
            <p className="text-texto-2">
              {recebendo?.visitante_documento || "sem CPF"}
              {recebendo?.empresa ? ` · ${recebendo.empresa}` : ""}
            </p>
            {recebendo?.anfitriao_nome ? (
              <p className="mt-1 text-xs text-texto-suave">
                Vai falar com {recebendo.anfitriao_nome}
                {recebendo.setor ? ` (${recebendo.setor})` : ""}
              </p>
            ) : null}
            {recebendo?.observacao ? (
              <p className="mt-1 text-xs text-texto-suave">{recebendo.observacao}</p>
            ) : null}
          </div>

          {!recebendo?.visitante_documento ? (
            <Campo
              rotulo="CPF do visitante *"
              value={cpf}
              autoFocus
              inputMode="numeric"
              maxLength={MAX_CPF_FORMATADO}
              suspeito={cpf.replace(/\D/g, "").length === 11 && !cpfValido(cpf)}
              onChange={(e) => {
                setCpf(aplicarMascaraCpf(e.target.value));
                setErroEntrada(null);
              }}
              dica="A visita foi agendada sem CPF — informe para lançar a entrada no movimento."
            />
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo
              rotulo="Placa"
              value={placa}
              maxLength={TAMANHO_PLACA}
              onChange={(e) => setPlaca(aplicarMascaraPlaca(e.target.value))}
              dica="Opcional — o veículo que chegou."
            />
            <Campo
              rotulo="Tipo do veiculo"
              value={tipo}
              list="tipos-agenda"
              onChange={(e) => setTipo(maiusculas(e.target.value))}
            />
            <datalist id="tipos-agenda">
              {tipos.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>

          {erroEntrada ? <Aviso tom="erro">{erroEntrada}</Aviso> : null}

          <p className="text-xs text-texto-suave">
            Precisa registrar ajudantes, prestador ou agregado?{" "}
            <button
              type="button"
              className="font-semibold text-marca-link hover:underline"
              onClick={() => {
                const alvo = recebendo!;
                setRecebendo(null);
                abrirFormulario(alvo);
              }}
            >
              Abrir o formulário completo
            </button>
            .
          </p>
        </div>
      </Modal>

      <ModalExcluirVisita
        visita={excluindo}
        onFechar={() => setExcluindo(null)}
        onExcluida={(mensagem) => {
          setExcluindo(null);
          setAviso({ tom: "sucesso", texto: mensagem });
          void recarregar();
          router.refresh();
        }}
      />

      <Confirmacao
        aberto={confirmando !== null}
        titulo="Dar baixa sem registrar entrada"
        mensagem={`Marcar ${confirmando?.visitante_nome ?? ""} como chegado sem criar registro de acesso? Use quando a pessoa nao entra na planta — só foi atendida na recepção, por exemplo.`}
        rotuloConfirmar="MARCAR CHEGADA"
        onCancelar={() => setConfirmando(null)}
        onConfirmar={() => {
          const alvo = confirmando;
          setConfirmando(null);
          if (alvo) registrarSoChegada(alvo);
        }}
      />
    </main>
  );
}
