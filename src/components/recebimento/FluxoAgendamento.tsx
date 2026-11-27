"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import {
  buscarFornecedores,
  consultarHorarios,
  consultarRestantesPortal,
  criarRecebimento,
  type FornecedorEscolhido,
  type RecebimentoCriado,
} from "@/lib/recebimento/acoes";
import type { ParametrosRecebimento } from "@/lib/recebimento/dados";
import {
  AVISO_AJUDANTES,
  AVISO_AJUDANTES_LOCAL,
  AVISO_PONTUALIDADE,
  ROTULO_MOTIVO_SLOT,
  TEXTO_ACEITE_EPI,
} from "@/lib/recebimento/constantes";
import {
  aplicarMascaraCnpj,
  cnpjValido,
  documentoFornecedorValido,
  formatarCnpj,
  MAX_CNPJ_FORMATADO,
} from "@/lib/recebimento/documento";
import {
  ajudantesPara,
  dataPorExtenso,
  diaAgendavel,
  horaCurta,
  primeiraDataDoPortal,
  restricaoPortal,
  type ResumoRegras,
} from "@/lib/recebimento/regras";
import {
  aplicarMascaraCelular,
  aplicarMascaraPlaca,
  MAX_CELULAR_FORMATADO,
  placaCompleta,
  somenteDigitos,
  TAMANHO_PLACA,
} from "@/lib/portaria/mascaras";
import { hojeNoFuso } from "@/lib/portaria/datas";
import type { RecebimentoFornecedorRow, SlotRecebimentoDb } from "@/lib/tipos/database";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";
import { Cartao } from "@/components/ui/Cartao";
import { Calendario } from "./Calendario";
import { EpiObrigatorio, GuiaVisitante, RegrasAjudantes } from "./Institucional";

const ETAPAS = ["Transportadora", "Carga", "Data e horário", "Revisão", "Protocolo"];

const VAZIO = {
  transportadora: "",
  cnpjTransportadora: "",
  carroProprio: false,
  motorista: "",
  telefone: "",
  numeroPedido: "",
  notaFiscal: "",
  tipoVeiculoId: 0,
  placa: "",
  volumes: "",
};

/**
 * Fluxo de agendamento em 5 etapas (FOR-04, 9.2). A grade de horarios vem do
 * banco ja com antecedencia, dias uteis, bloqueios e vaga na doca; e na
 * confirmacao o banco confere tudo de novo, com trava (D-06) - a grade e so
 * uma previa de boa-fe.
 *
 * Dois modos:
 * - "fornecedor" (/fornecedor/agendar): o fornecedor vem do login, vale a
 *   antecedencia e o aceite de EPI;
 * - "interno" (/agendamento/entrega): quem e da casa escolhe o fornecedor no
 *   cadastro (ou digita, se ele nao tem cadastro). O banco grava como MANUAL,
 *   sem antecedencia (9.3).
 */
