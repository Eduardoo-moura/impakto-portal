"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/client";
import {
  excluirAcesso,
  registrarEntrada,
  registrarSaida,
  type DadosEntrada,
} from "@/lib/portaria/acoes";
import { marcarChegada } from "@/lib/agendamento/acoes";
import { consultarMotorista } from "@/lib/motoristas/acoes";
import { enviarFotoMotorista, type FotoEscolhida } from "@/lib/portaria/fotoMotorista";
import type { ConsultaMotorista, MotoristaVisivel } from "@/lib/motoristas/api";
import { DIAS_PENDENCIA_NA_GRADE, FUSO_PORTARIA } from "@/lib/portaria/constantes";
import {
  aplicarMascaraCelular,
  formatarDocumento,
  normalizarDocumento,
  normalizarPlaca,
  normalizarTexto,
  placaCompleta,
} from "@/lib/portaria/mascaras";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Modal } from "@/components/ui/Modal";
import { FormularioEntrada, type EstadoEntrada, type Preenchimento } from "./FormularioEntrada";
import { ParecerCadastro } from "./ParecerCadastro";
import { DetalheAcesso } from "./DetalheAcesso";
import { GradeMovimento } from "./GradeMovimento";
import { GradeHistorico } from "./GradeHistorico";
import { PainelMercadorias } from "./PainelMercadorias";
import { hojeNoFuso } from "@/lib/portaria/datas";
import { MOTIVO_NAO_COMPARECEU } from "@/lib/recebimento/constantes";
import { horaCurta } from "@/lib/recebimento/regras";
import type {
  LinhaGrade,
  LinhaHistorico,
  MercadoriaRow,
  RecebimentoAgendamentoRow,
} from "@/lib/tipos/database";

interface UltimaVisita {
  documento?: string;
  nome?: string;
  celular?: string;
  placa?: string;
  tipo_veiculo?: string;
  empresa?: string;
  prestador?: boolean | null;
  agregado?: boolean | null;
  acompanhantes?: { documento: string | null; nome: string }[];
}

type EntregaFornecedor = Pick<
  RecebimentoAgendamentoRow,
  | "fornecedor_nome"
  | "motorista_nome"
  | "motorista_telefone"
  | "veiculo"
  | "hora"
  | "status"
  | "placa"
>;

/** Nome comparavel: maiusculas, sem acento e sem espaco sobrando. */
const semAcento = (texto: string | null | undefined) =>
  normalizarTexto(texto).normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * O que o fornecedor informou no agendamento, no formato do formulario. Sem
 * CPF (o portal nao pede) e sem ajudantes (so a quantidade). A empresa e o
 * fornecedor: e o que identifica a entrega na grade da portaria.
 */
function dadosDaEntrega(e: EntregaFornecedor): Partial<EstadoEntrada> {
  const dados: Partial<EstadoEntrada> = {
    nome: normalizarTexto(e.motorista_nome),
    celular: aplicarMascaraCelular(e.motorista_telefone),
    tipoVeiculo: normalizarTexto(e.veiculo),
    empresa: normalizarTexto(e.fornecedor_nome),
  };
  return Object.fromEntries(Object.entries(dados).filter(([, v]) => v)) as Partial<EstadoEntrada>;
}

const simNao = (v: boolean | null | undefined): "SIM" | "NAO" | "" =>
  v === true ? "SIM" : v === false ? "NAO" : "";

/** Visita vinda da agenda, para abrir a entrada ja preenchida. */
export interface VisitaAgendada {
  id: number;
  nome: string;
  documento: string;
  celular: string;
  empresa: string;
  anfitriao: string | null;
}

/**
 * Tela principal da portaria. Equivale ao Frm_Veiculo: entrada, busca, saida,
 * grade do dia, historico e o painel de mercadorias.
 *
 * A grade se atualiza por push (Supabase Realtime). O desktop recarregava tudo
 * a cada 5 s com varredura completa da tabela - nao replicar (PROJETO-WEB 10).
 */
