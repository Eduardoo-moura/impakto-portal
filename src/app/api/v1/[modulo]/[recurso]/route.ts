import { NextResponse, type NextRequest } from "next/server";
import { autenticarChave, RESPOSTAS_DE_FALHA } from "@/lib/api/chave";
import {
  LIMITE_LINHAS_MAXIMO,
  LIMITE_LINHAS_PADRAO,
  recursosDoModulo,
  VALIDADE_URL_FOTO,
} from "@/lib/api/catalogo";
import { supabaseAdmin } from "@/lib/supabase/server";
import { BUCKET_FOTOS, FUSO_PORTARIA } from "@/lib/portaria/constantes";
import { fimExclusivo, hojeNoFuso, inicioDoDia, somarDias } from "@/lib/portaria/datas";
import { normalizarDocumento, normalizarPlaca } from "@/lib/portaria/mascaras";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COLUNAS_ACESSO =
  "id, entrada_em, saida_em, nome_snapshot, documento_snapshot, celular_snapshot," +
  " placa_snapshot, tipo_veiculo_snapshot, empresa_snapshot, prestador, agregado," +
  " usuario_entrada_login, usuario_saida_login, origem," +
  " acompanhantes:portaria_acesso_acompanhante(nome_snapshot, documento_snapshot, ordem)";

const COLUNAS_MERCADORIA =
  "id, chegada_em, destinatario, empresa_snapshot, entregador, recebedor," +
  " entregue_em, retirado_por, usuario_registro_login, usuario_entrega_login";

function paginacao(url: URL) {
  const pagina = Math.max(Number(url.searchParams.get("pagina")) || 1, 1);
  const limite = Math.min(
    Math.max(Number(url.searchParams.get("limite")) || LIMITE_LINHAS_PADRAO, 1),
    LIMITE_LINHAS_MAXIMO,
  );
  return { pagina, limite, de: (pagina - 1) * limite, ate: pagina * limite - 1 };
}

/** Sem periodo informado, os ultimos 7 dias - nao a base inteira. */
function periodo(url: URL) {
  const ate = url.searchParams.get("ate") || hojeNoFuso();
  const de = url.searchParams.get("de") || somarDias(ate, -6);
  return { de, ate };
}

interface FotoDaApi {
  url: string | null;
  expira_em: string;
  tirada_em: string;
  largura: number | null;
  altura: number | null;
}

/**
 * Foto do motorista em cada acesso: a que valia na entrada (`pessoa_foto_id`),
 * nao a vigente hoje - o acesso e registro historico, como os `_snapshot`.
 *
 * Duas consultas simples em vez de embed, pelo mesmo motivo de
 * `buscarFotoVigente`: o PostgREST enxerga mais de um caminho entre acesso,
 * pessoa e foto. As URLs saem num lote so, nao uma ida ao Storage por linha.
 */
async function anexarFotos(
  supabase: ReturnType<typeof supabaseAdmin>,
  linhas: Record<string, unknown>[],
): Promise<Record<string, unknown>[]> {
  const ids = [
    ...new Set(linhas.map((l) => l.pessoa_foto_id).filter((id): id is number => id != null)),
  ];

  const fotos = new Map<number, FotoDaApi>();
  if (ids.length > 0) {
    const { data, error } = await supabase
      .from("portaria_pessoa_foto")
      .select("id, caminho, criado_em, largura, altura")
      .in("id", ids);
    if (error) throw error;

    const registros = data ?? [];
    const { data: assinadas, error: erroAssinatura } = await supabase.storage
      .from(BUCKET_FOTOS)
      .createSignedUrls(
        registros.map((f) => f.caminho),
        VALIDADE_URL_FOTO,
      );
    if (erroAssinatura) throw erroAssinatura;

    const urlPorCaminho = new Map(
      (assinadas ?? []).map((a) => [a.path, a.error ? null : a.signedUrl]),
    );
    const expiraEm = new Date(Date.now() + VALIDADE_URL_FOTO * 1000).toISOString();

    for (const f of registros) {
      fotos.set(f.id, {
        url: urlPorCaminho.get(f.caminho) ?? null,
        expira_em: expiraEm,
        tirada_em: f.criado_em,
        largura: f.largura,
        altura: f.altura,
      });
    }
  }

  return linhas.map(({ pessoa_foto_id, ...resto }) => ({
    ...resto,
    foto: pessoa_foto_id != null ? (fotos.get(pessoa_foto_id as number) ?? null) : null,
  }));
}

