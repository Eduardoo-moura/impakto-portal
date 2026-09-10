import { NextResponse, type NextRequest } from "next/server";
import { exigirDepartamento } from "@/lib/auth/sessao";
import { obterRelatorioMercadorias } from "@/lib/portaria/dados";
import {
  CAMPOS_RELATORIO_MERCADORIA,
  type ChaveCampoMercadoria,
} from "@/lib/portaria/constantes";
import { formatarData, formatarDataHora } from "@/lib/portaria/datas";
import { gerarCsv, gerarPdfTabela } from "@/lib/portaria/pdf";
import { registrarAuditoria } from "@/lib/portaria/auditoria";
import type { MercadoriaRow } from "@/lib/tipos/database";

export const runtime = "nodejs";

function valorDoCampo(chave: ChaveCampoMercadoria, m: MercadoriaRow): string {
  switch (chave) {
    case "chegada_em":
      return formatarDataHora(m.chegada_em, "");
    case "destinatario":
      return m.destinatario ?? "";
    case "empresa":
      return m.empresa_snapshot ?? "";
    case "entregador":
      return m.entregador ?? "";
    case "recebedor":
      return m.recebedor ?? "";
    case "entregue_em":
      return m.entregue_em ? formatarDataHora(m.entregue_em, "") : "";
    case "retirado_por":
      return m.retirado_por ?? "";
    case "usuario_entrega":
      return m.usuario_entrega_login ?? "";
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
    somentePendentes?: boolean;
    formato?: "pdf" | "csv";
  };

  const de = corpo.de ?? "";
  const ate = corpo.ate ?? "";
  if (!de || !ate) return NextResponse.json({ erro: "Informe o periodo." }, { status: 400 });
  if (ate < de) {
    return NextResponse.json(
      { erro: "A data final nao pode ser anterior a inicial." },
      { status: 400 },
    );
  }

  const escolhidos = CAMPOS_RELATORIO_MERCADORIA.filter((c) =>
    (corpo.campos ?? CAMPOS_RELATORIO_MERCADORIA.map((x) => x.chave)).includes(c.chave),
  );
  if (escolhidos.length === 0) {
    return NextResponse.json({ erro: "Escolha ao menos uma coluna." }, { status: 400 });
  }

  const linhas = await obterRelatorioMercadorias({
    de,
    ate,
    somentePendentes: corpo.somentePendentes,
  });
  const corpoTabela = linhas.map((m) => escolhidos.map((c) => valorDoCampo(c.chave, m)));

  await registrarAuditoria({
    tipo: "MERCADORIA",
    acao: "RELATORIO GERADO",
    registro: `${de} a ${ate}`,
    detalhe: `${linhas.length} registro(s)`,
  });

  if (corpo.formato === "csv") {
    const csv = gerarCsv(
      escolhidos.map((c) => c.rotulo),
      corpoTabela,
    );
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="mercadorias-${de}-a-${ate}.csv"`,
      },
    });
  }

  const pdf = gerarPdfTabela({
    titulo: "RELATORIO DE MERCADORIAS — PORTARIA",
    subtitulo:
      `Periodo: ${formatarData(`${de}T12:00:00`)} a ${formatarData(`${ate}T12:00:00`)}` +
      (corpo.somentePendentes ? " · somente pendentes" : ""),
    colunas: escolhidos.map((c) => ({ rotulo: c.rotulo, largura: c.largura })),
    linhas: corpoTabela,
  });

  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="mercadorias-${de}-a-${ate}.pdf"`,
    },
  });
}