export function TelaMovimento({
  gradeInicial,
  mercadoriasIniciais,
  tipos,
  visitaAgendada = null,
  ehAdmin = false,
}: {
  gradeInicial: LinhaGrade[];
  mercadoriasIniciais: MercadoriaRow[];
  tipos: string[];
  visitaAgendada?: VisitaAgendada | null;
  /** Administrador do departamento ou da plataforma: pode excluir registros. */
  ehAdmin?: boolean;
}) {
  const supabase = supabaseNavegador();
  const router = useRouter();

  const [grade, setGrade] = useState(gradeInicial);
  const [mercadorias, setMercadorias] = useState(mercadoriasIniciais);
  const [atualizando, setAtualizando] = useState(false);

  const [historico, setHistorico] = useState<LinhaHistorico[]>([]);
  const [alvoHistorico, setAlvoHistorico] = useState<string | null>(null);
  const [carregandoHistorico, setCarregandoHistorico] = useState(false);

  const [preenchimento, setPreenchimento] = useState<Preenchimento | null>(
    visitaAgendada
      ? {
          token: 1,
          dados: {
            nome: visitaAgendada.nome,
            documento: visitaAgendada.documento,
            celular: visitaAgendada.celular,
            empresa: visitaAgendada.empresa,
            acompanhantes: [{ documento: "", nome: "" }],
          },
        }
      : null,
  );
  const [aviso, setAviso] = useState<{ tom: "info" | "erro" | "sucesso"; texto: string } | null>(
    null,
  );
  const token = useRef(visitaAgendada ? 1 : 0);
  /** Parecer do cadastro externo de motoristas para a busca em tela. */
  const [parecer, setParecer] = useState<ConsultaMotorista | null>(null);
  /** Entrega de fornecedor de hoje que bate com a placa pesquisada. */
  const [entrega, setEntrega] = useState<EntregaFornecedor | null>(null);
  /** Registro aberto no painel lateral (clique na linha da grade). */
  const [detalheId, setDetalheId] = useState<number | null>(null);
  /** Busca que nao achou o motorista no cadastro externo: abre o pop-up. */
  const [semCadastro, setSemCadastro] = useState<{
    alvo: "placa" | "documento";
    valor: string;
  } | null>(null);

  // ---------------------------------------------------------------- leituras
  // A grade recarrega por tres caminhos (push, gravacao e timer) que podem se
  // cruzar. So a leitura mais recente escreve: senao uma resposta atrasada,
  // pedida antes da entrada ser gravada, apagaria a linha nova da tela.
  const ultimaLeituraGrade = useRef(0);

  const recarregarGrade = useCallback(async () => {
    const leitura = ++ultimaLeituraGrade.current;
    setAtualizando(true);
    try {
      const { data, error } = await supabase.rpc("portaria_grade", {
        p_dias: DIAS_PENDENCIA_NA_GRADE,
        p_fuso: FUSO_PORTARIA,
      });
      if (leitura === ultimaLeituraGrade.current && !error && data) {
        setGrade(data as LinhaGrade[]);
      }
    } finally {
      if (leitura === ultimaLeituraGrade.current) setAtualizando(false);
    }
  }, [supabase]);

  const recarregarMercadorias = useCallback(async () => {
    const { data } = await supabase
      .from("portaria_mercadoria")
      .select("*")
      .is("entregue_em", null)
      .order("chegada_em", { ascending: false })
      .limit(200);
    if (data) setMercadorias(data as MercadoriaRow[]);
  }, [supabase]);

  // ---------------------------------------------------- push em vez de timer
  useEffect(() => {
    const canal = supabase
      .channel("portaria-movimento")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "portaria_acesso" },
        () => void recarregarGrade(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "portaria_mercadoria" },
        () => void recarregarMercadorias(),
      )
      .subscribe();

    // Rede da guarita pode cair. Rede de seguranca folgada, so para o caso de
    // o canal morrer sem avisar - nao e o mecanismo principal.
    const intervalo = window.setInterval(() => void recarregarGrade(), 120_000);

    return () => {
      window.clearInterval(intervalo);
      void supabase.removeChannel(canal);
    };
  }, [supabase, recarregarGrade, recarregarMercadorias]);

  // ------------------------------------------------------------------ buscas
  const carregarHistorico = useCallback(
    async (placa: string | null, documento: string | null) => {
      setCarregandoHistorico(true);
      const { data } = await supabase.rpc("portaria_historico", {
        p_placa: placa,
        p_documento: documento,
        p_limite: 50,
      });
      setHistorico((data ?? []) as LinhaHistorico[]);
      setCarregandoHistorico(false);
    },
    [supabase],
  );

  /**
   * Preenche a tela juntando as duas fontes.
   *
   * A ultima visita e a base: so ela tem empresa, prestador, agregado e
   * ajudantes. Por cima entra o cadastro externo nos campos que sao dele por
   * origem - nome, CPF, celular, placa e modelo saem do documento oficial, e
   * nao do que alguem digitou no portao meses atras.
   *
   * Do veiculo aproveitamos o MODELO, nao "marca modelo": os tipos da portaria
   * sao modelos (HR, DAILY, DUCATO, SPRINTER), e concatenar a marca criaria um
   * tipo novo para cada montadora.
   */
  const preencher = (
    v: UltimaVisita | null,
    cadastro: MotoristaVisivel | null,
    manterPlaca: boolean,
    entregaDoDia: EntregaFornecedor | null = null,
  ) => {
    if (!v && !cadastro && !entregaDoDia) return;
    token.current += 1;

    const placaDoCadastro = cadastro?.placa ?? "";
    const placa = placaDoCadastro || v?.placa || "";

    // Entrega de fornecedor de hoje: o motorista que ele informou e quem vem
    // agora, e passa na frente do que a placa trouxe de outras visitas. O
    // portal nao pede CPF; o documento so vem do cadastro ou do historico se
    // for a mesma pessoa - CPF de outro motorista gravaria a entrada errada.
    const motorista = normalizarTexto(entregaDoDia?.motorista_nome);
    const mesmoMotorista = (nome: string | null | undefined) =>
      !motorista || semAcento(nome) === semAcento(motorista);
    const documento = mesmoMotorista(cadastro?.nome)
      ? cadastro?.cpf || (mesmoMotorista(v?.nome) ? v?.documento : "") || ""
      : mesmoMotorista(v?.nome)
        ? v?.documento || ""
        : "";

    setPreenchimento({
      token: token.current,
      dados: {
        documento,
        nome: motorista || cadastro?.nome || v?.nome || "",
        celular:
          aplicarMascaraCelular(entregaDoDia?.motorista_telefone) ||
          (mesmoMotorista(cadastro?.nome) ? cadastro?.celular : "") ||
          (mesmoMotorista(v?.nome) ? v?.celular : "") ||
          "",
        // busca por placa NAO reescreve a placa (ja esta digitada)
        ...(manterPlaca ? {} : { placa }),
        tipoVeiculo:
          cadastro?.modelo || v?.tipo_veiculo || normalizarTexto(entregaDoDia?.veiculo) || "",
        // estes o cadastro externo nao tem: vem da entrega ou da visita anterior
        empresa: normalizarTexto(entregaDoDia?.fornecedor_nome) || v?.empresa || "",
        prestador: simNao(v?.prestador),
        agregado: simNao(v?.agregado),
        acompanhantes:
          v?.acompanhantes && v.acompanhantes.length > 0
            ? v.acompanhantes.map((a) => ({ documento: a.documento ?? "", nome: a.nome ?? "" }))
            : [{ documento: "", nome: "" }],
      },
    });
  };

  /** Mensagem que diz de ONDE vieram os dados que apareceram na tela. */
  const avisarOrigem = (
    achouLocal: boolean,
    cadastro: MotoristaVisivel | null,
    alvo: "placa" | "documento",
    deFornecedor = false,
  ) => {
    // a faixa da entrega de fornecedor ja explica a tela; "placa nao
    // encontrada" ao lado dos campos preenchidos so confundiria
    if (deFornecedor && !achouLocal && !cadastro) {
      setAviso(null);
    } else if (achouLocal && cadastro) {
      setAviso({
        tom: "sucesso",
        texto: "Visita anterior e cadastro de motorista encontrados — campos preenchidos.",
      });
    } else if (cadastro) {
      setAviso({
        tom: "sucesso",
        texto: `${cadastro.nome} encontrado no cadastro de motoristas — campos preenchidos.`,
      });
    } else if (achouLocal) {
      setAviso({ tom: "sucesso", texto: "Registro encontrado — dados pre-preenchidos." });
    } else {
      setAviso({
        tom: "info",
        texto:
          alvo === "placa"
            ? "Placa nao encontrada. Primeira visita deste veiculo."
            : "Documento nao encontrado. Primeira visita desta pessoa.",
      });
    }
  };

  /**
   * A consulta ao cadastro externo nao pode derrubar a busca local: se a acao
   * do servidor falhar (rede, deploy novo com a aba antiga aberta), vale como
   * cadastro indisponivel e a ultima visita preenche a tela do mesmo jeito.
   */
  const consultarSemFalhar = (dados: { placa?: string; documento?: string }) =>
    consultarMotorista(dados).catch(
      (): ConsultaMotorista => ({ motorista: null, indisponivel: true }),
    );

  /**
   * Pop-up "Motorista sem cadastro" so quando as DUAS fontes responderam que
   * nao conhecem o motorista: a API externa e o historico da portaria. Quem ja
   * passou pelo portao tem cadastro no sistema, mesmo fora da API. Fonte que
   * falhou (API fora do ar, erro no banco) nao conta como "nao tem".
   */
  const semCadastroEmLugarNenhum = (
    consulta: ConsultaMotorista,
    visita: unknown,
    erroBanco: unknown,
  ) => !consulta.indisponivel && !consulta.motorista && !erroBanco && !visita;

  /** Erro do banco NAO e "nao encontrado" - dizer isso manda cadastrar de novo. */
  const avisarFalhaDaBusca = () =>
    setAviso({
      tom: "erro",
      texto: "Nao foi possivel consultar o historico agora. Tente de novo em instantes.",
    });

  /**
   * Entrega de fornecedor de hoje com esta placa, no Recebimento. Informa o
   * porteiro e preenche a entrada; o check-in em si e o gatilho da 0028, na
   * hora de salvar. A placa do agendamento pode estar com mascara, por isso a
   * comparacao e feita aqui, normalizada, sobre as poucas entregas do dia.
   * Falha vale como "nao tem".
   */
  const buscarEntregaFornecedor = useCallback(
    async (norm: string): Promise<EntregaFornecedor | null> => {
      try {
        const { data } = await supabase
          .from("recebimento_agendamento")
          .select(
            "fornecedor_nome, motorista_nome, motorista_telefone, veiculo, hora, status, placa",
          )
          .eq("data", hojeNoFuso())
          .or(
            `status.in.(AGENDADO,PATIO,DESCARGA),and(status.eq.CANCELADO,motivo_cancelamento.eq."${MOTIVO_NAO_COMPARECEU}")`,
          )
          .not("placa", "is", null)
          .order("hora")
          .limit(500);
        const daPlaca = (data ?? []).filter((a) => normalizarPlaca(a.placa) === norm);
        // como no gatilho: o agendamento ativo antes do "nao compareceu"
        return daPlaca.find((a) => a.status !== "CANCELADO") ?? daPlaca[0] ?? null;
      } catch {
        return null;
      }
    },
    [supabase],
  );

  // Placa completa no formulario -> consulta o Recebimento; incompleta ou
  // vazia (inclusive depois de salvar) tira o aviso. So a resposta da ultima
  // placa escreve, como na grade. Achou: preenche so os campos vazios com o
  // que o fornecedor informou - o Enter (buscarPlaca) e que junta tudo.
  const ultimaPlacaConsultada = useRef("");
  const aoAlterarPlaca = useCallback(
    async (placa: string) => {
      const norm = placaCompleta(placa) ? normalizarPlaca(placa) : "";
      if (norm === ultimaPlacaConsultada.current) return;
      ultimaPlacaConsultada.current = norm;
      if (!norm) {
        setEntrega(null);
        return;
      }
      const achada = await buscarEntregaFornecedor(norm);
      if (ultimaPlacaConsultada.current !== norm) return;
      setEntrega(achada);
      if (achada) {
        token.current += 1;
        setPreenchimento({ token: token.current, soVazios: true, dados: dadosDaEntrega(achada) });
      }
    },
    [buscarEntregaFornecedor],
  );

  const buscarPlaca = async (placa: string) => {
    const norm = normalizarPlaca(placa);
    if (!norm) {
      setAviso({ tom: "erro", texto: "Informe a placa para pesquisar." });
      return;
    }
    setAlvoHistorico(norm);
    void carregarHistorico(norm, null);

    // as fontes em paralelo: uma nao espera a outra. A entrega de fornecedor
    // e consultada de novo: o Enter pode vir antes da resposta de aoAlterarPlaca
    ultimaPlacaConsultada.current = placaCompleta(norm) ? norm : "";
    const [{ data, error }, consulta, entregaDoDia] = await Promise.all([
      supabase.rpc("portaria_ultima_visita", { p_placa: norm, p_documento: null }),
      consultarSemFalhar({ placa: norm }),
      placaCompleta(norm) ? buscarEntregaFornecedor(norm) : Promise.resolve(null),
    ]);

    setEntrega(entregaDoDia);
    setParecer(consulta);
    if (semCadastroEmLugarNenhum(consulta, data, error)) {
      setSemCadastro({ alvo: "placa", valor: norm });
    }
    preencher((data as UltimaVisita) ?? null, consulta.motorista, true, entregaDoDia);
    if (error && !consulta.motorista && !entregaDoDia) avisarFalhaDaBusca();
    else avisarOrigem(!!data, consulta.motorista, "placa", !!entregaDoDia);
  };

  const buscarDocumento = async (documento: string) => {
    const norm = normalizarDocumento(documento);
    if (!norm) {
      setAviso({ tom: "erro", texto: "Informe o CPF para pesquisar." });
      return;
    }
    setAlvoHistorico(norm);
    void carregarHistorico(null, norm);

    // busca normalizada: corrige o comportamento do desktop, que comparava o
    // texto exato e nao achava os documentos gravados com pontuacao (4.4)
    const [{ data, error }, consulta] = await Promise.all([
      supabase.rpc("portaria_ultima_visita", { p_placa: null, p_documento: norm }),
      consultarSemFalhar({ documento: norm }),
    ]);

    setParecer(consulta);
    if (semCadastroEmLugarNenhum(consulta, data, error)) {
      setSemCadastro({ alvo: "documento", valor: norm });
    }
    preencher((data as UltimaVisita) ?? null, consulta.motorista, false);
    if (error && !consulta.motorista) avisarFalhaDaBusca();
    else avisarOrigem(!!data, consulta.motorista, "documento");
  };

  // ---------------------------------------------------------------- escritas
  const salvar = async (dados: DadosEntrada, foto: FotoEscolhida | null) => {
    const r = await registrarEntrada(dados);
    if (!r.ok) return { ok: false, erro: r.erro };

    // A entrada ja esta no banco: a grade atualiza agora, sem esperar a foto
    // subir nem a baixa na agenda - o porteiro precisa ver a linha nova na hora.
    const gradeAtualizada = recarregarGrade();

    setAlvoHistorico(null);
    setHistorico([]);
    setParecer(null);
    // a entrada gravada ja fez o check-in; a faixa e o protocolo vao no aviso
    setEntrega(null);
    ultimaPlacaConsultada.current = "";

    // Foto do motorista: mesmo principio da baixa na agenda, logo abaixo. A
    // entrada ja esta gravada e continua valendo; se a foto falhar, a falha
    // aparece - senao o porteiro so descobre na proxima visita que o cadastro
    // ficou sem rosto.
    const avisos: string[] = [];
    let falhou = false;

    // a placa casou com uma entrega de hoje: o banco ja fez o check-in
    if (r.dados?.recebimento) {
      avisos.push(
        `Check-in feito no Recebimento: ${r.dados.recebimento.protocolo} (${r.dados.recebimento.fornecedor}) está aguardando no pátio.`,
      );
    }

    if (foto) {
      const envio =
        r.dados?.pessoaId != null
          ? await enviarFotoMotorista({
              pessoaId: r.dados.pessoaId,
              acessoId: r.dados.id,
              foto,
            })
          : { ok: false, erro: "o cadastro da pessoa nao foi localizado" };

      if (!envio.ok) {
        falhou = true;
        avisos.push(
          `A entrada foi registrada, mas a foto do motorista nao foi salva: ${envio.erro ?? "motivo desconhecido"}. ` +
            "Tire a foto de novo na proxima entrada.",
        );
      }
    }

    // Veio da agenda: a mesma gravacao que cria o acesso da baixa na visita e
    // amarra os dois registros. Se a baixa falhar, a entrada continua valendo -
    // a agenda e apoio, nao pode derrubar o registro do portao. Mas a falha
    // PRECISA aparecer: baixa que falha calada deixa a visita eternamente
    // "aguardando" e ninguem descobre ate alguem estranhar a agenda.
    if (visitaAgendada) {
      const baixa = await marcarChegada(visitaAgendada.id, r.dados?.id);

      if (baixa.ok || baixa.jaRegistrado) {
        avisos.unshift(`Entrada registrada e baixa dada na agenda de ${visitaAgendada.nome}.`);
      } else {
        falhou = true;
        avisos.unshift(
          `A entrada foi registrada, mas a baixa na agenda falhou: ${baixa.erro ?? "motivo desconhecido"}. ` +
            "Va em Agenda e use SO CHEGADA para dar baixa nesta visita.",
        );
      }

      // solta o ?agendamento= da URL: sem isso, a proxima entrada digitada
      // nesta mesma tela tentaria dar baixa na visita de novo
      router.replace("/portaria");
    }

    setAviso(
      avisos.length > 0 ? { tom: falhou ? "erro" : "sucesso", texto: avisos.join(" ") } : null,
    );

    await gradeAtualizada;
    return { ok: true, erro: undefined };
  };

  const darSaida = async (
    id: number,
    forcar: boolean,
    ajuste?: { saidaEm?: string; motivo?: string },
  ) => {
    const r = await registrarSaida(id, forcar, ajuste);
    if (r.ok) await recarregarGrade();
    return { ok: r.ok, conflito: r.conflito, erro: r.erro };
  };

  return (
    // Painel lateral aberto: a tela nao fica escondida atras dele, mas tambem
    // A tela usa a largura toda do monitor, com ou sem painel aberto: sobra na
    // direita e coluna a menos na grade, que e onde o porteiro passa o dia.
    // Com o painel aberto, o unico espaco que ela perde e o do proprio painel -
    // so a partir de `lg`, onde ele nao e modal; em tela estreita ele cobre.
    <main
      className={`grid w-full grid-cols-1 gap-4 p-4 transition-[padding] duration-200 xl:grid-cols-[minmax(420px,560px)_1fr] ${
        detalheId !== null ? "lg:pr-[26rem]" : ""
      }`}
    >
      <div className="flex flex-col gap-4">
        {visitaAgendada ? (
          <Aviso tom="atencao">
            <strong>Visita agendada: {visitaAgendada.nome}</strong>
            {visitaAgendada.anfitriao ? ` — vai falar com ${visitaAgendada.anfitriao}` : null}.
            <br />
            Confira os dados e clique em <strong>SALVAR ENTRADA</strong>. A baixa na agenda só
            acontece quando a entrada for gravada.
          </Aviso>
        ) : null}

        {entrega ? <AvisoEntregaFornecedor entrega={entrega} /> : null}

        {aviso ? <Aviso tom={aviso.tom}>{aviso.texto}</Aviso> : null}

        <ParecerCadastro consulta={parecer} />

        <FormularioEntrada
          tipos={tipos}
          onSalvar={salvar}
          onBuscarPlaca={buscarPlaca}
          onBuscarDocumento={buscarDocumento}
          onPlacaAlterada={aoAlterarPlaca}
          preenchimento={preenchimento}
        />

        <PainelMercadorias pendentes={mercadorias} />
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <GradeMovimento
          linhas={grade}
          atualizando={atualizando}
          onAtualizar={() => void recarregarGrade()}
          onSaida={darSaida}
          onAbrirDetalhe={(linha) => setDetalheId(linha.id)}
          onSelecionarHistorico={(linha) => {
            const placa = normalizarPlaca(linha.placa);
            const doc = normalizarDocumento(linha.documento);
            setAlvoHistorico(placa || doc);
            void carregarHistorico(placa || null, placa ? null : doc);
          }}
        />

        <GradeHistorico
          alvo={alvoHistorico}
          linhas={historico}
          carregando={carregandoHistorico}
        />
      </div>

      {/* Avisa, nunca impede (PROJETO-WEB 4.2): o OK fecha e a entrada segue. */}
      <Modal
        aberto={semCadastro !== null}
        titulo="Motorista sem cadastro"
        onFechar={() => setSemCadastro(null)}
        largura="max-w-md"
        rodape={<Botao onClick={() => setSemCadastro(null)}>OK</Botao>}
      >
        <div className="flex flex-col gap-2 text-sm text-texto">
          <p className="font-bold text-atencao-texto">
            {semCadastro?.alvo === "placa"
              ? `Nenhum motorista cadastrado com a placa ${semCadastro.valor}.`
              : `O CPF ${formatarDocumento(semCadastro?.valor)} nao tem cadastro de motorista.`}
          </p>
          <p className="text-texto-2">
            Nao ha visita anterior na portaria nem cadastro na API de motoristas. Confira o
            documento com o motorista. A entrada pode ser registrada normalmente — a
            decisao de liberar e de quem esta no portao.
          </p>
        </div>
      </Modal>

      <DetalheAcesso
        acessoId={detalheId}
        onFechar={() => setDetalheId(null)}
        onSaida={async (id, ajuste) => {
          const r = await darSaida(id, false, ajuste);
          if (r.ok) setDetalheId(null);
          return { ok: r.ok, erro: r.erro };
        }}
        onExcluir={
          ehAdmin
            ? async (id, motivo) => {
                const r = await excluirAcesso(id, motivo);
                if (r.ok) {
                  setDetalheId(null);
                  await recarregarGrade();
                }
                return r;
              }
            : undefined
        }
      />
    </main>
  );
}

/** Faixa da busca por placa: so o essencial para o porteiro, num relance. */
function AvisoEntregaFornecedor({ entrega: e }: { entrega: EntregaFornecedor }) {
  return (
    <Aviso tom="atencao">
      <strong>Entrega de fornecedor agendada</strong> — hoje às {horaCurta(e.hora)} (
      {e.fornecedor_nome}).
    </Aviso>
  );
}
