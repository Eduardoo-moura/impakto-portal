import { NextResponse, type NextRequest } from "next/server";
import { exigirDepartamento } from "@/lib/auth/sessao";
import { obterRelatorioAcessos } from "@/lib/portaria/dados";
import { CAMPOS_RELATORIO_ACESSO, type ChaveCampoRelatorio } from "@/lib/portaria/constantes";
import { formatarDataHora, formatarData, permanencia } from "@/lib/portaria/datas";
import { gerarCsv, gerarPdfTabela } from "@/lib/portaria/pdf";
import { registrarAuditoria } from "@/lib/portaria/auditoria";
import type { LinhaRelatorioAcesso } from "@/lib/portaria/dados";

export const runtime = "nodejs";

const simNao = (v: boolean | null) => (v === null ? "" : v ? "SIM" : "NAO");

function valorDoCampo(chave: ChaveCampoRelatorio, l: LinhaRelatorioAcesso): string {
  switch (chave) {
    case "entrada_em":
      return l.entrada_em ? formatarDataHora(l.entrada_em, "") : "";
    case "saida_em":
      return l.saida_em ? formatarDataHora(l.saida_em, "") : "";
    case "nome":
      return l.nome_snapshot ?? "";
    case "documento":
      return l.documento_snapshot ?? "";
    case "celular":
      return l.celular_snapshot ?? "";
    case "placa":
      return l.placa_snapshot ?? "";
    case "tipo_veiculo":
      return l.tipo_veiculo_snapshot ?? "";
    case "empresa":
      return l.empresa_snapshot ?? "";
    case "prestador":
      return simNao(l.prestador);
    case "agregado":
      return simNao(l.agregado);
    case "acompanhantes":
      return (l.acompanhantes ?? [])
        .slice()
        .sort((a, b) => a.ordem - b.ordem)
        .map((a) => a.nome_snapshot)
        .join(", ");
    case "usuario_entrada":
      return l.usuario_entrada_login ?? "";
    case "permanencia":
      return l.entrada_em && l.saida_em ? permanencia(l.entrada_em, l.saida_em) : "";
    default:
      return "";
  }
}

export async function POST(request: NextRequest) {
  await exigirDepartamento("portaria");

  const corpo = (await request.json()) as {
    campos?: string[];
    de?: string;
    ate?: string;
    usuario?: string;
    somenteSemSaida?: boolean;
    semUsuario?: boolean;
    formato?: "pdf" | "csv";
  };

  const de = corpo.de ?? "";
  const ate = corpo.ate ?? "";
  if (!de || !ate) {
    return NextResponse.json({ erro: "Informe o periodo." }, { status: 400 });
  }
  if (ate < de) {
    return NextResponse.json(
      { erro: "A data final nao pode ser anterior a inicial." },
      { status: 400 },
    );
  }

  // Whitelist fixa no servidor. NUNCA montar consulta com nome de coluna vindo
  // do request (PROJETO-WEB secao 8).
  const escolhidos = CAMPOS_RELATORIO_ACESSO.filter((c) =>
    (corpo.campos ?? CAMPOS_RELATORIO_ACESSO.map((x) => x.chave)).includes(c.chave),
  );
  if (escolhidos.length === 0) {
    return NextResponse.json({ erro: "Escolha ao menos uma coluna." }, { status: 400 });
  }

  const linhas = await obterRelatorioAcessos({
    de,
    ate,
    usuario: corpo.usuario,
    somenteSemSaida: corpo.somenteSemSaida,
    semUsuario: corpo.semUsuario,
  });

  const corpoTabela = linhas.map((l) => escolhidos.map((c) => valorDoCampo(c.chave, l)));

  const filtros = [
    corpo.somenteSemSaida ? "somente sem saida" : null,
    corpo.semUsuario ? "(SEM USUARIO REGISTRADO)" : corpo.usuario ? `porteiro ${corpo.usuario}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  await registrarAuditoria({
    tipo: "VEICULO",
    acao: "RELATORIO GERADO",
    registro: `${de} a ${ate}`,
    detalhe: `${linhas.length} registro(s)${filtros ? ` · ${filtros}` : ""}`,
  });

  if (corpo.formato === "csv") {
    const csv = gerarCsv(
      escolhidos.map((c) => c.rotulo),
      corpoTabela,
    );
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="acessos-${de}-a-${ate}.csv"`,
      },
    });
  }

  const pdf = gerarPdfTabela({
    titulo: "RELATORIO DE ACESSOS — PORTARIA",
    subtitulo: `Periodo: ${formatarData(`${de}T12:00:00`)} a ${formatarData(`${ate}T12:00:00`)}${filtros ? ` · ${filtros}` : ""}`,
    colunas: escolhidos.map((c) => ({ rotulo: c.rotulo, largura: c.largura })),
    linhas: corpoTabela,
  });

  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="acessos-${de}-a-${ate}.pdf"`,
    },
  });
}
