"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Botao } from "@/components/ui/Botao";
import { Campo, Seletor } from "@/components/ui/Campo";
import { Cartao } from "@/components/ui/Cartao";
import { Aviso } from "@/components/ui/Aviso";
import {
  aplicarMascaraCelular,
  aplicarMascaraCpf,
  aplicarMascaraPlaca,
  maiusculas,
  MAX_CELULAR_FORMATADO,
  MAX_CPF_FORMATADO,
  situacaoCpf,
  somenteDigitos,
  TAMANHO_PLACA,
} from "@/lib/portaria/mascaras";
import { MAX_ACOMPANHANTES, OPCOES_SIM_NAO } from "@/lib/portaria/constantes";
import { beep } from "@/lib/portaria/som";
import type { DadosEntrada } from "@/lib/portaria/acoes";
import type { FotoEscolhida } from "@/lib/portaria/fotoMotorista";
import { FotoMotorista } from "./FotoMotorista";

export interface EstadoEntrada {
  documento: string;
  nome: string;
  celular: string;
  placa: string;
  tipoVeiculo: string;
  empresa: string;
  prestador: "SIM" | "NAO" | "";
  agregado: "SIM" | "NAO" | "";
  acompanhantes: { documento: string; nome: string }[];
}

export const ENTRADA_VAZIA: EstadoEntrada = {
  documento: "",
  nome: "",
  celular: "",
  placa: "",
  tipoVeiculo: "",
  empresa: "",
  prestador: "",
  agregado: "",
  acompanhantes: [{ documento: "", nome: "" }],
};

/**
 * O rascunho sobrevive a troca de turno e a um F5 acidental. O desktop avisava
 * "os dados serao descartados"; aqui simplesmente nao se perde (4.9).
 */
const CHAVE_RASCUNHO = "portaria:rascunho-entrada";

/** Resultado de uma busca aplicado ao formulario. O token evita reaplicar. */
export interface Preenchimento {
  token: number;
  dados: Partial<EstadoEntrada>;
  /** So ocupa campo vazio: nao passa por cima do que o porteiro ja digitou. */
  soVazios?: boolean;
}

/**
 * CPF que chega da busca vem so com digitos: pontua para ficar igual ao que se
 * digita. O que nao e CPF puro (RG legado, com letra) fica como veio.
 */
function comCpfPontuado(dados: Partial<EstadoEntrada>): Partial<EstadoEntrada> {
  const pontuar = (doc: string) =>
    /^[\d.\-\s]*$/.test(doc) && somenteDigitos(doc).length === 11 ? aplicarMascaraCpf(doc) : doc;
  return {
    ...dados,
    ...(dados.documento !== undefined ? { documento: pontuar(dados.documento) } : {}),
    ...(dados.acompanhantes
      ? {
          acompanhantes: dados.acompanhantes.map((a) => ({
            ...a,
            documento: pontuar(a.documento),
          })),
        }
      : {}),
  };
}

