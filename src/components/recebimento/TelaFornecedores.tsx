"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  alterarEmailFornecedor,
  cadastrarFornecedor,
  definirAcessoAtivo,
  gerarAcessoFornecedor,
  importarFornecedores,
  type CredencialGerada,
  type LinhaImportacao,
} from "@/lib/recebimento/acoes";
import { aplicarMascaraCnpj, formatarCnpj, MAX_CNPJ_FORMATADO } from "@/lib/recebimento/documento";
import { formatarDataHora } from "@/lib/portaria/datas";
import {
  contarFiltrosAvancados,
  FILTROS_AVANCADOS_VAZIOS,
  ROTULO_EMAIL,
  ROTULO_ORDEM,
  ROTULO_USO,
  urlFiltrosFornecedores,
  type FiltroAcesso,
  type FiltroEmail,
  type FiltroUso,
  type FiltrosFornecedores,
  type OpcoesFornecedores,
  type OrdemFornecedores,
} from "@/lib/recebimento/filtrosFornecedores";
import type { LinhaFornecedorDb } from "@/lib/tipos/database";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo, Seletor } from "@/components/ui/Campo";
import { Cartao } from "@/components/ui/Cartao";
import { Modal } from "@/components/ui/Modal";

const LOTE_IMPORTACAO = 500;

const NOVO_VAZIO = {
  razaoSocial: "",
  cnpj: "",
  nomeFantasia: "",
  codigoErp: "",
  ie: "",
  cidade: "",
  uf: "",
  ramo: "",
  emailContato: "",
  gerarAcesso: true,
};

/** Cabecalho do rel061 -> coluna. Comparado sem acento e sem caixa. */
const COLUNAS_ERP: Record<string, keyof LinhaImportacao> = {
  CODIGO: "codigo_erp",
  NOME: "razao_social",
  FANTASIA: "nome_fantasia",
  CIDADE: "cidade",
  ESTADO: "uf",
  "CNPJ/CPF": "cnpj",
  "INSC ESTADUAL": "ie",
  "RAMO ATIVIDADE": "ramo",
  SITUACAO: "situacao_erp",
};

const normalizar = (t: string) =>
  t.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toUpperCase();

/** CSV com `;` e aspas, como o ERP exporta. */
function lerCsv(texto: string): string[][] {
  const linhas: string[][] = [];
  let linha: string[] = [];
  let campo = "";
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ";") {
      linha.push(campo);
      campo = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo);
      if (linha.some((x) => x.trim())) linhas.push(linha);
      linha = [];
      campo = "";
    } else campo += c;
  }
  linha.push(campo);
  if (linha.some((x) => x.trim())) linhas.push(linha);
  return linhas;
}

