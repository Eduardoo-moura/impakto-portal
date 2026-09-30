"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/client";
import { criarSugestao, excluirSugestao } from "@/lib/sugestoes/acoes";
import {
  CLASSE_SITUACAO,
  rotuloSituacao,
  TEXTO_MAXIMO_SUGESTAO,
  TEXTO_MINIMO_SUGESTAO,
} from "@/lib/sugestoes/constantes";
import { formatarDataHora } from "@/lib/portaria/datas";
import type { SugestaoRow } from "@/lib/tipos/database";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Modal } from "@/components/ui/Modal";

type MinhaSugestao = Pick<
  SugestaoRow,
  "id" | "modulo" | "texto" | "situacao" | "resposta" | "respondida_em" | "criado_em"
>;

/**
 * Fechado no X, o botao some ate o proximo login. O que se guarda e o horario
 * do login atual: entrar de novo ou trocar de turno muda esse horario, e o
 * botao volta - quem fechou para limpar a tela nao perde o canal de vez.
 */
const CHAVE_OCULTO = "portal:sugestao-oculta";

/**
 * A portaria tem o farol da API de motoristas no canto inferior esquerdo
 * (IndicadorCadastro). La o botao fica em cima dele, so com o icone e do
 * tamanho do farol - a tela do balcao ja e cheia. No resto, ocupa o canto com
 * o rotulo.
 */
const PREFIXO_COM_FAROL = "/portaria";

/**
 * Botao flutuante de sugestao, em toda tela logada (vem junto da BarraSuperior).
 * Quem sugere acompanha as proprias sugestoes e a resposta na aba MINHAS.
 */
