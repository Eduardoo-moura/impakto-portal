import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { COLUNAS_PARA_PAISAGEM } from "./constantes";
import { formatarDataHoraSegundos } from "./datas";

export interface ColunaPdf {
  rotulo: string;
  largura?: number;
}

/**
 * Gerador dos relatorios em PDF. Mesma estrutura do QuestPDF do desktop:
 * cabecalho com titulo e periodo, tabela, rodape com total e data de geracao.
 * Vira paisagem automaticamente acima de 6 colunas (Frm_relatorio_personalizado).
 */
export function gerarPdfTabela({
  titulo,
  subtitulo,
  colunas,
  linhas,
  rodapeExtra,
}: {
  titulo: string;
  subtitulo: string;
  colunas: ColunaPdf[];
  linhas: string[][];
  rodapeExtra?: string;
}): ArrayBuffer {
  const paisagem = colunas.length > COLUNAS_PARA_PAISAGEM;
  const doc = new jsPDF({
    orientation: paisagem ? "landscape" : "portrait",
    unit: "pt",
    format: "a4",
  });

  const larguraPagina = doc.internal.pageSize.getWidth();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(titulo, 40, 42);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(90);
  doc.text(subtitulo, 40, 58);
  doc.setTextColor(0);

  autoTable(doc, {
    head: [colunas.map((c) => c.rotulo)],
    body: linhas,
    startY: 74,
    margin: { left: 40, right: 40, bottom: 46 },
    styles: { fontSize: 8, cellPadding: 3, overflow: "linebreak" },
    headStyles: { fillColor: [31, 71, 163], textColor: 255, fontStyle: "bold", fontSize: 8 },
    alternateRowStyles: { fillColor: [244, 246, 250] },
    didDrawPage: () => {
      const pagina = doc.getNumberOfPages();
      const alturaPagina = doc.internal.pageSize.getHeight();
      doc.setFontSize(7.5);
      doc.setTextColor(110);
      doc.text(
        `${linhas.length} registro(s)${rodapeExtra ? ` · ${rodapeExtra}` : ""}` +
          ` · gerado em ${formatarDataHoraSegundos(new Date().toISOString())}`,
        40,
        alturaPagina - 24,
      );
      doc.text(`pagina ${pagina}`, larguraPagina - 40, alturaPagina - 24, { align: "right" });
      doc.setTextColor(0);
    },
  });

  return doc.output("arraybuffer");
}

/** Exportacao CSV (abre no Excel). O ClosedXML do desktop nunca foi usado. */
export function gerarCsv(colunas: string[], linhas: string[][]): string {
  const escapar = (v: string) => `"${(v ?? "").replace(/"/g, '""')}"`;
  const corpo = [colunas, ...linhas].map((l) => l.map(escapar).join(";")).join("\r\n");
  return `﻿${corpo}`; // BOM: acentuacao correta no Excel pt-BR
}
