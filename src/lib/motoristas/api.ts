/**
 * Consulta ao cadastro externo de motoristas (API somente leitura).
 *
 * MINIMIZACAO E O PONTO DESTE ARQUIVO.
 *
 * A API devolve 45 campos por cadastro - endereco, RG, CNH, antecedentes
 * criminais, chassi, renavam, chave PIX, IP de aceite. A portaria precisa de
 * SETE: quem e, o documento, o telefone, a placa, o veiculo, a situacao e o
 * protocolo. Tudo o mais e descartado em `reduzir()`, na fronteira, antes de
 * qualquer coisa guardar ou renderizar. Dado sensivel que nao entra no sistema
 * nao vaza dele (LGPD, PROJETO-WEB 10).
 *
 * `pixEmpresarial.empresaFavorecida` fica de fora de proposito: na amostra real
 * ela traz nome de pessoa com CPF embutido, e nao a empresa transportadora. A
 * empresa continua sendo digitada pelo porteiro.
 *
 * A chave vive so no servidor. Sem prefixo NEXT_PUBLIC_, ela nunca e embutida
 * no pacote do navegador.
 */

export type SituacaoMotorista = "LIBERADO" | "EM_ANALISE" | "IMPEDIDO" | "DESCONHECIDA";

/** O recorte que a portaria enxerga. Nada alem disto sai deste modulo. */
export interface MotoristaCadastrado {
  protocolo: string;
  status: string;
  situacao: SituacaoMotorista;
  rotuloStatus: string;
  nome: string;
  cpf: string;
  celular: string | null;
  placa: string | null;
  /** "MARCA MODELO", so para exibir. */
  veiculo: string | null;
  /** So o modelo: e o que casa com os tipos da portaria (HR, DAILY, SPRINTER). */
  modelo: string | null;
  atualizadoEm: string | null;
}

const ROTULOS: Record<string, { rotulo: string; situacao: SituacaoMotorista }> = {
  APPROVED: { rotulo: "Aprovado", situacao: "LIBERADO" },
  HABILITADO: { rotulo: "Habilitado", situacao: "LIBERADO" },
  PENDING: { rotulo: "Pendente", situacao: "EM_ANALISE" },
  ENTREVISTA_APROVADA: { rotulo: "Entrevista aprovada", situacao: "EM_ANALISE" },
  VERIFICACAO_FICHA_CRIMINAL: {
    rotulo: "Verificacao de ficha cadastral",
    situacao: "EM_ANALISE",
  },
  SCAN_FACIAL: { rotulo: "Scan facial", situacao: "EM_ANALISE" },
  FICHA_CRIMINAL_APROVADA: { rotulo: "Ficha cadastral aprovada", situacao: "EM_ANALISE" },
  REJECTED: { rotulo: "Reprovado", situacao: "IMPEDIDO" },
  FICHA_CRIMINAL_REPROVADA: { rotulo: "Ficha cadastral reprovada", situacao: "IMPEDIDO" },
  ENTREVISTA_REPROVADA: { rotulo: "Entrevista reprovada", situacao: "IMPEDIDO" },
};

/** Cru da API - so o que lemos. O resto do payload sequer e tipado. */
interface CadastroCru {
  protocolo?: string;
  status?: string;
  motorista?: { nomeCompleto?: string; cpf?: string; celular1?: string | null };
  veiculo?: { placa?: string | null; marca?: string | null; modelo?: string | null };
  atualizadoEm?: string;
}

const so = (v: string | null | undefined) => (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

function reduzir(cru: CadastroCru): MotoristaCadastrado {
  const status = (cru.status ?? "").toUpperCase();
  const mapa = ROTULOS[status] ?? { rotulo: status || "Desconhecido", situacao: "DESCONHECIDA" as const };
  const marcaModelo = [cru.veiculo?.marca, cru.veiculo?.modelo]
    .filter(Boolean)
    .join(" ")
    .toUpperCase();

  return {
    protocolo: cru.protocolo ?? "",
    status,
    situacao: mapa.situacao,
    rotuloStatus: mapa.rotulo,
    nome: (cru.motorista?.nomeCompleto ?? "").toUpperCase(),
    cpf: cru.motorista?.cpf ?? "",
    celular: cru.motorista?.celular1 ?? null,
    placa: cru.veiculo?.placa ? cru.veiculo.placa.toUpperCase() : null,
    veiculo: marcaModelo || null,
    modelo: cru.veiculo?.modelo ? cru.veiculo.modelo.toUpperCase() : null,
    atualizadoEm: cru.atualizadoEm ?? null,
  };
}

const TAMANHO_PAGINA = 100;
const MAX_PAGINAS = 30; // teto de seguranca: 3.000 cadastros
const SEGUNDOS_CACHE = 300;

function configurada(): { url: string; chave: string } | null {
  const url = process.env.MOTORISTAS_API_URL;
  const chave = process.env.MOTORISTAS_API_KEY;
  return url && chave ? { url: url.replace(/\/$/, ""), chave } : null;
}

/**
 * A API nao oferece busca por CPF nem por placa - so listagem paginada. Com
 * ~150 cadastros isso e duas requisicoes, entao trazemos tudo e indexamos aqui.
 * O cache de 5 minutos do `fetch` do Next evita repetir isso a cada consulta do
 * porteiro; se a base crescer muito, o certo passa a ser pedir um endpoint de
 * busca ao time que mantem a API.
 */
async function listarTudo(): Promise<{ lista: MotoristaCadastrado[]; falhou: boolean }> {
  const cfg = configurada();
  if (!cfg) return { lista: [], falhou: true };

  const lista: MotoristaCadastrado[] = [];
  let falhou = false;

  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const resposta = await fetch(
      `${cfg.url}/motoristas?page=${pagina}&pageSize=${TAMANHO_PAGINA}`,
      {
        headers: { Authorization: `Bearer ${cfg.chave}` },
        next: { revalidate: SEGUNDOS_CACHE, tags: ["motoristas-externos"] },
      },
    );

    if (!resposta.ok) {
      // Falha aqui NAO derruba a portaria: o porteiro registra a entrada do
      // mesmo jeito, so fica sem o parecer do cadastro. 401 costuma ser chave
      // revogada; 429, limite por minuto estourado.
      console.warn("[motoristas] API respondeu", resposta.status);
      falhou = true;
      break;
    }

    const json = (await resposta.json()) as {
      data?: CadastroCru[];
      pagination?: { totalPages?: number };
    };

    for (const cru of json.data ?? []) lista.push(reduzir(cru));

    if (pagina >= (json.pagination?.totalPages ?? 1)) break;
  }

  return { lista, falhou };
}