export function FormularioEntrada({
  tipos,
  onSalvar,
  onBuscarPlaca,
  onBuscarDocumento,
  onPlacaAlterada,
  preenchimento,
  ocupado,
}: {
  tipos: string[];
  onSalvar: (
    dados: DadosEntrada,
    foto: FotoEscolhida | null,
  ) => Promise<{ ok: boolean; erro?: string }>;
  onBuscarPlaca: (placa: string) => void;
  onBuscarDocumento: (documento: string) => void;
  /** A cada mudanca da placa, digitada ou preenchida pela busca. */
  onPlacaAlterada?: (placa: string) => void;
  preenchimento?: Preenchimento | null;
  ocupado?: boolean;
}) {
  const [form, setForm] = useState<EstadoEntrada>(ENTRADA_VAZIA);
  const [mensagem, setMensagem] = useState<{ tom: "erro" | "sucesso"; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  /**
   * Foto nova do motorista, ainda so na tela. Fica fora do rascunho: o arquivo
   * nao cabe com folga no sessionStorage, e um F5 so pede outra foto.
   */
  const [foto, setFoto] = useState<FotoEscolhida | null>(null);
  const refDocumento = useRef<HTMLInputElement>(null);

  // --- rascunho ------------------------------------------------------------
  useEffect(() => {
    try {
      const bruto = sessionStorage.getItem(CHAVE_RASCUNHO);
      if (bruto) setForm({ ...ENTRADA_VAZIA, ...(JSON.parse(bruto) as EstadoEntrada) });
    } catch {
      /* rascunho e conveniencia */
    }
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(CHAVE_RASCUNHO, JSON.stringify(form));
    } catch {
      /* ignore */
    }
  }, [form]);

  const alterar = useCallback(
    <K extends keyof EstadoEntrada>(campo: K, valor: EstadoEntrada[K]) =>
      setForm((f) => ({ ...f, [campo]: valor })),
    [],
  );

  // Preenche a tela com a ultima visita encontrada pela busca.
  const tokenAplicado = useRef(0);
  useEffect(() => {
    if (!preenchimento || preenchimento.token === tokenAplicado.current) return;
    tokenAplicado.current = preenchimento.token;
    const dados = comCpfPontuado(preenchimento.dados);
    setForm((f) => {
      if (!preenchimento.soVazios) return { ...f, ...dados };
      const vazios = Object.fromEntries(
        Object.entries(dados).filter(([campo]) => {
          const atual = f[campo as keyof EstadoEntrada];
          return typeof atual === "string" && atual.trim() === "";
        }),
      );
      return { ...f, ...vazios };
    });
  }, [preenchimento]);

  // --- CPF -----------------------------------------------------------------
  // Somente CPF, e CPF invalido nao grava. Documento legado que chega pela
  // busca (um RG antigo) aparece como veio e barra a gravacao: o porteiro pede
  // o CPF e digita por cima.
  const situacaoDocumento = situacaoCpf(form.documento);
  const cpfComErro = situacaoDocumento === "invalido";

  // --- placa ---------------------------------------------------------------
  /**
   * Digitacao com mascara. Se a tecla nao entra na mascara - ou o campo ja
   * chegou ao limite - o valor nao muda e o campo apita, em vez de aceitar e
   * reclamar depois (PROJETO-WEB 4.10). Serve placa, documento e celular.
   */
  const digitarComMascara = (
    campo: "placa" | "documento" | "celular",
    valor: string,
    mascara: (t: string) => string,
  ) => {
    const anterior = form[campo];
    const mascarado = mascara(valor);
    if (valor.length > anterior.length && mascarado === anterior) beep();
    alterar(campo, mascarado);
  };

  // A tela consulta o Recebimento com a placa completa, sem esperar o Enter:
  // a busca do Enter preenche campos, esta so avisa
  useEffect(() => {
    onPlacaAlterada?.(form.placa);
  }, [form.placa, onPlacaAlterada]);

  // --- acompanhantes -------------------------------------------------------
  const alterarAcompanhante = (indice: number, campo: "documento" | "nome", valor: string) =>
    setForm((f) => ({
      ...f,
      acompanhantes: f.acompanhantes.map((a, i) => {
        if (i !== indice) return a;
        if (campo === "nome") return { ...a, nome: maiusculas(valor) };
        // mesma mascara do CPF do motorista
        const mascarado = aplicarMascaraCpf(valor);
        if (valor.length > a.documento.length && mascarado === a.documento) beep();
        return { ...a, documento: mascarado };
      }),
    }));

  const adicionarAcompanhante = () =>
    setForm((f) =>
      f.acompanhantes.length >= MAX_ACOMPANHANTES
        ? f
        : { ...f, acompanhantes: [...f.acompanhantes, { documento: "", nome: "" }] },
    );

  const removerAcompanhante = (indice: number) =>
    setForm((f) => ({
      ...f,
      acompanhantes:
        f.acompanhantes.length <= 1
          ? [{ documento: "", nome: "" }]
          : f.acompanhantes.filter((_, i) => i !== indice),
    }));

  // --- salvar --------------------------------------------------------------
  const gravar = async () => {
    setSalvando(true);
    setMensagem(null);
    const resultado = await onSalvar(
      {
        documento: form.documento,
        nome: form.nome,
        celular: form.celular,
        placa: form.placa,
        tipoVeiculo: form.tipoVeiculo,
        empresa: form.empresa,
        prestador: form.prestador,
        agregado: form.agregado,
        acompanhantes: form.acompanhantes,
      },
      foto,
    );
    setSalvando(false);

    if (!resultado.ok) {
      setMensagem({ tom: "erro", texto: resultado.erro ?? "Nao foi possivel gravar." });
      return;
    }
    setForm(ENTRADA_VAZIA);
    setFoto(null);
    setMensagem({ tom: "sucesso", texto: "CADASTRADO!" });
    refDocumento.current?.focus();
  };

  const tentarSalvar = () => {
    if (!form.nome.trim()) {
      setMensagem({ tom: "erro", texto: "Informe o NOME do motorista." });
      return;
    }
    if (situacaoDocumento === "vazio") {
      setMensagem({ tom: "erro", texto: "Informe o CPF do motorista." });
      return;
    }
    if (situacaoDocumento !== "ok") {
      setMensagem({ tom: "erro", texto: "CPF do motorista invalido. Confira os 11 digitos." });
      return;
    }
    // ajudante pode ficar sem CPF; se tiver, tem de ser valido
    const ajudanteComErro = form.acompanhantes.findIndex((a) => {
      const sit = situacaoCpf(a.documento);
      return sit === "incompleto" || sit === "invalido";
    });
    if (ajudanteComErro >= 0) {
      setMensagem({
        tom: "erro",
        texto: `CPF do ajudante ${ajudanteComErro + 1} invalido. Corrija ou deixe em branco.`,
      });
      return;
    }
    void gravar();
  };

  return (
    <Cartao
      titulo="Registrar entrada"
      acoes={
        <Botao
          variante="fantasma"
          tamanho="pequeno"
          onClick={() => {
            setForm(ENTRADA_VAZIA);
            setFoto(null);
            setMensagem(null);
          }}
        >
          LIMPAR
        </Botao>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          tentarSalvar();
        }}
      >
        {/* ---------------------------------------------------------- MOTORISTA */}
        <fieldset className="rounded-md border border-borda p-3">
          <legend className="px-1 text-[11px] font-bold uppercase tracking-widest text-texto-suave">
            Motorista
          </legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FotoMotorista documento={form.documento} foto={foto} onAlterar={setFoto} />
            <Campo
              ref={refDocumento}
              rotulo="CPF *"
              value={form.documento}
              suspeito={cpfComErro}
              inputMode="numeric"
              maxLength={MAX_CPF_FORMATADO}
              placeholder="000.000.000-00"
              onChange={(e) => digitarComMascara("documento", e.target.value, aplicarMascaraCpf)}
              onKeyDown={(e) => {
                // Enter no documento busca POR DOCUMENTO (4.10)
                if (e.key === "Enter") {
                  e.preventDefault();
                  onBuscarDocumento(form.documento);
                }
              }}
              acessorio={
                <Botao
                  type="button"
                  variante="secundario"
                  onClick={() => onBuscarDocumento(form.documento)}
                  title="Buscar ultima visita por CPF"
                >
                  🔍
                </Botao>
              }
              dica={
                cpfComErro ? (
                  <span className="font-semibold text-erro-texto">CPF INVALIDO</span>
                ) : (
                  "Somente CPF. RG nao e aceito."
                )
              }
            />
            <Campo
              rotulo="Nome *"
              value={form.nome}
              onChange={(e) => alterar("nome", maiusculas(e.target.value))}
            />
            <Campo
              rotulo="Celular"
              value={form.celular}
              inputMode="tel"
              maxLength={MAX_CELULAR_FORMATADO}
              placeholder="(11) 98765-4321"
              onChange={(e) =>
                digitarComMascara("celular", e.target.value, aplicarMascaraCelular)
              }
            />
            <Campo
              rotulo="Empresa"
              value={form.empresa}
              onChange={(e) => alterar("empresa", maiusculas(e.target.value))}
            />
          </div>
        </fieldset>

        {/* ------------------------------------------------------------ VEICULO */}
        <fieldset className="rounded-md border border-borda p-3">
          <legend className="px-1 text-[11px] font-bold uppercase tracking-widest text-texto-suave">
            Veiculo
          </legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo
              rotulo="Placa"
              value={form.placa}
              maxLength={TAMANHO_PLACA}
              onChange={(e) => digitarComMascara("placa", e.target.value, aplicarMascaraPlaca)}
              onKeyDown={(e) => {
                // Enter na placa busca POR PLACA
                if (e.key === "Enter") {
                  e.preventDefault();
                  onBuscarPlaca(form.placa);
                }
              }}
              acessorio={
                <Botao
                  type="button"
                  variante="secundario"
                  onClick={() => onBuscarPlaca(form.placa)}
                  title="Buscar ultima visita por placa"
                >
                  🔍
                </Botao>
              }
              dica="LLL9999 ou LLL9L99. Deixe em branco para veiculo sem placa."
            />
            <Campo
              rotulo="Tipo do veiculo"
              value={form.tipoVeiculo}
              list="lista-tipos-veiculo"
              onChange={(e) => alterar("tipoVeiculo", maiusculas(e.target.value))}
            />
            <datalist id="lista-tipos-veiculo">
              {tipos.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            <Seletor
              rotulo="Prestador"
              value={form.prestador}
              onChange={(e) => alterar("prestador", e.target.value as EstadoEntrada["prestador"])}
              opcoes={OPCOES_SIM_NAO.map((o) => ({ valor: o.valor, rotulo: o.rotulo }))}
            />
            <Seletor
              rotulo="Agregado"
              value={form.agregado}
              onChange={(e) => alterar("agregado", e.target.value as EstadoEntrada["agregado"])}
              opcoes={OPCOES_SIM_NAO.map((o) => ({ valor: o.valor, rotulo: o.rotulo }))}
            />
          </div>
        </fieldset>

        {/* ------------------------------------------------------- ACOMPANHANTES */}
        <fieldset className="rounded-md border border-borda p-3">
          <legend className="px-1 text-[11px] font-bold uppercase tracking-widest text-texto-suave">
            Ajudantes
          </legend>
          <div className="flex flex-col gap-3">
            {form.acompanhantes.map((a, i) => {
              const suspeito = situacaoCpf(a.documento) === "invalido";
              return (
                <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
                  <Campo
                    rotulo={`CPF ${i + 1}`}
                    value={a.documento}
                    suspeito={suspeito}
                    inputMode="numeric"
                    maxLength={MAX_CPF_FORMATADO}
                    placeholder="000.000.000-00"
                    onChange={(e) => alterarAcompanhante(i, "documento", e.target.value)}
                  />
                  <Campo
                    rotulo={`Nome ${i + 1}`}
                    value={a.nome}
                    onChange={(e) => alterarAcompanhante(i, "nome", e.target.value)}
                  />
                  <div className="flex items-end">
                    <Botao
                      type="button"
                      variante="secundario"
                      onClick={() => removerAcompanhante(i)}
                      aria-label={`Remover ajudante ${i + 1}`}
                    >
                      ✕
                    </Botao>
                  </div>
                </div>
              );
            })}
            <div>
              <Botao
                type="button"
                variante="secundario"
                tamanho="pequeno"
                onClick={adicionarAcompanhante}
                disabled={form.acompanhantes.length >= MAX_ACOMPANHANTES}
              >
                + AJUDANTE
              </Botao>
              <span className="ml-2 text-xs text-texto-suave">
                {form.acompanhantes.length >= MAX_ACOMPANHANTES
                  ? `Maximo de ${MAX_ACOMPANHANTES} ajudantes por entrada.`
                  : "Lugares em branco sao ignorados; a ordem e compactada na gravacao."}
              </span>
            </div>
          </div>
        </fieldset>

        {mensagem ? <Aviso tom={mensagem.tom}>{mensagem.texto}</Aviso> : null}

        <Botao type="submit" tamanho="grande" disabled={salvando || ocupado}>
          {salvando ? "GRAVANDO..." : "SALVAR ENTRADA"}
        </Botao>
      </form>
    </Cartao>
  );
}