export function FluxoAgendamento({
  fornecedor,
  parametros,
  regras,
  modo = "fornecedor",
  hrefAcompanhar = "/acompanhar",
  lista = { href: "/fornecedor/agendamentos", rotulo: "Ver meus agendamentos" },
}: {
  fornecedor: RecebimentoFornecedorRow | null;
  parametros: ParametrosRecebimento;
  regras: ResumoRegras;
  modo?: "fornecedor" | "interno";
  /** Pagina de acompanhamento que o botao da etapa 5 abre. */
  hrefAcompanhar?: string;
  /** Segundo botao da etapa 5. */
  lista?: { href: string; rotulo: string };
}) {
  const interno = modo === "interno";
  const [passo, setPasso] = useState(1);
  const [form, setForm] = useState(VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [data, setData] = useState<string | null>(null);
  const [hora, setHora] = useState<string | null>(null);
  const [slots, setSlots] = useState<SlotRecebimentoDb[] | null>(null);
  /** Quantos do veiculo ainda cabem no dia, somando todos os fornecedores. */
  const [restantes, setRestantes] = useState<number | null>(null);
  const [aceite, setAceite] = useState(false);
  const [criado, setCriado] = useState<RecebimentoCriado | null>(null);
  /** Forca nova consulta da grade (a vaga acabou durante a revisao). */
  const [consulta, setConsulta] = useState(0);
  const [pendente, iniciar] = useTransition();

  // escolha do fornecedor (so no modo interno)
  const [escolhido, setEscolhido] = useState<FornecedorEscolhido | null>(null);
  const [semCadastro, setSemCadastro] = useState(false);
  const [manual, setManual] = useState({ nome: "", cnpj: "" });
  const [busca, setBusca] = useState("");
  const [resultados, setResultados] = useState<FornecedorEscolhido[] | null>(null);

  useEffect(() => {
    if (!interno || busca.trim().length < 2) {
      setResultados(null);
      return;
    }
    let vivo = true;
    const t = setTimeout(() => {
      void buscarFornecedores(busca).then((r) => {
        if (vivo) setResultados(r.ok ? (r.dados ?? []) : []);
      });
    }, 250);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [busca, interno]);

  const { config, tipos } = parametros;
  const hoje = hojeNoFuso();
  // a antecedencia e regra do portal; a casa so nao agenda no passado (6.4)
  const minimo = useMemo(
    () => (interno ? hojeNoFuso() : primeiraDataDoPortal(config.antecedencia_horas)),
    [interno, config.antecedencia_horas],
  );
  const bloqueios = useMemo(() => new Set(parametros.bloqueios.map((b) => b.data)), [parametros.bloqueios]);
  const [mes, setMes] = useState({ ano: Number(minimo.slice(0, 4)), mes: Number(minimo.slice(5, 7)) });

  const tipo = tipos.find((t) => t.id === form.tipoVeiculoId);
  const volumes = Number(form.volumes) || 0;
  const ajud = ajudantesPara(tipo, volumes, config);
  // horario fixo e limite diario so valem no portal; a casa agenda livre
  const restricao = interno ? null : restricaoPortal(tipo);

  const alterar = <K extends keyof typeof VAZIO>(campo: K, valor: (typeof VAZIO)[K]) =>
    setForm((f) => ({ ...f, [campo]: valor }));

  // a grade depende do veiculo: o mesmo horario pode caber uma van e nao uma
  // carreta (6.6)
  useEffect(() => {
    setHora(null);
    setRestantes(null);
    if (!data || !form.tipoVeiculoId) {
      setSlots(null);
      return;
    }
    let vivo = true;
    setSlots(null);
    // contador e informativo: se falhar, so nao aparece - quem barra e a grade
    if (!interno && tipos.find((t) => t.id === form.tipoVeiculoId)?.limite_diario_portal) {
      consultarRestantesPortal(data, form.tipoVeiculoId)
        .then((r) => {
          if (vivo && r.ok) setRestantes(r.dados ?? null);
        })
        .catch(() => undefined);
    }
    consultarHorarios(data, form.tipoVeiculoId, !interno)
      .then((r) => {
        if (!vivo) return;
        if (!r.ok) setErro(r.erro ?? "Não foi possível consultar a doca.");
        setSlots(r.ok ? (r.dados ?? []) : []);
      })
      // falha de rede: sem isto o "Consultando..." ficaria na tela para sempre
      .catch(() => {
        if (!vivo) return;
        setErro("Não foi possível consultar a doca. Verifique a conexão e escolha o dia de novo.");
        setSlots([]);
      });
    return () => {
      vivo = false;
    };
  }, [data, form.tipoVeiculoId, consulta, interno, tipos]);

  const validar = (p: number): string | null => {
    if (p === 1) {
      if (interno) {
        if (semCadastro) {
          if (!manual.nome.trim()) return "Informe o nome do fornecedor.";
          if (manual.cnpj && !documentoFornecedorValido(manual.cnpj)) {
            return "CNPJ do fornecedor inválido. Confira os números.";
          }
        } else if (!escolhido) {
          return "Escolha o fornecedor no cadastro (ou marque que ele não tem cadastro).";
        }
      }
      if (!form.carroProprio) {
        if (!form.transportadora.trim()) return "Informe o nome da transportadora ou marque carro próprio.";
        if (!cnpjValido(form.cnpjTransportadora)) return "CNPJ da transportadora inválido. Confira os números.";
      }
      if (!form.motorista.trim()) return "Informe o nome do motorista.";
      if (somenteDigitos(form.telefone).length < 10) return "Informe o telefone do motorista com DDD.";
      if (!form.numeroPedido.trim()) return "Informe o número do pedido.";
      if (!form.notaFiscal.trim()) return "Informe a nota fiscal.";
    }
    if (p === 2) {
      if (!tipo) return "Selecione o tipo de veículo para continuar.";
      if (!placaCompleta(form.placa)) return "Informe a placa completa (ABC1234 ou ABC1D23).";
      if (volumes < 1) return "Informe a quantidade de volumes.";
    }
    if (p === 3 && (!data || !hora)) return "Selecione uma data e um horário disponível.";
    if (p === 4 && !interno && !aceite) return "Confirme os itens de segurança e pontualidade para prosseguir.";
    return null;
  };

  const avancar = () => {
    const e = validar(passo);
    setErro(e);
    if (!e) setPasso((p) => p + 1);
  };

  const confirmar = () => {
    // as etapas sao navegaveis em qualquer ordem: a confirmacao confere todas
    // e leva o usuario direto a primeira que ficou incompleta
    for (const etapa of [1, 2, 3, 4]) {
      const e = validar(etapa);
      if (e) {
        setErro(e);
        setPasso(etapa);
        return;
      }
    }
    setErro(null);
    iniciar(async () => {
      const r = await criarRecebimento({
        ...(interno
          ? {
              fornecedorId: semCadastro ? null : (escolhido?.id ?? null),
              fornecedorNome: semCadastro ? manual.nome : escolhido?.razao_social,
              fornecedorCnpj: semCadastro ? manual.cnpj : undefined,
            }
          : {}),
        carroProprio: form.carroProprio,
        transportadoraNome: form.transportadora,
        transportadoraCnpj: form.cnpjTransportadora,
        motoristaNome: form.motorista,
        motoristaTelefone: form.telefone,
        placa: form.placa,
        tipoVeiculoId: form.tipoVeiculoId,
        volumes,
        data: data ?? undefined,
        hora: hora ?? undefined,
        numeroPedido: form.numeroPedido,
        notaFiscal: form.notaFiscal,
        aceite,
      });
      if (!r.ok || !r.dados) {
        setErro(r.erro ?? "Não foi possível agendar.");
        // a vaga pode ter acabado enquanto o fornecedor revisava: volta a grade
        if (r.erro?.includes("vaga") || r.erro?.includes("horário")) {
          setPasso(3);
          setConsulta((n) => n + 1);
        }
        return;
      }
      setCriado(r.dados);
      setPasso(5);
    });
  };

  const nomeFornecedor = interno
    ? semCadastro
      ? manual.nome.toUpperCase()
      : (escolhido?.razao_social ?? "—")
    : (fornecedor?.razao_social ?? "—");

  const resumo: Array<[string, string]> = [
    ["Fornecedor", nomeFornecedor],
    ["Transportadora", form.carroProprio ? "Carro próprio (sem transportadora)" : form.transportadora],
    ["CNPJ da transportadora", form.carroProprio ? "—" : formatarCnpj(form.cnpjTransportadora)],
    ["Motorista", form.motorista],
    ["Telefone", form.telefone],
    ["Número do pedido", form.numeroPedido],
    ["Nota fiscal", form.notaFiscal],
    ["Veículo", tipo?.nome ?? "—"],
    ["Placa", form.placa],
    ["Volumes", String(volumes)],
    ["Ajudantes exigidos (por conta do fornecedor)", String(ajud.quantidade)],
    ["Data", data ? dataPorExtenso(data) : "—"],
    ["Horário", hora ?? "—"],
  ];

  return (
    <main className="mx-auto flex w-full max-w-[960px] flex-col gap-4 p-4">
      {/* Etapas clicaveis: da para ir e voltar sem preencher tudo. O ✓ marca a
          etapa que ja esta completa, nao a que ficou para tras. Depois de
          gerado o protocolo, o agendamento esta feito - as etapas travam. */}
      <ol className="sem-impressao flex flex-wrap gap-2" aria-label="Etapas">
        {ETAPAS.map((rotulo, i) => {
          const n = i + 1;
          const completa = n < 5 ? validar(n) === null : !!criado;
          return (
            <li key={rotulo}>
              <button
                type="button"
                aria-current={n === passo ? "step" : undefined}
                disabled={!!criado && n !== 5}
                onClick={() => {
                  setErro(null);
                  setPasso(n);
                }}
                className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  n === passo
                    ? "bg-destaque text-destaque-texto"
                    : completa
                      ? "bg-ok-tenue text-ok-texto hover:brightness-95"
                      : "bg-trilho text-pilula-texto hover:bg-pilula-hover hover:text-texto"
                }`}
              >
                <span className="tabular">{completa && n !== passo ? "✓" : n}</span>
                {rotulo}
              </button>
            </li>
          );
        })}
      </ol>

      {passo === 1 ? (
        <Cartao titulo="1. Fornecedor e transportadora">
          <div className="flex flex-col gap-3">
            {interno ? (
              <div className="flex flex-col gap-2">
                {escolhido && !semCadastro ? (
                  <div className="flex items-start justify-between gap-3 rounded-md border border-marca-tenue-2 bg-marca-tenue p-3 text-sm">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-widest text-marca-contraste">
                        Fornecedor
                      </p>
                      <p className="font-semibold text-texto">{escolhido.razao_social}</p>
                      <p className="text-texto-2">
                        CNPJ {formatarCnpj(escolhido.cnpj)} · código {escolhido.codigo_erp}
                        {escolhido.cidade ? ` · ${escolhido.cidade}/${escolhido.uf ?? ""}` : ""}
                      </p>
                    </div>
                    <Botao
                      tamanho="pequeno"
                      variante="secundario"
                      onClick={() => {
                        setEscolhido(null);
                        setBusca("");
                      }}
                    >
                      Trocar
                    </Botao>
                  </div>
                ) : null}

                {!escolhido && !semCadastro ? (
                  <>
                    <Campo
                      rotulo="Fornecedor *"
                      value={busca}
                      autoFocus
                      caixaAlta={false}
                      placeholder="Nome, código do ERP ou CNPJ"
                      onChange={(e) => setBusca(e.target.value)}
                    />
                    {resultados && resultados.length > 0 ? (
                      <ul className="max-h-60 overflow-auto rounded-md border border-borda">
                        {resultados.map((f) => (
                          <li key={f.id} className="border-b border-borda last:border-b-0">
                            <button
                              type="button"
                              onClick={() => setEscolhido(f)}
                              className="block w-full px-3 py-2 text-left text-sm hover:bg-marca-tenue"
                            >
                              <span className="block font-semibold text-texto">{f.razao_social}</span>
                              <span className="block text-xs text-texto-suave">
                                {formatarCnpj(f.cnpj)} · código {f.codigo_erp}
                                {f.cidade ? ` · ${f.cidade}/${f.uf ?? ""}` : ""}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {resultados && resultados.length === 0 ? (
                      <p className="text-xs text-texto-suave">Nenhum fornecedor encontrado no cadastro.</p>
                    ) : null}
                  </>
                ) : null}

                <label className="flex items-center gap-2 text-sm text-texto">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-marca-600"
                    checked={semCadastro}
                    onChange={(e) => {
                      setSemCadastro(e.target.checked);
                      if (e.target.checked) setEscolhido(null);
                    }}
                  />
                  Fornecedor sem cadastro (informar o nome)
                </label>
                {semCadastro ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Campo
                      rotulo="Nome do fornecedor *"
                      value={manual.nome}
                      onChange={(e) => setManual((m) => ({ ...m, nome: e.target.value.toUpperCase() }))}
                    />
                    <Campo
                      rotulo="CNPJ do fornecedor"
                      value={manual.cnpj}
                      inputMode="numeric"
                      maxLength={MAX_CNPJ_FORMATADO}
                      onChange={(e) => setManual((m) => ({ ...m, cnpj: aplicarMascaraCnpj(e.target.value) }))}
                    />
                  </div>
                ) : null}
              </div>
            ) : fornecedor ? (
              <div className="rounded-md border border-borda bg-superficie-2 p-3 text-sm">
                <p className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                  Fornecedor (conforme cadastro)
                </p>
                <p className="font-semibold text-texto">{fornecedor.razao_social}</p>
                <p className="text-texto-2">
                  CNPJ {formatarCnpj(fornecedor.cnpj)}
                  {fornecedor.cidade ? ` · ${fornecedor.cidade}/${fornecedor.uf ?? ""}` : ""}
                  {fornecedor.ramo ? ` · ${fornecedor.ramo}` : ""}
                </p>
              </div>
            ) : null}

            <label className="flex items-center gap-2 text-sm text-texto">
              <input
                type="checkbox"
                className="h-4 w-4 accent-marca-600"
                checked={form.carroProprio}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    carroProprio: e.target.checked,
                    // 6.10: carro proprio limpa e dispensa a transportadora
                    transportadora: e.target.checked ? "" : f.transportadora,
                    cnpjTransportadora: e.target.checked ? "" : f.cnpjTransportadora,
                  }))
                }
              />
              Carro próprio (entrega sem transportadora)
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Campo
                rotulo="Nome da transportadora *"
                value={form.transportadora}
                disabled={form.carroProprio}
                onChange={(e) => alterar("transportadora", e.target.value.toUpperCase())}
              />
              <Campo
                rotulo="CNPJ da transportadora *"
                value={form.cnpjTransportadora}
                disabled={form.carroProprio}
                inputMode="numeric"
                maxLength={MAX_CNPJ_FORMATADO}
                onChange={(e) => alterar("cnpjTransportadora", aplicarMascaraCnpj(e.target.value))}
              />
              <Campo
                rotulo="Motorista *"
                value={form.motorista}
                onChange={(e) => alterar("motorista", e.target.value.toUpperCase())}
              />
              <Campo
                rotulo="Telefone / WhatsApp *"
                value={form.telefone}
                inputMode="tel"
                maxLength={MAX_CELULAR_FORMATADO}
                onChange={(e) => alterar("telefone", aplicarMascaraCelular(e.target.value))}
              />
              <Campo
                rotulo="Número do pedido *"
                value={form.numeroPedido}
                onChange={(e) => alterar("numeroPedido", e.target.value.toUpperCase())}
                dica="Pedido de compra da Impakto."
              />
              <Campo
                rotulo="Nota fiscal *"
                value={form.notaFiscal}
                onChange={(e) => alterar("notaFiscal", e.target.value.toUpperCase())}
              />
            </div>
          </div>
        </Cartao>
      ) : null}

      {passo === 2 ? (
        <Cartao titulo="2. Detalhes da carga">
          <div className="flex flex-col gap-4">
            <fieldset>
              <legend className="mb-2 text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                Tipo de veículo *
              </legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {tipos.map((t) => {
                  const ativo = t.id === form.tipoVeiculoId;
                  const restricaoTipo = interno ? null : restricaoPortal(t);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={ativo}
                      onClick={() => alterar("tipoVeiculoId", t.id)}
                      className={`rounded-lg border-2 p-3 text-left transition-colors ${
                        ativo
                          ? "border-marca-500 bg-marca-tenue"
                          : "border-borda bg-superficie hover:border-borda-forte"
                      }`}
                    >
                      <span className="block font-bold text-texto">{t.nome}</span>
                      <span className="block text-xs text-texto-2">
                        {t.ajudantes} {t.ajudantes === 1 ? "ajudante" : "ajudantes"} · descarga de até{" "}
                        {t.duracao_min % 60 === 0
                          ? `${t.duracao_min / 60} h`
                          : `${Math.floor(t.duracao_min / 60)} h ${t.duracao_min % 60}`}
                      </span>
                      {restricaoTipo ? (
                        <span className="mt-1 block text-xs font-semibold text-atencao-texto first-letter:uppercase">
                          {restricaoTipo}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Campo
                rotulo="Placa do veículo *"
                value={form.placa}
                maxLength={TAMANHO_PLACA}
                onChange={(e) => alterar("placa", aplicarMascaraPlaca(e.target.value))}
              />
              <Campo
                rotulo="Quantidade de volumes *"
                type="number"
                min={1}
                value={form.volumes}
                onChange={(e) => alterar("volumes", e.target.value)}
              />
              <Campo
                rotulo="Ajudantes exigidos"
                readOnly
                value={
                  tipo
                    ? `${ajud.quantidade} ${ajud.quantidade === 1 ? "ajudante" : "ajudantes"}${
                        ajud.reforco ? " (ajuste por volume)" : ""
                      }`
                    : "—"
                }
                caixaAlta={false}
              />
            </div>

            {ajud.reforco ? (
              <Aviso tom="atencao">
                Carga acima de {config.limite_volumes_reforco} volumes: a equipe precisa de{" "}
                {ajud.quantidade} ajudantes.
              </Aviso>
            ) : null}
            <Aviso tom="info">
              {AVISO_AJUDANTES} {AVISO_AJUDANTES_LOCAL}
            </Aviso>
          </div>
        </Cartao>
      ) : null}

      {passo === 3 ? (
        <Cartao titulo="3. Data e horário">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Calendario
              ano={mes.ano}
              mes={mes.mes}
              hoje={hoje}
              selecionada={data}
              mesMinimo={minimo.slice(0, 7)}
              habilitado={(d) => diaAgendavel(d, minimo, config.dias_uteis, bloqueios)}
              onEscolher={setData}
              onMudarMes={(ano, m) => setMes({ ano, mes: m })}
            />
            <div>
              <p className="mb-2 text-sm font-semibold text-texto first-letter:uppercase">
                {data ? dataPorExtenso(data) : "Escolha um dia no calendário"}
              </p>
              {/* com as etapas livres, da para chegar aqui sem veiculo: a grade
                  depende dele, entao pede antes de consultar */}
              {!tipo ? (
                <div className="flex flex-col items-start gap-2 rounded-md border border-atencao-borda bg-atencao-tenue p-3 text-sm text-atencao-texto">
                  Escolha o tipo de veículo na etapa 2 para ver os horários livres — a descarga de
                  cada veículo ocupa a doca por um tempo diferente.
                  <Botao
                    tamanho="pequeno"
                    variante="secundario"
                    onClick={() => {
                      setErro(null);
                      setPasso(2);
                    }}
                  >
                    Ir para a etapa 2
                  </Botao>
                </div>
              ) : data && slots === null ? (
                <p className="text-sm text-texto-suave">Consultando a doca...</p>
              ) : null}
              {slots && slots.length > 0 ? (
                <div className="grid grid-cols-3 gap-2">
                  {slots.map((s) => {
                    const h = horaCurta(s.hora);
                    return (
                      <button
                        key={h}
                        type="button"
                        disabled={!s.disponivel}
                        onClick={() => setHora(h)}
                        aria-pressed={hora === h}
                        className={`rounded-md border px-2 py-2 text-sm tabular transition-colors ${
                          hora === h
                            ? "border-marca-600 bg-marca-600 font-bold text-white"
                            : s.disponivel
                              ? "border-borda-forte bg-superficie font-semibold text-texto hover:bg-marca-tenue"
                              : "border-borda bg-superficie-3 text-texto-fraco"
                        }`}
                      >
                        {h}
                        {!s.disponivel ? (
                          <span className="block text-[10px] uppercase">
                            {ROTULO_MOTIVO_SLOT[s.motivo ?? ""] ?? "Indisponível"}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              {restricao ? (
                <p className="mt-2 text-sm font-semibold text-atencao-texto">
                  {/* com o saldo do dia em maos, ele substitui o "ate N por dia":
                      o numero fixo fazia o fornecedor achar que o limite era so dele */}
                  {tipo?.nome}:{" "}
                  {data && restantes !== null && tipo?.limite_diario_portal
                    ? [
                        tipo.hora_portal ? `somente às ${horaCurta(tipo.hora_portal)}` : null,
                        restantes === 0
                          ? `as ${tipo.limite_diario_portal} vagas deste dia já foram preenchidas`
                          : `${restantes === 1 ? "resta 1 vaga" : `restam ${restantes} vagas`} de ${
                              tipo.limite_diario_portal
                            } neste dia`,
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : restricao}
                  .
                </p>
              ) : null}
              {slots && slots.length > 0 && slots.every((s) => !s.disponivel) ? (
                <p className="mt-2 text-sm text-texto-suave">
                  Nenhum horário livre neste dia para {tipo?.nome}. Escolha outro dia.
                </p>
              ) : null}
              <p className="mt-3 text-xs text-texto-suave">
                {interno ? "" : `Horários com ${config.antecedencia_horas} h de antecedência. `}
                Um horário pode estar
                livre para um veículo menor e lotado para um maior: a descarga ocupa a doca por
                toda a janela.
              </p>
            </div>
          </div>
        </Cartao>
      ) : null}

      {passo === 4 ? (
        <Cartao titulo="4. Revisão">
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {resumo.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">{k}</dt>
                  <dd className="text-texto first-letter:uppercase">{v}</dd>
                </div>
              ))}
            </dl>
            {interno ? null : (
              <label className="flex items-start gap-2 rounded-md border border-atencao-borda bg-atencao-tenue p-3 text-sm text-atencao-texto">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 accent-marca-600"
                  checked={aceite}
                  onChange={(e) => setAceite(e.target.checked)}
                />
                {TEXTO_ACEITE_EPI}
              </label>
            )}
          </div>
        </Cartao>
      ) : null}

      {passo === 5 && !criado ? (
        <Cartao titulo="5. Protocolo">
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <p className="text-sm text-texto-2">
              O protocolo é gerado quando você confirma o agendamento na etapa de revisão.
            </p>
            <Botao
              onClick={() => {
                setErro(null);
                setPasso(4);
              }}
            >
              Ir para a revisão
            </Botao>
          </div>
        </Cartao>
      ) : null}

      {passo === 5 && criado ? (
        <div className="flex flex-col gap-4">
          <Cartao titulo="Agendamento confirmado!">
            <div className="flex flex-col items-center gap-2 py-4 text-center">
              <p className="text-sm text-texto-2 first-letter:uppercase">
                {dataPorExtenso(criado.data)} às {criado.hora}
              </p>
              <p className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                Protocolo
              </p>
              <p className="font-mono text-3xl font-black tracking-wider text-marca-contraste">
                {criado.protocolo}
              </p>
              <p className="text-sm text-texto-2">
                Informe este protocolo na portaria. {criado.ajudantes}{" "}
                {criado.ajudantes === 1 ? "ajudante exigido" : "ajudantes exigidos"}.
              </p>
              <div className="sem-impressao mt-3 flex flex-wrap justify-center gap-2">
                <Link
                  href={`${hrefAcompanhar}?protocolo=${criado.protocolo}`}
                  className="rounded-md bg-marca-600 px-4 py-2 text-sm font-semibold text-white hover:bg-marca-700"
                >
                  Acompanhar este processo
                </Link>
                <Link
                  href={lista.href}
                  className="rounded-md border border-borda-forte bg-superficie px-4 py-2 text-sm font-semibold text-texto hover:bg-superficie-2"
                >
                  {lista.rotulo}
                </Link>
                <Botao variante="secundario" onClick={() => window.print()}>
                  🖨️ Imprimir guia de recebimento
                </Botao>
              </div>
            </div>
          </Cartao>

          {/* A guia: na tela e no papel (FOR-07) */}
          <Aviso tom="atencao">{AVISO_PONTUALIDADE}</Aviso>
          <EpiObrigatorio />
          <Cartao titulo="Ajudantes">
            <RegrasAjudantes regras={regras} />
          </Cartao>
          <Cartao titulo="Guia do visitante">
            <GuiaVisitante />
          </Cartao>
        </div>
      ) : null}

      {erro ? <Aviso tom="erro">{erro}</Aviso> : null}

      {passo < 5 ? (
        <div className="sem-impressao flex justify-between gap-2">
          <Botao
            variante="secundario"
            disabled={passo === 1 || pendente}
            onClick={() => {
              setErro(null);
              setPasso((p) => p - 1);
            }}
          >
            ← Voltar
          </Botao>
          {passo < 4 ? (
            <Botao onClick={avancar}>Continuar →</Botao>
          ) : (
            <Botao onClick={confirmar} disabled={pendente}>
              {pendente ? "Confirmando..." : "Confirmar agendamento"}
            </Botao>
          )}
        </div>
      ) : null}
    </main>
  );
}
