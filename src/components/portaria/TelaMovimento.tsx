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
import { formatarDocumento, normalizarDocumento, normalizarPlaca } from "@/lib/portaria/mascaras";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Modal } from "@/components/ui/Modal";
import { FormularioEntrada, type Preenchimento } from "./FormularioEntrada";
import { ParecerCadastro } from "./ParecerCadastro";
import { DetalheAcesso } from "./DetalheAcesso";
import { GradeMovimento } from "./GradeMovimento";
import { GradeHistorico } from "./GradeHistorico";
import { PainelMercadorias } from "./PainelMercadorias";
import type { LinhaGrade, LinhaHistorico, MercadoriaRow } from "@/lib/tipos/database";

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
  ) => {
    if (!v && !cadastro) return;
    token.current += 1;

    const placaDoCadastro = cadastro?.placa ?? "";
    const placa = placaDoCadastro || v?.placa || "";

    setPreenchimento({
      token: token.current,
      dados: {
        documento: cadastro?.cpf || v?.documento || "",
        nome: cadastro?.nome || v?.nome || "",
        celular: cadastro?.celular || v?.celular || "",
        // busca por placa NAO reescreve a placa (ja esta digitada)
        ...(manterPlaca ? {} : { placa }),
        tipoVeiculo: cadastro?.modelo || v?.tipo_veiculo || "",
        // estes o cadastro externo nao tem: vem da visita anterior
        empresa: v?.empresa ?? "",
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
  ) => {
    if (achouLocal && cadastro) {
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

  const buscarPlaca = async (placa: string) => {
    const norm = normalizarPlaca(placa);
    if (!norm) {
      setAviso({ tom: "erro", texto: "Informe a placa para pesquisar." });
      return;
    }
    setAlvoHistorico(norm);
    void carregarHistorico(norm, null);

    // as duas fontes em paralelo: uma nao espera a outra
    const [{ data, error }, consulta] = await Promise.all([
      supabase.rpc("portaria_ultima_visita", { p_placa: norm, p_documento: null }),
      consultarSemFalhar({ placa: norm }),
    ]);

    setParecer(consulta);
    if (semCadastroEmLugarNenhum(consulta, data, error)) {
      setSemCadastro({ alvo: "placa", valor: norm });
    }
    preencher((data as UltimaVisita) ?? null, consulta.motorista, true);
    if (error && !consulta.motorista) avisarFalhaDaBusca();
    else avisarOrigem(!!data, consulta.motorista, "placa");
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

    // Foto do motorista: mesmo principio da baixa na agenda, logo abaixo. A
    // entrada ja esta gravada e continua valendo; se a foto falhar, a falha
    // aparece - senao o porteiro so descobre na proxima visita que o cadastro
    // ficou sem rosto.
    const avisos: string[] = [];
    let falhou = false;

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

        {aviso ? <Aviso tom={aviso.tom}>{aviso.texto}</Aviso> : null}

        <ParecerCadastro consulta={parecer} />

        <FormularioEntrada
          tipos={tipos}
          onSalvar={salvar}
          onBuscarPlaca={buscarPlaca}
          onBuscarDocumento={buscarDocumento}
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
