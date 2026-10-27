"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/client";
import { Botao } from "@/components/ui/Botao";
import {
  doFusoParaInstante,
  formatarDataHoraSegundos,
  permanencia,
  SEM_DATA,
} from "@/lib/portaria/datas";
import { formatarCelular, formatarDocumento, maiusculas } from "@/lib/portaria/mascaras";
import { FUSO_PORTARIA } from "@/lib/portaria/constantes";
import { Campo } from "@/components/ui/Campo";
import { Aviso } from "@/components/ui/Aviso";
import { Modal } from "@/components/ui/Modal";
import { urlDaFoto } from "@/lib/portaria/fotoMotorista";

/** Motivos comuns, para o porteiro nao ter de escrever com pressa. */
const MOTIVOS = [
  "QUEDA DE ENERGIA",
  "SISTEMA INDISPONIVEL",
  "INTERNET FORA DO AR",
  "REGISTRO ESQUECIDO",
];

/** `datetime-local` devolve hora de parede do navegador; vale a da portaria. */
function paraInstanteDaPortaria(valor: string): string {
  const [data, hora] = valor.split("T");
  if (!data || !hora) return "";
  const [a, m, d] = data.split("-").map(Number);
  const [h, min] = hora.split(":").map(Number);
  return doFusoParaInstante(a, m, d, h, min, 0, FUSO_PORTARIA).toISOString();
}

