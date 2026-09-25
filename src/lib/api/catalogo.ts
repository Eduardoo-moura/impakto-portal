/**
 * Catalogo dos recursos expostos pela API REST, por modulo.
 *
 * Fonte unica: a tela de administracao documenta a partir daqui, e a rota so
 * atende o que estiver descrito aqui. Recurso que nao esta nesta lista nao
 * existe para a API - nada de nome de tabela vindo da URL.
 */

export interface ParametroApi {
  nome: string;
  descricao: string;
  exemplo?: string;
}

export interface RecursoApi {
  /** Ultimo segmento da rota: /api/v1/<modulo>/<recurso> */
  recurso: string;
  titulo: string;
  descricao: string;
  parametros: ParametroApi[];
}

export const RECURSOS_POR_MODULO: Record<string, RecursoApi[]> = {
  portaria: [
    {
      recurso: "acessos",
      titulo: "Acessos de veiculos e pessoas",
      descricao:
        "Registros de entrada e saida. Sem periodo informado, devolve os ultimos 7 dias.",
      parametros: [
        { nome: "de", descricao: "Data inicial (AAAA-MM-DD), no fuso da portaria", exemplo: "2026-09-01" },
        { nome: "ate", descricao: "Data final, inclusiva", exemplo: "2026-09-30" },
        { nome: "dentro", descricao: "true = so quem ainda nao registrou saida", exemplo: "true" },
        { nome: "placa", descricao: "Placa normalizada (sem espaco ou hifen)", exemplo: "GCT6604" },
        { nome: "documento", descricao: "RG ou CPF, so digitos", exemplo: "52998224725" },
        {
          nome: "fotos",
          descricao: "true = inclui a foto do motorista na entrada (URL temporaria de 10 min)",
          exemplo: "true",
        },
        { nome: "pagina", descricao: "Pagina, a partir de 1", exemplo: "1" },
        { nome: "limite", descricao: "Linhas por pagina (max. 500)", exemplo: "100" },
      ],
    },
    {
      recurso: "mercadorias",
      titulo: "Mercadorias na portaria",
      descricao: "Encomendas recebidas e sua baixa.",
      parametros: [
        { nome: "de", descricao: "Data inicial da chegada", exemplo: "2026-09-01" },
        { nome: "ate", descricao: "Data final da chegada", exemplo: "2026-09-30" },
        { nome: "pendentes", descricao: "true = so o que ainda nao foi retirado", exemplo: "true" },
        { nome: "pagina", descricao: "Pagina, a partir de 1" },
        { nome: "limite", descricao: "Linhas por pagina (max. 500)" },
      ],
    },
    {
      recurso: "resumo",
      titulo: "Resumo do dia",
      descricao:
        "Contadores para painel: entradas de hoje, quem entrou hoje e ainda nao saiu, e mercadorias pendentes.",
      parametros: [],
    },
  ],
};

export function recursosDoModulo(slug: string): RecursoApi[] {
  return RECURSOS_POR_MODULO[slug] ?? [];
}

export function moduloExpoeApi(slug: string): boolean {
  return recursosDoModulo(slug).length > 0;
}

/** Limite por chave, por minuto. Espelha o padrao de `api_chave_autenticar`. */
export const LIMITE_POR_MINUTO = 120;

export const LIMITE_LINHAS_PADRAO = 100;
export const LIMITE_LINHAS_MAXIMO = 500;

/** Validade, em segundos, da URL assinada da foto entregue pela API. */
export const VALIDADE_URL_FOTO = 600;