export type MotivoIndisponivel =
  | "ok"
  | "nao_configurada"
  | "nao_autorizada"
  | "limite_excedido"
  | "erro";

export interface SaudeCadastro {
  disponivel: boolean;
  motivo: MotivoIndisponivel;
  status: number | null;
  verificadoEm: string;
}

/**
 * Sonda barata de disponibilidade, para o indicador da tela.
 *
 * `pageSize=1` porque o conteudo nao interessa - so a resposta. E `no-store`
 * de proposito: um indicador que le cache mente sobre o presente, que e
 * justamente o que ele existe para mostrar.
 */
export async function verificarDisponibilidade(): Promise<SaudeCadastro> {
  const agora = new Date().toISOString();
  const cfg = configurada();

  if (!cfg) {
    return { disponivel: false, motivo: "nao_configurada", status: null, verificadoEm: agora };
  }

  try {
    const resposta = await fetch(`${cfg.url}/motoristas?page=1&pageSize=1`, {
      headers: { Authorization: `Bearer ${cfg.chave}` },
      cache: "no-store",
    });

    if (resposta.ok) {
      return { disponivel: true, motivo: "ok", status: resposta.status, verificadoEm: agora };
    }

    const motivo: MotivoIndisponivel =
      resposta.status === 401 || resposta.status === 403
        ? "nao_autorizada"
        : resposta.status === 429
          ? "limite_excedido"
          : "erro";

    return { disponivel: false, motivo, status: resposta.status, verificadoEm: agora };
  } catch {
    // rede da guarita fora do ar, DNS, timeout
    return { disponivel: false, motivo: "erro", status: null, verificadoEm: agora };
  }
}

/**
 * O cadastro sem o veredito.
 *
 * "Aprovado" e "reprovado" dizem por que a empresa aceitou ou recusou aquele
 * motorista - triagem criminal, entrevista, ficha cadastral. Isso e informacao
 * de quem responde pelo cadastro, nao de quem abre o portao: o porteiro segue
 * vendo o nome, o veiculo e a placa para conferir e preencher a entrada, e o
 * parecer so vai para o administrador (ver `consultarMotorista`).
 *
 * Os tres campos do parecer sao opcionais no tipo justamente para que a tela
 * tenha de tratar a ausencia deles - e nao para que ela confie que virao.
 */
export type MotoristaVisivel = Omit<
  MotoristaCadastrado,
  "status" | "situacao" | "rotuloStatus"
> &
  Partial<Pick<MotoristaCadastrado, "status" | "situacao" | "rotuloStatus">>;

/** Lista branca: o que sai daqui e o que esta escrito, nao "tudo menos". */
export function semParecer(m: MotoristaCadastrado): MotoristaVisivel {
  return {
    protocolo: m.protocolo,
    nome: m.nome,
    cpf: m.cpf,
    celular: m.celular,
    placa: m.placa,
    veiculo: m.veiculo,
    modelo: m.modelo,
    atualizadoEm: m.atualizadoEm,
  };
}

/** O que a acao do servidor devolve para a tela - com ou sem o parecer. */
export interface ConsultaMotorista {
  /** Achado por documento, por placa, ou nada. */
  motorista: MotoristaVisivel | null;
  /** true quando a API nao esta configurada ou nao respondeu. */
  indisponivel: boolean;
}

/** Resultado interno, ainda com o parecer. Nao atravessa a fronteira assim. */
export interface ConsultaCompleta {
  motorista: MotoristaCadastrado | null;
  indisponivel: boolean;
}

/** Procura por documento e, se nao achar, por placa. */
export async function consultarCadastroExterno({
  documento,
  placa,
}: {
  documento?: string | null;
  placa?: string | null;
}): Promise<ConsultaCompleta> {
  if (!configurada()) return { motorista: null, indisponivel: true };

  const doc = so(documento);
  const pl = so(placa);
  if (!doc && !pl) return { motorista: null, indisponivel: false };

  try {
    // "nao encontrado" e "nao consegui perguntar" sao coisas diferentes, e o
    // porteiro precisa saber qual das duas esta vendo
    const { lista, falhou } = await listarTudo();
    if (falhou) return { motorista: null, indisponivel: true };

    const porDocumento = doc ? lista.find((m) => so(m.cpf) === doc) : undefined;
    if (porDocumento) return { motorista: porDocumento, indisponivel: false };

    const porPlaca = pl ? lista.find((m) => so(m.placa) === pl) : undefined;
    return { motorista: porPlaca ?? null, indisponivel: false };
  } catch (erro) {
    console.warn("[motoristas] consulta falhou", erro);
    return { motorista: null, indisponivel: true };
  }
}