/** Momento atual no formato que o `datetime-local` aceita, no fuso da portaria. */
function agoraParaCampo(): string {
  const partes = new Intl.DateTimeFormat("sv-SE", {
    timeZone: FUSO_PORTARIA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
  return partes.replace(" ", "T");
}

interface Acompanhante {
  nome_snapshot: string;
  documento_snapshot: string | null;
  ordem: number;
}

interface AcessoCompleto {
  id: number;
  nome_snapshot: string;
  documento_snapshot: string;
  celular_snapshot: string | null;
  placa_snapshot: string | null;
  tipo_veiculo_snapshot: string | null;
  empresa_snapshot: string | null;
  prestador: boolean | null;
  agregado: boolean | null;
  entrada_em: string | null;
  saida_em: string | null;
  usuario_entrada_login: string | null;
  usuario_saida_login: string | null;
  origem: string;
  legado_id: number | null;
  criado_em: string;
  acompanhantes: Acompanhante[];
  /** A foto que valia quando a pessoa entrou - nao a de hoje. */
  foto: { caminho: string; criado_em: string } | null;
}

const COLUNAS =
  "id, nome_snapshot, documento_snapshot, celular_snapshot, placa_snapshot, tipo_veiculo_snapshot, empresa_snapshot, prestador, agregado, entrada_em, saida_em, usuario_entrada_login, usuario_saida_login, origem, legado_id, criado_em, acompanhantes:portaria_acesso_acompanhante(nome_snapshot, documento_snapshot, ordem), foto:portaria_pessoa_foto!pessoa_foto_id(caminho, criado_em)";

const simNao = (v: boolean | null) =>
  v === null ? "não informado" : v ? "SIM" : "NÃO";

function Linha({ rotulo, valor }: { rotulo: string; valor: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-borda py-1.5 last:border-0">
      <dt className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
        {rotulo}
      </dt>
      <dd className="text-right text-sm font-medium text-texto">{valor}</dd>
    </div>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="rounded-md border border-borda bg-superficie-2 p-3">
      <h3 className="mb-1 text-[11px] font-black uppercase tracking-widest text-marca-contraste">
        {titulo}
      </h3>
      <dl>{children}</dl>
    </section>
  );
}

/**
 * Painel lateral com o registro completo do acesso.
 *
 * A grade mostra o que cabe numa linha; aqui esta tudo o que a portaria gravou
 * naquele momento, inclusive o que a grade esconde: quem deu a saida, a origem
 * do registro e os ajudantes com documento.
 *
 * Os valores exibidos sao os SNAPSHOTS - o que foi digitado no momento do
 * acesso, nao o cadastro de hoje. Um registro de portaria e documento
 * historico: se a pessoa mudou de empresa, o acesso do ano passado tem de
 * continuar mostrando a empresa antiga (PROJETO-WEB 6.3).
 */
export function DetalheAcesso({
  acessoId,
  onFechar,
  onSaida,
  onExcluir,
}: {
  acessoId: number | null;
  onFechar: () => void;
  onSaida?: (
    id: number,
    ajuste?: { saidaEm?: string; motivo?: string },
  ) => Promise<{ ok: boolean; erro?: string }> | void;
  /** So chega aqui para o administrador: sem ela, o botao nem aparece. */
  onExcluir?: (id: number, motivo: string) => Promise<{ ok: boolean; erro?: string }>;
}) {
  const supabase = supabaseNavegador();
  const painel = useRef<HTMLElement>(null);
  const [acesso, setAcesso] = useState<AcessoCompleto | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [ajustando, setAjustando] = useState(false);
  const [quando, setQuando] = useState("");
  const [motivo, setMotivo] = useState("");
  const [erroSaida, setErroSaida] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const [urlFoto, setUrlFoto] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [motivoExclusao, setMotivoExclusao] = useState("");
  /** Foto aberta em tamanho grande, na propria tela. */
  const [ampliada, setAmpliada] = useState(false);

  /**
   * So a leitura mais recente escreve na tela. Abrir um registro e ja abrir
   * outro dispara duas cargas, e a URL da foto e um segundo `await`: sem esta
   * trava, a foto que chegasse por ultimo - a do registro anterior - ficaria
   * no painel ao lado dos dados de outra pessoa. Rosto trocado no portao e
   * pior do que painel vazio.
   */
  const leituraAtual = useRef(0);

  const carregar = useCallback(async () => {
    if (acessoId === null) return;
    const leitura = ++leituraAtual.current;
    setCarregando(true);
    const { data } = await supabase
      .from("portaria_acesso")
      .select(COLUNAS)
      .eq("id", acessoId)
      .maybeSingle();
    if (leitura !== leituraAtual.current) return;

    const registro = (data as unknown as AcessoCompleto) ?? null;
    setAcesso(registro);
    const url = registro?.foto ? await urlDaFoto(registro.foto.caminho) : null;
    if (leitura !== leituraAtual.current) return;

    setUrlFoto(url);
    setCarregando(false);
  }, [supabase, acessoId]);

  useEffect(() => {
    setAcesso(null);
    setUrlFoto(null);
    setAjustando(false);
    setMotivo("");
    setExcluindo(false);
    setMotivoExclusao("");
    setAmpliada(false);
    setErroSaida(null);
    setQuando(agoraParaCampo());
    void carregar();
  }, [carregar]);

  // onFechar costuma ser arrow inline, recriada a cada render do pai: guardar
  // em ref evita reassinar os ouvintes a cada tecla digitada la fora. Pelo
  // mesmo motivo `ampliada` entra em ref: os ouvintes so a consultam.
  const fechar = useRef(onFechar);
  const fotoAmpliada = useRef(ampliada);
  useEffect(() => {
    fechar.current = onFechar;
    fotoAmpliada.current = ampliada;
  });

  useEffect(() => {
    if (acessoId === null) return;

    // Com a foto ampliada por cima, Esc e clique fora sao dela: fecham so a
    // ampliacao e o painel continua onde estava.
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !fotoAmpliada.current) fechar.current();
    };

    /**
     * Clique fora fecha - sem engolir o clique.
     *
     * Um ouvinte no documento, e nao uma capa transparente por cima da tela: o
     * painel nao e modal, a grade continua util atras dele. Com a capa, o
     * primeiro clique so serviria para fechar.
     *
     * `click`, nao `mousedown`: fechando no botao do mouse descendo, a tela se
     * reajustava antes de o clique terminar, o alvo saia de baixo do cursor e o
     * clique se perdia - marcar "ocultar saidas" com o painel aberto nao
     * funcionava. No `click` o controle ja fez o que tinha de fazer.
     *
     * Por isso mesmo o alvo pode ja ter saido do DOM: "Excluir registro" e
     * "Informar outro horario" se trocam pelo formulario no proprio clique, e
     * o React renderiza antes deste ouvinte. Com `contains` o alvo solto
     * parecia "fora" e o painel fechava - o Excluir nunca abria. O
     * composedPath e o caminho do momento do clique, com o elemento ainda la.
     */
    const aoClicar = (e: MouseEvent) => {
      if (fotoAmpliada.current) return;
      const caminho = e.composedPath();
      if (painel.current && caminho.includes(painel.current)) return;
      // Clique numa grade que abre detalhe nao fecha: o proprio clique ja troca
      // o registro exibido. Fechar aqui faria a tela reajustar no meio do
      // caminho e o clique nunca chegaria na linha.
      if (caminho.some((n) => n instanceof Element && n.hasAttribute("data-abre-detalhe"))) return;
      fechar.current();
    };

    document.addEventListener("keydown", aoTeclar);
    document.addEventListener("click", aoClicar);
    return () => {
      document.removeEventListener("keydown", aoTeclar);
      document.removeEventListener("click", aoClicar);
    };
  }, [acessoId]);

  /**
   * Grava a saida. Sem ajuste, e o horario de agora - o caminho de sempre.
   * Com ajuste, manda o horario informado e o motivo; o banco recusa futuro,
   * recusa anterior a entrada e audita como SAIDA AJUSTADA.
   */
  const registrar = async (comAjuste = false) => {
    if (!acesso || !onSaida) return;
    setErroSaida(null);

    if (comAjuste && !quando) {
      setErroSaida("Informe o horario da saida.");
      return;
    }

    setGravando(true);
    const r = await onSaida(
      acesso.id,
      comAjuste ? { saidaEm: paraInstanteDaPortaria(quando), motivo } : undefined,
    );
    setGravando(false);

    if (r && !r.ok) {
      setErroSaida(r.erro ?? "Nao foi possivel registrar a saida.");
      return;
    }
    fechar.current();
  };

  /** Exclusao definitiva. O banco confere o administrador e audita o registro inteiro. */
  const excluir = async () => {
    if (!acesso || !onExcluir) return;
    setErroSaida(null);
    setGravando(true);
    const r = await onExcluir(acesso.id, motivoExclusao);
    setGravando(false);

    if (!r.ok) {
      setErroSaida(r.erro ?? "Nao foi possivel excluir o registro.");
      return;
    }
    fechar.current();
  };

  if (acessoId === null) return null;

  const dentro = acesso && !acesso.saida_em;
  const ajudantes = (acesso?.acompanhantes ?? []).slice().sort((a, b) => a.ordem - b.ordem);

  return (
    <>
      {/* Escurece so em tela estreita, onde os dois nao cabem lado a lado. No
          balcao a grade continua visivel - e o clique fora fecha do mesmo
          jeito, pelo ouvinte acima. */}
      <div
        className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
        role="presentation"
      />

      <aside
        ref={painel}
        aria-label="Detalhes do acesso"
        className="sem-impressao fixed right-0 top-0 z-50 flex h-full w-[min(26rem,100vw)] flex-col border-l border-borda bg-superficie shadow-2xl"
      >
        <header className="flex items-center justify-between gap-2 border-b border-borda px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-black uppercase tracking-wide text-texto">
              {acesso?.nome_snapshot ?? "Carregando..."}
            </p>
            <p className="text-xs text-texto-suave">
              Registro #{acessoId}
              {acesso?.origem === "MIGRACAO_DESKTOP" ? " · migrado do desktop" : ""}
            </p>
          </div>
          <Botao variante="fantasma" tamanho="pequeno" onClick={onFechar} aria-label="Fechar">
            ✕
          </Botao>
        </header>

        <div className="flex-1 overflow-y-auto p-3">
          {carregando && !acesso ? (
            <p className="py-8 text-center text-sm text-texto-suave">Carregando...</p>
          ) : !acesso ? (
            <p className="py-8 text-center text-sm text-texto-suave">
              Registro nao encontrado.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              <div
                className={`rounded-md px-3 py-2 text-sm font-bold ${
                  dentro ? "bg-atencao-tenue text-atencao-texto" : "bg-ok-tenue text-ok-texto"
                }`}
              >
                {dentro ? "Ainda dentro da planta" : "Saida registrada"}
                <span className="ml-2 font-normal">
                  {permanencia(acesso.entrada_em, acesso.saida_em)}
                </span>
              </div>

              {/* O motorista vem primeiro: quem abre este painel esta
                  conferindo QUEM entrou. A foto grande e o ponto da tela -
                  o porteiro compara o rosto com quem esta na frente dele. */}
              <Bloco titulo="Motorista">
                {urlFoto && acesso.foto ? (
                  // Amplia AQUI, sem abrir outra aba: a portaria trabalha numa
                  // tela so, e aba nova deixa o porteiro perdido no navegador.
                  <button
                    type="button"
                    onClick={() => setAmpliada(true)}
                    title={`Foto registrada em ${formatarDataHoraSegundos(acesso.foto.criado_em)} — clique para ampliar`}
                    className="mb-2 block w-full cursor-zoom-in"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={urlFoto}
                      alt={`Foto de ${acesso.nome_snapshot}`}
                      className="h-64 w-full rounded-md border border-borda bg-superficie-3 object-cover"
                    />
                  </button>
                ) : (
                  <p className="mb-2 flex h-24 items-center justify-center rounded-md border border-dashed border-borda bg-superficie-3 text-sm text-texto-suave">
                    Sem foto registrada
                  </p>
                )}
                <Linha rotulo="Nome" valor={acesso.nome_snapshot} />
                <Linha
                  rotulo="CPF"
                  valor={
                    <span className="tabular">
                      {formatarDocumento(acesso.documento_snapshot) || "—"}
                    </span>
                  }
                />
                <Linha
                  rotulo="Celular"
                  valor={acesso.celular_snapshot ? formatarCelular(acesso.celular_snapshot) : "—"}
                />
              </Bloco>

              {/* Veiculo logo abaixo do motorista: a conferencia no portao e
                  rosto, depois placa. Horarios e quem digitou vem depois. */}
              <Bloco titulo="Veiculo">
                <Linha
                  rotulo="Placa"
                  valor={<span className="font-bold">{acesso.placa_snapshot || "—"}</span>}
                />
                <Linha rotulo="Tipo" valor={acesso.tipo_veiculo_snapshot || "—"} />
                <Linha rotulo="Prestador" valor={simNao(acesso.prestador)} />
                <Linha rotulo="Agregado" valor={simNao(acesso.agregado)} />
              </Bloco>

              <Bloco titulo={`Ajudantes (${ajudantes.length})`}>
                {ajudantes.length === 0 ? (
                  <p className="py-1 text-sm text-texto-suave">Nenhum ajudante registrado.</p>
                ) : (
                  ajudantes.map((a) => (
                    <Linha
                      key={a.ordem}
                      rotulo={`Ajudante ${a.ordem}`}
                      valor={
                        <span>
                          {a.nome_snapshot}
                          {a.documento_snapshot ? (
                            <span className="block text-xs font-normal text-texto-suave tabular">
                              {formatarDocumento(a.documento_snapshot)}
                            </span>
                          ) : null}
                        </span>
                      }
                    />
                  ))
                )}
              </Bloco>

              <Bloco titulo="Empresa">
                <Linha rotulo="Empresa" valor={acesso.empresa_snapshot || "—"} />
              </Bloco>

              <Bloco titulo="Movimento">
                <Linha
                  rotulo="Entrada"
                  valor={
                    acesso.entrada_em ? formatarDataHoraSegundos(acesso.entrada_em) : SEM_DATA
                  }
                />
                <Linha rotulo="Registrada por" valor={acesso.usuario_entrada_login || "—"} />
                <Linha
                  rotulo="Saida"
                  valor={acesso.saida_em ? formatarDataHoraSegundos(acesso.saida_em) : "—"}
                />
                <Linha rotulo="Saida por" valor={acesso.usuario_saida_login || "—"} />
              </Bloco>

              <Bloco titulo="Registro">
                <Linha rotulo="Criado em" valor={formatarDataHoraSegundos(acesso.criado_em)} />
                <Linha
                  rotulo="Origem"
                  valor={acesso.origem === "WEB" ? "Sistema web" : "Migracao do desktop"}
                />
                {acesso.legado_id ? (
                  <Linha rotulo="ID no desktop" valor={acesso.legado_id} />
                ) : null}
              </Bloco>
            </div>
          )}
        </div>

        {acesso && ((dentro && onSaida) || onExcluir) ? (
          <footer className="border-t border-borda bg-superficie-2 p-3">
            {erroSaida ? (
              <Aviso tom="erro" className="mb-2">
                {erroSaida}
              </Aviso>
            ) : null}

            {excluindo ? (
              <div className="flex flex-col gap-2">
                <Aviso tom="erro">
                  Excluir apaga o registro da grade e dos relatorios. Se a entrada veio de
                  uma visita agendada, a visita sai da agenda tambem. E definitivo e fica
                  registrado na auditoria como ACESSO EXCLUIDO.
                </Aviso>
                <Campo
                  rotulo="Motivo da exclusao *"
                  value={motivoExclusao}
                  onChange={(e) => setMotivoExclusao(maiusculas(e.target.value))}
                  dica="Ex.: ENTRADA DUPLICADA, REGISTRO DE TESTE."
                />
                <div className="flex gap-2">
                  <Botao
                    variante="secundario"
                    className="flex-1"
                    onClick={() => setExcluindo(false)}
                  >
                    VOLTAR
                  </Botao>
                  <Botao
                    variante="perigo"
                    className="flex-1"
                    disabled={gravando || !motivoExclusao.trim()}
                    onClick={() => void excluir()}
                  >
                    {gravando ? "..." : "EXCLUIR"}
                  </Botao>
                </div>
              </div>
            ) : !(dentro && onSaida) ? null : !ajustando ? (
              <>
                <Botao
                  tamanho="grande"
                  className="w-full"
                  disabled={gravando}
                  onClick={() => void registrar()}
                >
                  {gravando ? "REGISTRANDO..." : "SAIDA AGORA"}
                </Botao>
                {/* A energia cai e o computador volta depois: o veiculo ja saiu
                    e `agora` seria um horario que nao aconteceu. */}
                <button
                  type="button"
                  onClick={() => {
                    setQuando(agoraParaCampo());
                    setAjustando(true);
                    setErroSaida(null);
                  }}
                  className="mt-2 w-full text-xs font-semibold text-marca-link hover:underline"
                >
                  Informar outro horario de saida
                </button>
              </>
            ) : (
              <div className="flex flex-col gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                    Saiu em
                  </span>
                  <input
                    type="datetime-local"
                    value={quando}
                    max={agoraParaCampo()}
                    onChange={(e) => setQuando(e.target.value)}
                    className="rounded-md border border-borda-forte bg-superficie px-3 py-2 text-base"
                  />
                </label>

                <Campo
                  rotulo="Motivo do ajuste *"
                  value={motivo}
                  list="motivos-ajuste"
                  onChange={(e) => setMotivo(maiusculas(e.target.value))}
                  dica="Fica registrado na auditoria como SAIDA AJUSTADA."
                />
                <datalist id="motivos-ajuste">
                  {MOTIVOS.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>

                <div className="flex gap-2">
                  <Botao
                    variante="secundario"
                    className="flex-1"
                    onClick={() => setAjustando(false)}
                  >
                    VOLTAR
                  </Botao>
                  <Botao
                    className="flex-1"
                    disabled={gravando || !motivo.trim()}
                    onClick={() => void registrar(true)}
                  >
                    {gravando ? "..." : "CONFIRMAR"}
                  </Botao>
                </div>
              </div>
            )}

            {onExcluir && !excluindo && !ajustando ? (
              <button
                type="button"
                onClick={() => {
                  setMotivoExclusao("");
                  setExcluindo(true);
                  setErroSaida(null);
                }}
                className={`w-full text-xs font-semibold text-red-600 hover:underline ${
                  dentro && onSaida ? "mt-2" : ""
                }`}
              >
                Excluir registro (administrador)
              </button>
            ) : null}
          </footer>
        ) : null}
      </aside>

      {/* Ampliacao na propria janela. O porteiro fecha no X, no Esc ou clicando
          fora, e volta exatamente para onde estava - sem aba nova nem sair da
          tela de movimento. */}
      <Modal
        aberto={ampliada && !!urlFoto}
        titulo={acesso?.nome_snapshot ?? "Foto do motorista"}
        onFechar={() => setAmpliada(false)}
        largura="max-w-6xl"
      >
        {urlFoto ? (
          <div className="flex flex-col gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={urlFoto}
              alt={`Foto de ${acesso?.nome_snapshot ?? "motorista"}`}
              // 80vh e o que sobra sob o cabecalho do modal sem gerar rolagem
              className="max-h-[80vh] min-h-[50vh] w-full rounded-md border border-borda bg-superficie-3 object-contain"
            />
            {acesso?.foto ? (
              <p className="text-center text-xs text-texto-suave">
                Foto registrada em {formatarDataHoraSegundos(acesso.foto.criado_em)}
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </>
  );
}