export function BotaoSugestao() {
  const pagina = usePathname();
  const [login, setLogin] = useState<{ userId: string; marca: string } | null>(null);
  const [visivel, setVisivel] = useState(false);
  const [aberto, setAberto] = useState(false);
  const [aba, setAba] = useState<"nova" | "minhas">("nova");
  const [texto, setTexto] = useState("");
  const [mensagem, setMensagem] = useState<{ tom: "erro" | "sucesso"; texto: string } | null>(
    null,
  );
  const [minhas, setMinhas] = useState<MinhaSugestao[] | null>(null);
  const [confirmandoId, setConfirmandoId] = useState<number | null>(null);
  const [pendente, iniciar] = useTransition();

  // comeca escondido e so aparece depois de saber se foi fechado neste login:
  // assim nao pisca na tela de quem fechou
  useEffect(() => {
    void supabaseNavegador()
      .auth.getSession()
      .then(({ data }) => {
        const usuario = data.session?.user;
        if (!usuario) return;
        const marca = usuario.last_sign_in_at ?? "";
        let oculto = false;
        try {
          oculto = marca !== "" && localStorage.getItem(CHAVE_OCULTO) === marca;
        } catch {
          /* sem armazenamento: o botao simplesmente aparece */
        }
        setLogin({ userId: usuario.id, marca });
        setVisivel(!oculto);
      });
  }, []);

  const carregarMinhas = useCallback(async () => {
    if (!login) return;
    const { data } = await supabaseNavegador()
      .from("sugestao")
      .select("id, modulo, texto, situacao, resposta, respondida_em, criado_em")
      // o administrador enxerga todas pelo RLS; esta aba e so de quem escreveu
      .eq("autor_id", login.userId)
      .order("criado_em", { ascending: false })
      .limit(50);
    setMinhas((data ?? []) as MinhaSugestao[]);
  }, [login]);

  const abrir = () => {
    setAberto(true);
    setMensagem(null);
    setConfirmandoId(null);
    void carregarMinhas();
  };

  const esconder = () => {
    try {
      if (login?.marca) localStorage.setItem(CHAVE_OCULTO, login.marca);
    } catch {
      /* sem armazenamento: some so ate recarregar a pagina */
    }
    setVisivel(false);
  };

  const enviar = () => {
    const t = texto.trim();
    if (t.length < TEXTO_MINIMO_SUGESTAO) {
      setMensagem({
        tom: "erro",
        texto: `Escreva pelo menos ${TEXTO_MINIMO_SUGESTAO} caracteres.`,
      });
      return;
    }
    iniciar(async () => {
      const r = await criarSugestao({ texto: t, pagina });
      if (!r.ok) {
        setMensagem({ tom: "erro", texto: r.erro ?? "Nao foi possivel enviar." });
        return;
      }
      setTexto("");
      setMensagem({ tom: "sucesso", texto: "Obrigado! A sugestao foi enviada para a administracao." });
      setAba("minhas");
      await carregarMinhas();
    });
  };

  const excluir = (id: number) =>
    iniciar(async () => {
      const r = await excluirSugestao(id);
      setConfirmandoId(null);
      setMensagem(
        r.ok
          ? { tom: "sucesso", texto: "Sugestao excluida." }
          : { tom: "erro", texto: r.erro ?? "Nao foi possivel excluir." },
      );
      await carregarMinhas();
    });

  if (!visivel) return null;

  const naPortaria = pagina.startsWith(PREFIXO_COM_FAROL);

  const classeAba = (ativa: boolean) =>
    `-mb-px border-b-2 px-3 py-2 text-xs font-bold uppercase tracking-wider ${
      ativa
        ? "border-marca-500 text-marca-contraste"
        : "border-transparent text-texto-suave hover:text-texto"
    }`;

  return (
    <>
      <div className={`sem-impressao fixed left-4 z-40 ${naPortaria ? "bottom-14" : "bottom-4"}`}>
        <button
          type="button"
          onClick={abrir}
          title="Mandar uma sugestao sobre o sistema"
          aria-label="Mandar uma sugestao sobre o sistema"
          className={`flex items-center rounded-full border border-borda bg-superficie text-sm font-bold uppercase tracking-wider text-marca-contraste shadow-lg transition hover:bg-superficie-2 ${
            naPortaria ? "h-12 w-12 justify-center" : "gap-2 py-2 pl-4 pr-5"
          }`}
        >
          <span aria-hidden className="text-xl leading-none">
            💡
          </span>
          {naPortaria ? null : "Sugestao"}
        </button>
        <button
          type="button"
          onClick={esconder}
          title="Esconder ate o proximo login"
          aria-label="Esconder o botao de sugestao ate o proximo login"
          className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full border border-borda bg-superficie text-[10px] font-bold text-texto-suave shadow hover:bg-superficie-3 hover:text-texto"
        >
          ✕
        </button>
      </div>

      <Modal
        aberto={aberto}
        titulo="Sugestao para o sistema"
        onFechar={() => setAberto(false)}
        largura="max-w-xl"
        rodape={
          aba === "nova" ? (
            <>
              <Botao type="button" variante="secundario" onClick={() => setAberto(false)}>
                CANCELAR
              </Botao>
              <Botao type="button" disabled={pendente} onClick={enviar}>
                {pendente ? "ENVIANDO..." : "ENVIAR SUGESTAO"}
              </Botao>
            </>
          ) : (
            <Botao type="button" variante="secundario" onClick={() => setAberto(false)}>
              FECHAR
            </Botao>
          )
        }
      >
        <div className="mb-3 flex gap-1 border-b border-borda" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={aba === "nova"}
            className={classeAba(aba === "nova")}
            onClick={() => setAba("nova")}
          >
            Nova
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={aba === "minhas"}
            className={classeAba(aba === "minhas")}
            onClick={() => setAba("minhas")}
          >
            Minhas{minhas && minhas.length > 0 ? ` (${minhas.length})` : ""}
          </button>
        </div>

        {mensagem ? (
          <Aviso tom={mensagem.tom} className="mb-3">
            {mensagem.texto}
          </Aviso>
        ) : null}

        {aba === "nova" ? (
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
              O que poderia ser melhor?
            </span>
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={6}
              maxLength={TEXTO_MAXIMO_SUGESTAO}
              placeholder="Ex.: na tela de mercadorias, mostrar tambem o telefone de quem vai retirar."
              className="w-full resize-y rounded-md border border-borda-forte bg-superficie px-3 py-2 text-base text-texto placeholder:text-texto-fraco focus:border-marca-500"
            />
            <span className="flex flex-wrap justify-between gap-2 text-xs text-texto-suave">
              <span>
                Enviada a partir de <strong className="text-texto-2">{pagina}</strong>. So a
                administracao do sistema le.
              </span>
              <span className="tabular">
                {texto.length}/{TEXTO_MAXIMO_SUGESTAO}
              </span>
            </span>
          </label>
        ) : minhas === null ? (
          <p className="py-6 text-center text-sm text-texto-suave">Carregando...</p>
        ) : minhas.length === 0 ? (
          <p className="py-6 text-center text-sm text-texto-suave">
            Voce ainda nao mandou nenhuma sugestao.
          </p>
        ) : (
          <ul className="flex max-h-[55vh] flex-col gap-2 overflow-y-auto">
            {minhas.map((m) => (
              <li key={m.id} className="rounded-md border border-borda bg-superficie-2 p-3">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs uppercase tracking-wider text-texto-suave">
                  <span>
                    {formatarDataHora(m.criado_em)} · {m.modulo}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${CLASSE_SITUACAO[m.situacao]}`}
                  >
                    {rotuloSituacao(m.situacao)}
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-sm text-texto">{m.texto}</p>
                {m.resposta ? (
                  <div className="mt-2 rounded border-l-4 border-marca-500 bg-superficie px-3 py-2">
                    <span className="block text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                      Resposta · {formatarDataHora(m.respondida_em)}
                    </span>
                    <p className="whitespace-pre-wrap text-sm text-texto-2">{m.resposta}</p>
                  </div>
                ) : null}
                {/* so enquanto a administracao nao mexeu: depois, a resposta nao
                    pode sumir sem rastro (o banco repete a regra) */}
                {m.situacao === "NOVA" && !m.respondida_em ? (
                  <div className="mt-2 flex items-center justify-end gap-2 text-xs">
                    {confirmandoId === m.id ? (
                      <>
                        <span className="text-texto-2">Excluir esta sugestao?</span>
                        <Botao
                          type="button"
                          variante="secundario"
                          tamanho="pequeno"
                          onClick={() => setConfirmandoId(null)}
                        >
                          NAO
                        </Botao>
                        <Botao
                          type="button"
                          variante="perigo"
                          tamanho="pequeno"
                          disabled={pendente}
                          onClick={() => excluir(m.id)}
                        >
                          EXCLUIR
                        </Botao>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmandoId(m.id)}
                        className="font-semibold text-erro-texto hover:underline"
                      >
                        Excluir
                      </button>
                    )}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