/** Filtro que nao casa com nenhum cadastro: lista vazia, nao erro. */
function semResultado(
  modulo: string,
  recurso: string,
  de: string,
  ate: string,
  p: { pagina: number; limite: number },
  headers: Record<string, string>,
) {
  return NextResponse.json(
    {
      modulo,
      recurso,
      periodo: { de, ate, fuso: FUSO_PORTARIA },
      pagina: p.pagina,
      porPagina: p.limite,
      total: 0,
      dados: [],
    },
    { headers },
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ modulo: string; recurso: string }> },
) {
  const { modulo, recurso } = await params;

  const autenticacao = await autenticarChave(request);
  if (!autenticacao.ok) {
    const { status, erro } = RESPOSTAS_DE_FALHA[autenticacao.falha.motivo];
    return NextResponse.json(
      { erro, motivo: autenticacao.falha.motivo },
      {
        status,
        headers:
          autenticacao.falha.motivo === "limite_excedido" ? { "Retry-After": "60" } : undefined,
      },
    );
  }

  const { chave } = autenticacao;

  // A chave nasce presa a um modulo. Pedir outro e 403, nao 404: o sistema
  // sabe que o recurso existe, e diz que aquela chave nao alcanca.
  if (chave.modulo !== modulo) {
    return NextResponse.json(
      { erro: `Esta chave so alcanca o modulo ${chave.modulo}.` },
      { status: 403 },
    );
  }

  // Recurso fora do catalogo nao existe - nada de nome de tabela vindo da URL.
  if (!recursosDoModulo(modulo).some((r) => r.recurso === recurso)) {
    return NextResponse.json(
      {
        erro: `Recurso desconhecido em ${modulo}.`,
        disponiveis: recursosDoModulo(modulo).map((r) => r.recurso),
      },
      { status: 404 },
    );
  }

  const url = new URL(request.url);
  const supabase = supabaseAdmin();
  const cabecalhos = {
    "X-RateLimit-Remaining": String(chave.restantes),
    "Cache-Control": "no-store",
  };

  try {
    if (modulo === "portaria" && recurso === "acessos") {
      const { de, ate } = periodo(url);
      const p = paginacao(url);
      // Foto e dado pessoal pesado: so vem quando pedida.
      const comFotos = url.searchParams.get("fotos") === "true";

      let q = supabase
        .from("portaria_acesso")
        .select(comFotos ? `${COLUNAS_ACESSO}, pessoa_foto_id` : COLUNAS_ACESSO, {
          count: "exact",
        })
        .gte("entrada_em", inicioDoDia(de))
        .lt("entrada_em", fimExclusivo(ate))
        .order("entrada_em", { ascending: false })
        .range(p.de, p.ate);

      if (url.searchParams.get("dentro") === "true") q = q.is("saida_em", null);

      // Placa e documento sao resolvidos pelo cadastro, que tem a coluna
      // normalizada indexada: "GCT 6604" e "gct-6604" acham o mesmo veiculo.
      const placa = normalizarPlaca(url.searchParams.get("placa"));
      if (placa) {
        const { data: veiculo } = await supabase
          .from("portaria_veiculo")
          .select("id")
          .eq("placa_norm", placa)
          .maybeSingle();
        if (!veiculo) return semResultado(modulo, recurso, de, ate, p, cabecalhos);
        q = q.eq("veiculo_id", veiculo.id);
      }

      const documento = normalizarDocumento(url.searchParams.get("documento"));
      if (documento) {
        const { data: pessoa } = await supabase
          .from("portaria_pessoa")
          .select("id")
          .eq("documento_norm", documento)
          .maybeSingle();
        if (!pessoa) return semResultado(modulo, recurso, de, ate, p, cabecalhos);
        q = q.eq("pessoa_id", pessoa.id);
      }

      const { data, count, error } = await q;
      if (error) throw error;

      const linhas = (data ?? []) as unknown as Record<string, unknown>[];

      return NextResponse.json(
        {
          modulo,
          recurso,
          periodo: { de, ate, fuso: FUSO_PORTARIA },
          pagina: p.pagina,
          porPagina: p.limite,
          total: count ?? 0,
          dados: comFotos ? await anexarFotos(supabase, linhas) : linhas,
        },
        { headers: cabecalhos },
      );
    }

    if (modulo === "portaria" && recurso === "mercadorias") {
      const { de, ate } = periodo(url);
      const p = paginacao(url);

      let q = supabase
        .from("portaria_mercadoria")
        .select(COLUNAS_MERCADORIA, { count: "exact" })
        .gte("chegada_em", inicioDoDia(de))
        .lt("chegada_em", fimExclusivo(ate))
        .order("chegada_em", { ascending: false })
        .range(p.de, p.ate);

      if (url.searchParams.get("pendentes") === "true") q = q.is("entregue_em", null);

      const { data, count, error } = await q;
      if (error) throw error;

      return NextResponse.json(
        {
          modulo,
          recurso,
          periodo: { de, ate, fuso: FUSO_PORTARIA },
          pagina: p.pagina,
          porPagina: p.limite,
          total: count ?? 0,
          dados: data ?? [],
        },
        { headers: cabecalhos },
      );
    }

    if (modulo === "portaria" && recurso === "resumo") {
      const { data, error } = await supabase.rpc("portaria_resumo", { p_fuso: FUSO_PORTARIA });
      if (error) throw error;
      return NextResponse.json({ modulo, recurso, dados: data }, { headers: cabecalhos });
    }

    return NextResponse.json({ erro: "Recurso ainda nao implementado." }, { status: 501 });
  } catch (erro) {
    console.error("[api]", modulo, recurso, erro);
    return NextResponse.json({ erro: "Falha ao consultar os dados." }, { status: 500 });
  }
}

/** Escrita por API ainda nao existe: toda chave nasce com escopo de leitura. */
export async function POST() {
  return NextResponse.json(
    { erro: "Esta API e somente de leitura." },
    { status: 405, headers: { Allow: "GET" } },
  );
}