/** O ERP grava em Windows-1252; um CSV salvo de novo no Excel pode vir em UTF-8. */
async function decodificar(arquivo: File): Promise<string> {
  const bytes = await arquivo.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/**
 * Base de fornecedores do ERP (Sifn061 / rel061) e acesso ao portal (9.7).
 * O login do fornecedor e o CNPJ do cadastro; a senha e gerada aqui e aparece
 * uma vez so (6.12, sem texto puro no banco - D-23).
 *
 * O CSV e lido no navegador e sobe em lotes: o arquivo inteiro passaria do
 * limite de corpo das Server Actions.
 *
 * A mesma tela serve ao Recebimento (nivel 1) e a Administracao (aba
 * Fornecedores); `rota` so diz para onde a busca e a paginacao navegam.
 */
export function TelaFornecedores({
  rota,
  linhas,
  total,
  totais,
  filtros,
  opcoes,
  porPagina,
}: {
  rota: string;
  linhas: LinhaFornecedorDb[];
  total: number;
  totais: { todos: number; pendentes: number };
  filtros: FiltrosFornecedores;
  opcoes: OpcoesFornecedores;
  porPagina: number;
}) {
  const { busca, filtro, pagina } = filtros;
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [termo, setTermo] = useState(busca);
  const [emails, setEmails] = useState<Record<number, string>>({});
  const [aviso, setAviso] = useState<{ tom: "erro" | "sucesso" | "info"; texto: string } | null>(
    null,
  );
  const [credencial, setCredencial] = useState<CredencialGerada | null>(null);
  const [previa, setPrevia] = useState<LinhaImportacao[] | null>(null);
  const [progresso, setProgresso] = useState<string | null>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const [novoAberto, setNovoAberto] = useState(false);
  const [novo, setNovo] = useState(NOVO_VAZIO);
  const [erroNovo, setErroNovo] = useState<string | null>(null);

  const avancados = contarFiltrosAvancados(filtros);
  const [filtrosAbertos, setFiltrosAbertos] = useState(avancados > 0);
  const [rascunho, setRascunho] = useState(() => ({
    uf: filtros.uf,
    cidade: filtros.cidade,
    ramo: filtros.ramo,
    situacao: filtros.situacao,
    email: filtros.email,
    uso: filtros.uso,
    ordem: filtros.ordem,
  }));

  const navegar = (mudar: Partial<FiltrosFornecedores>) =>
    router.replace(urlFiltrosFornecedores(rota, { ...filtros, ...mudar }));

  // 9.7: busca 150 ms depois da ultima tecla
  const navegarRef = useRef(navegar);
  navegarRef.current = navegar;
  useEffect(() => {
    if (termo === busca) return;
    const t = setTimeout(() => navegarRef.current({ busca: termo, pagina: 1 }), 150);
    return () => clearTimeout(t);
  }, [termo, busca]);

  const escolherArquivo = async (f: File | undefined) => {
    setAviso(null);
    setPrevia(null);
    if (!f) return;
    const [cabecalho, ...corpo] = lerCsv(await decodificar(f));
    const indices = (cabecalho ?? []).map((c) => COLUNAS_ERP[normalizar(c)]);
    if (!indices.includes("codigo_erp") || !indices.includes("razao_social")) {
      setAviso({
        tom: "erro",
        texto: "O arquivo não parece o rel061: faltam as colunas CÓDIGO e NOME no cabeçalho.",
      });
      return;
    }
    const lidas = corpo
      .map((cols) => {
        const l: Partial<LinhaImportacao> = {};
        indices.forEach((chave, i) => {
          if (chave) l[chave] = (cols[i] ?? "").trim();
        });
        return l as LinhaImportacao;
      })
      .filter((l) => l.codigo_erp && l.razao_social);
    setPrevia(lidas);
  };

  const importar = () => {
    if (!previa) return;
    iniciar(async () => {
      let novos = 0;
      let atualizados = 0;
      for (let i = 0; i < previa.length; i += LOTE_IMPORTACAO) {
        setProgresso(
          `Importando ${Math.min(i + LOTE_IMPORTACAO, previa.length)} de ${previa.length}...`,
        );
        const r = await importarFornecedores(previa.slice(i, i + LOTE_IMPORTACAO));
        if (!r.ok || !r.dados) {
          setProgresso(null);
          setAviso({ tom: "erro", texto: r.erro ?? "Falha na importação." });
          return;
        }
        novos += r.dados.novos;
        atualizados += r.dados.atualizados;
      }
      setProgresso(null);
      setPrevia(null);
      if (arquivo.current) arquivo.current.value = "";
      setAviso({
        tom: "sucesso",
        texto: `Importação concluída: ${novos} novos e ${atualizados} atualizados.`,
      });
      router.refresh();
    });
  };

  const gerar = (l: LinhaFornecedorDb) =>
    iniciar(async () => {
      setAviso(null);
      const r = await gerarAcessoFornecedor(l.id, emails[l.id] ?? l.email_contato ?? "");
      if (!r.ok || !r.dados) {
        setAviso({ tom: "erro", texto: r.erro ?? "Não foi possível gerar o acesso." });
        return;
      }
      setCredencial(r.dados);
      router.refresh();
    });

  const salvarEmail = (l: LinhaFornecedorDb) =>
    iniciar(async () => {
      const r = await alterarEmailFornecedor(l.id, emails[l.id] ?? "");
      if (!r.ok) {
        setAviso({ tom: "erro", texto: r.erro ?? "Não foi possível salvar o e-mail." });
        return;
      }
      setAviso(
        r.dados?.aviso
          ? { tom: "erro", texto: r.dados.aviso }
          : { tom: "sucesso", texto: "E-mail salvo. É para ele que vai o link de “esqueci minha senha”." },
      );
      setEmails((m) => {
        const { [l.id]: _, ...resto } = m;
        return resto;
      });
      router.refresh();
    });

  const alternar = (l: LinhaFornecedorDb) =>
    iniciar(async () => {
      const r = await definirAcessoAtivo(l.id, !l.acesso_ativo);
      setAviso(
        r.ok
          ? { tom: "sucesso", texto: l.acesso_ativo ? "Acesso desativado." : "Acesso reativado." }
          : { tom: "erro", texto: r.erro ?? "Não foi possível alterar." },
      );
      router.refresh();
    });

  const cadastrar = () => {
    setErroNovo(null);
    if (!novo.razaoSocial.trim()) return setErroNovo("Informe a razão social.");
    if (!novo.cnpj.trim()) return setErroNovo("Informe o CNPJ.");
    iniciar(async () => {
      const r = await cadastrarFornecedor(novo);
      if (!r.ok || !r.dados) {
        setErroNovo(r.erro ?? "Não foi possível cadastrar.");
        return;
      }
      setNovoAberto(false);
      setNovo(NOVO_VAZIO);
      setAviso(
        r.dados.aviso
          ? { tom: "erro", texto: r.dados.aviso }
          : { tom: "sucesso", texto: `${novo.razaoSocial.toUpperCase()} cadastrado.` },
      );
      if (r.dados.credencial) setCredencial(r.dados.credencial);
      router.refresh();
    });
  };

  const campoNovo = (campo: keyof typeof NOVO_VAZIO, valor: string | boolean) =>
    setNovo((n) => ({ ...n, [campo]: valor }));

  const paginas = Math.max(Math.ceil(total / porPagina), 1);
  const ini = total === 0 ? 0 : (pagina - 1) * porPagina + 1;
  const fim = Math.min(pagina * porPagina, total);

  // Lista do painel: a opcao vazia + o que existe na base (e o valor atual, mesmo que tenha sumido)
  const lista = (valores: string[], atual: string, vazio = "Todos") => [
    { valor: "", rotulo: vazio },
    ...[...new Set([...valores, ...(atual ? [atual] : [])])].map((v) => ({ valor: v, rotulo: v })),
  ];

  const aba = (valor: FiltroAcesso, rotulo: string, contador?: number) => (
    <button
      key={valor}
      type="button"
      onClick={() => navegar({ filtro: valor, pagina: 1 })}
      className={`rounded-full px-3.5 py-1.5 text-sm transition-colors ${
        filtro === valor
          ? "bg-destaque font-bold text-destaque-texto"
          : "font-medium text-pilula-texto hover:bg-pilula-hover hover:text-texto"
      }`}
    >
      {rotulo}
      {contador !== undefined ? <span className="ml-1.5 tabular">({contador})</span> : null}
    </button>
  );

  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 p-4">
      <Cartao titulo="Importar base do ERP (Sifn061 / rel061)">
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={arquivo}
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => void escolherArquivo(e.target.files?.[0])}
            className="text-sm text-texto-2 file:mr-3 file:rounded-md file:border file:border-borda-forte file:bg-superficie file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-texto"
          />
          {previa ? (
            <>
              <span className="text-sm text-texto-2">
                {previa.length} fornecedores no arquivo (
                {previa.filter((l) => normalizar(l.situacao_erp ?? "") === "ATIVO").length} ativos).
              </span>
              <Botao onClick={importar} disabled={pendente}>
                {progresso ?? `Importar ${previa.length}`}
              </Botao>
            </>
          ) : (
            <span className="text-xs text-texto-suave">
              CSV exportado do ERP (separador “;”). Fornecedores já existentes são atualizados pelo
              código; nenhum é apagado.
            </span>
          )}
        </div>
      </Cartao>

      {aviso ? <Aviso tom={aviso.tom}>{aviso.texto}</Aviso> : null}

      <Cartao
        titulo={`Base do Sifn061 (rel061) · ${totais.todos} fornecedores`}
        centro={
          <div className="flex gap-0.5 rounded-full bg-trilho p-1">
            {aba("TODOS", "Todos")}
            {aba("PENDENTES", "Pendentes", totais.pendentes)}
            {aba("COM_ACESSO", "Com acesso")}
            {aba("DESATIVADOS", "Desativados")}
          </div>
        }
        acoes={
          <div className="flex items-end gap-2">
            <div className="w-72">
              <Campo
                rotulo="Buscar"
                value={termo}
                caixaAlta={false}
                placeholder="Nome, código, CNPJ ou cidade"
                onChange={(e) => setTermo(e.target.value)}
              />
            </div>
            <Botao
              variante={avancados > 0 ? "primario" : "secundario"}
              aria-expanded={filtrosAbertos}
              onClick={() => setFiltrosAbertos((v) => !v)}
            >
              Filtros{avancados > 0 ? ` (${avancados})` : ""}
            </Botao>
            <Botao
              onClick={() => {
                setErroNovo(null);
                setNovoAberto(true);
              }}
            >
              + Novo fornecedor
            </Botao>
          </div>
        }
        densidade="compacto"
      >
        {filtrosAbertos ? (
          <form
            className="mb-2 rounded-md border border-borda bg-superficie-2 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              navegar({ ...rascunho, pagina: 1 });
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Seletor
                rotulo="UF"
                value={rascunho.uf}
                onChange={(e) => setRascunho((r) => ({ ...r, uf: e.target.value }))}
                opcoes={lista(opcoes.ufs, rascunho.uf, "Todas")}
              />
              <Campo
                rotulo="Cidade"
                value={rascunho.cidade}
                placeholder="PARTE DO NOME"
                onChange={(e) => setRascunho((r) => ({ ...r, cidade: e.target.value.toUpperCase() }))}
              />
              <Seletor
                rotulo="Ramo de atividade"
                value={rascunho.ramo}
                onChange={(e) => setRascunho((r) => ({ ...r, ramo: e.target.value }))}
                opcoes={lista(opcoes.ramos, rascunho.ramo)}
              />
              <Seletor
                rotulo="Situação no ERP"
                value={rascunho.situacao}
                onChange={(e) => setRascunho((r) => ({ ...r, situacao: e.target.value }))}
                opcoes={lista(opcoes.situacoes, rascunho.situacao, "Todas")}
              />
              <Seletor
                rotulo="E-mail de contato"
                value={rascunho.email}
                onChange={(e) => setRascunho((r) => ({ ...r, email: e.target.value as FiltroEmail }))}
                opcoes={[
                  { valor: "", rotulo: "Tanto faz" },
                  ...(Object.keys(ROTULO_EMAIL) as Exclude<FiltroEmail, "">[]).map((v) => ({
                    valor: v,
                    rotulo: ROTULO_EMAIL[v],
                  })),
                ]}
              />
              <Seletor
                rotulo="Uso do portal"
                value={rascunho.uso}
                onChange={(e) => setRascunho((r) => ({ ...r, uso: e.target.value as FiltroUso }))}
                opcoes={[
                  { valor: "", rotulo: "Tanto faz" },
                  ...(Object.keys(ROTULO_USO) as Exclude<FiltroUso, "">[]).map((v) => ({
                    valor: v,
                    rotulo: ROTULO_USO[v],
                  })),
                ]}
              />
              <Seletor
                rotulo="Ordenar por"
                value={rascunho.ordem}
                onChange={(e) => setRascunho((r) => ({ ...r, ordem: e.target.value as OrdemFornecedores }))}
                opcoes={(Object.keys(ROTULO_ORDEM) as OrdemFornecedores[]).map((v) => ({
                  valor: v,
                  rotulo: ROTULO_ORDEM[v],
                }))}
              />
              <div className="flex items-end gap-2">
                <Botao type="submit">Aplicar filtros</Botao>
                <Botao
                  type="button"
                  variante="secundario"
                  disabled={avancados === 0}
                  onClick={() => {
                    setRascunho(FILTROS_AVANCADOS_VAZIOS);
                    navegar({ ...FILTROS_AVANCADOS_VAZIOS, pagina: 1 });
                  }}
                >
                  Limpar
                </Botao>
              </div>
            </div>
          </form>
        ) : null}
        <div className="overflow-auto rounded border border-borda">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-superficie-3 text-[11px] uppercase tracking-wider text-texto-2">
              <tr>
                <th className="px-2 py-2 text-left font-bold">Fornecedor</th>
                <th className="px-2 py-2 text-left font-bold">CNPJ / IE</th>
                <th className="px-2 py-2 text-left font-bold">Ramo</th>
                <th className="px-2 py-2 text-left font-bold">E-mail de contato</th>
                <th className="px-2 py-2 text-left font-bold">Acesso</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {linhas.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-texto-suave">
                    {totais.todos === 0
                      ? "Nenhum fornecedor importado ainda. Use o arquivo rel061 acima."
                      : "Nenhum fornecedor encontrado."}
                  </td>
                </tr>
              ) : (
                linhas.map((l) => (
                  <tr key={l.id} className="border-t border-borda align-middle">
                    <td className="px-2 py-1.5">
                      <span className="flex items-center gap-2">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-marca-tenue text-xs font-bold text-marca-contraste">
                          {l.razao_social
                            .split(/\s+/)
                            .slice(0, 2)
                            .map((p) => p[0])
                            .join("")}
                        </span>
                        <span>
                          <span className="block font-semibold">{l.razao_social}</span>
                          <span className="block text-xs text-texto-suave">
                            Código {l.codigo_erp}
                            {l.cidade ? ` · ${l.cidade}/${l.uf ?? ""}` : ""}
                            {l.situacao_erp && l.situacao_erp !== "ATIVO"
                              ? ` · ${l.situacao_erp}`
                              : ""}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td className="px-2 py-1.5 tabular">
                      <span className="block">{formatarCnpj(l.cnpj)}</span>
                      <span className="block text-xs text-texto-suave">{l.ie || "—"}</span>
                    </td>
                    <td className="px-2 py-1.5">{l.ramo || "—"}</td>
                    <td className="px-2 py-1.5">
                      <input
                        type="email"
                        aria-label={`E-mail de ${l.razao_social}`}
                        value={emails[l.id] ?? l.email_contato ?? ""}
                        onChange={(e) => setEmails((m) => ({ ...m, [l.id]: e.target.value }))}
                        placeholder="opcional"
                        className="w-56 rounded-md border border-borda-forte bg-superficie px-2 py-1 text-sm"
                      />
                      {l.com_acesso &&
                      emails[l.id] !== undefined &&
                      emails[l.id].trim().toLowerCase() !== (l.email_contato ?? "") ? (
                        <Botao
                          tamanho="pequeno"
                          variante="secundario"
                          className="ml-1"
                          disabled={pendente}
                          onClick={() => salvarEmail(l)}
                        >
                          Salvar
                        </Botao>
                      ) : null}
                    </td>
                    <td className="px-2 py-1.5">
                      {!l.com_acesso ? (
                        <span className="rounded bg-atencao-tenue px-1.5 py-0.5 text-[11px] font-bold text-atencao-texto">
                          PENDENTE
                        </span>
                      ) : (
                        <>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                              l.acesso_ativo
                                ? "bg-ok-tenue text-ok-texto"
                                : "bg-erro-tenue text-erro-texto"
                            }`}
                          >
                            {l.acesso_ativo ? "ENVIADO" : "DESATIVADO"}
                          </span>
                          <span className="block text-xs text-texto-suave">
                            {formatarDataHora(l.enviado_em)}
                            {l.enviado_por_login ? ` por ${l.enviado_por_login}` : ""}
                          </span>
                          <span className="block text-xs text-texto-suave">
                            Último acesso: {formatarDataHora(l.ultimo_acesso_em, "nunca")}
                          </span>
                        </>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right">
                      <Botao tamanho="pequeno" disabled={pendente} onClick={() => gerar(l)}>
                        {l.com_acesso ? "Gerar nova senha" : "Gerar acesso"}
                      </Botao>
                      {l.com_acesso ? (
                        <Botao
                          tamanho="pequeno"
                          variante="fantasma"
                          className="ml-1"
                          disabled={pendente}
                          onClick={() => alternar(l)}
                        >
                          {l.acesso_ativo ? "Desativar" : "Reativar"}
                        </Botao>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-2 flex items-center justify-between text-xs text-texto-suave">
          <span>
            Mostrando {ini}–{fim} de {total} fornecedores · página {pagina} de {paginas}
          </span>
          <span className="flex gap-1">
            <Botao
              tamanho="pequeno"
              variante="secundario"
              disabled={pagina <= 1}
              onClick={() => navegar({ pagina: pagina - 1 })}
            >
              ← Anterior
            </Botao>
            <Botao
              tamanho="pequeno"
              variante="secundario"
              disabled={pagina >= paginas}
              onClick={() => navegar({ pagina: pagina + 1 })}
            >
              Próxima →
            </Botao>
          </span>
        </div>
      </Cartao>

      <Modal
        aberto={novoAberto}
        titulo="Novo fornecedor"
        onFechar={() => setNovoAberto(false)}
        largura="max-w-2xl"
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setNovoAberto(false)}>
              Cancelar
            </Botao>
            <Botao onClick={cadastrar} disabled={pendente}>
              {pendente ? "Cadastrando..." : "Cadastrar"}
            </Botao>
          </>
        }
      >
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            cadastrar();
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo
              rotulo="Razão social *"
              value={novo.razaoSocial}
              onChange={(e) => campoNovo("razaoSocial", e.target.value.toUpperCase())}
            />
            <Campo
              rotulo="CNPJ *"
              value={novo.cnpj}
              inputMode="numeric"
              maxLength={MAX_CNPJ_FORMATADO}
              onChange={(e) => campoNovo("cnpj", aplicarMascaraCnpj(e.target.value))}
              dica="É o login do fornecedor no portal."
            />
            <Campo
              rotulo="Nome fantasia"
              value={novo.nomeFantasia}
              onChange={(e) => campoNovo("nomeFantasia", e.target.value.toUpperCase())}
            />
            <Campo
              rotulo="Código no ERP"
              value={novo.codigoErp}
              onChange={(e) => campoNovo("codigoErp", e.target.value.toUpperCase())}
              dica="Em branco se ainda não está no ERP."
            />
            <Campo
              rotulo="Inscrição estadual"
              value={novo.ie}
              onChange={(e) => campoNovo("ie", e.target.value.toUpperCase())}
            />
            <Campo
              rotulo="Ramo de atividade"
              value={novo.ramo}
              onChange={(e) => campoNovo("ramo", e.target.value.toUpperCase())}
            />
            <Campo
              rotulo="Cidade"
              value={novo.cidade}
              onChange={(e) => campoNovo("cidade", e.target.value.toUpperCase())}
            />
            <Campo
              rotulo="UF"
              value={novo.uf}
              maxLength={2}
              onChange={(e) => campoNovo("uf", e.target.value.toUpperCase())}
            />
          </div>
          <Campo
            rotulo="E-mail de contato"
            type="email"
            value={novo.emailContato}
            caixaAlta={false}
            onChange={(e) => campoNovo("emailContato", e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm text-texto">
            <input
              type="checkbox"
              className="h-4 w-4 accent-marca-600"
              checked={novo.gerarAcesso}
              onChange={(e) => campoNovo("gerarAcesso", e.target.checked)}
            />
            Gerar o acesso ao portal agora (a senha aparece na tela uma única vez)
          </label>
          {erroNovo ? <Aviso tom="erro">{erroNovo}</Aviso> : null}
          <button type="submit" hidden />
        </form>
      </Modal>

      <Modal
        aberto={credencial !== null}
        titulo="Acesso do fornecedor"
        onFechar={() => setCredencial(null)}
        rodape={
          <>
            <Botao
              variante="secundario"
              onClick={() =>
                void navigator.clipboard?.writeText(
                  `Portal de agendamento Impakto\nCNPJ: ${credencial?.cnpj}\nSenha: ${credencial?.senha}`,
                )
              }
            >
              Copiar
            </Botao>
            <Botao onClick={() => setCredencial(null)}>Fechar</Botao>
          </>
        }
      >
        {credencial ? (
          <div className="flex flex-col gap-3 text-sm">
            <p className="font-semibold text-texto">{credencial.razaoSocial}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-texto-suave">Login (CNPJ)</dt>
              <dd className="font-mono font-bold">{credencial.cnpj}</dd>
              <dt className="text-texto-suave">Senha</dt>
              <dd className="font-mono text-lg font-bold tracking-wider">{credencial.senha}</dd>
            </dl>
            <Aviso tom="atencao">
              Esta é a única vez que a senha aparece. Repasse ao fornecedor — no primeiro acesso ele
              escolhe uma senha nova. Gerar de novo invalida esta.
            </Aviso>
            {credencial.aviso ? (
              <Aviso tom="erro">{credencial.aviso}</Aviso>
            ) : credencial.emailRecuperacao ? (
              <Aviso tom="info">
                Se esquecer a senha, o fornecedor pede um link em “Esqueci minha senha” informando o
                CNPJ; o link vai para {credencial.emailRecuperacao}.
              </Aviso>
            ) : (
              <Aviso tom="info">
                Sem e-mail de contato, o fornecedor não recupera a senha sozinho: quem gera outra é a
                Impakto. Informe um e-mail na lista para liberar o “Esqueci minha senha”.
              </Aviso>
            )}
          </div>
        ) : null}
      </Modal>
    </main>
  );
}
