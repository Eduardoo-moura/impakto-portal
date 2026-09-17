"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/client";
import {
  desfazerEntregaMercadoria,
  entregarMercadoria,
  registrarMercadoria,
} from "@/lib/portaria/acoes";
import { DIAS_NA_LISTA_MERCADORIA } from "@/lib/portaria/constantes";
import { formatarDataHora, hojeNoFuso, inicioDoDia, somarDias } from "@/lib/portaria/datas";
import { maiusculas } from "@/lib/portaria/mascaras";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";
import { Cartao } from "@/components/ui/Cartao";
import { Confirmacao, Modal } from "@/components/ui/Modal";
import { QrFoto } from "./QrFoto";
import type { MercadoriaRow } from "@/lib/tipos/database";

const CHEGADA_VAZIA = {
  destinatario: "",
  empresa: "",
  entregador: "",
  observacao: "",
  recebedor: "",
};

/**
 * Mercadorias que chegam na portaria para funcionarios (Frm_Mercadoria).
 * Unico campo obrigatorio: DESTINATARIO. Entregues aparecem em verde.
 */
export function TelaMercadorias({ iniciais }: { iniciais: MercadoriaRow[] }) {
  const supabase = supabaseNavegador();
  const [lista, setLista] = useState(iniciais);
  const [form, setForm] = useState(CHEGADA_VAZIA);
  const [somentePendentes, setSomentePendentes] = useState(false);
  const [dias, setDias] = useState(DIAS_NA_LISTA_MERCADORIA);
  const [aviso, setAviso] = useState<{ tom: "erro" | "sucesso"; texto: string } | null>(null);
  const [retirando, setRetirando] = useState<MercadoriaRow | null>(null);
  const [nomeRetirada, setNomeRetirada] = useState("");
  const [desfazendo, setDesfazendo] = useState<MercadoriaRow | null>(null);
  const [ocupado, setOcupado] = useState(false);
  /** Encomenda cujo QR de foto esta aberto (recem-cadastrada ou escolhida). */
  const [fotoDe, setFotoDe] = useState<{ id: number; destinatario: string } | null>(null);
  const [comFoto, setComFoto] = useState<Set<number>>(new Set());

  const recarregar = useCallback(async () => {
    const { data } = await supabase
      .from("portaria_mercadoria")
      .select("*")
      .gte("chegada_em", inicioDoDia(somarDias(hojeNoFuso(), -(dias - 1))))
      .order("chegada_em", { ascending: false })
      .limit(500);
    if (data) setLista(data as MercadoriaRow[]);
  }, [supabase, dias]);

  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  // marca na lista quem ja tem foto, sem baixar as imagens
  const recarregarFotos = useCallback(async () => {
    const { data } = await supabase
      .from("portaria_mercadoria_foto")
      .select("mercadoria_id")
      .limit(2000);
    setComFoto(new Set((data ?? []).map((f) => f.mercadoria_id)));
  }, [supabase]);

  useEffect(() => {
    void recarregarFotos();
  }, [recarregarFotos]);

  // `recarregar` muda junto com o filtro de dias. Sem a ref, cada tecla no
  // campo "Dias" derrubaria e recriaria o canal de tempo real.
  const recarregarRef = useRef(recarregar);
  useEffect(() => {
    recarregarRef.current = recarregar;
  });

  useEffect(() => {
    const canal = supabase
      .channel("portaria-mercadorias")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "portaria_mercadoria" },
        () => void recarregarRef.current(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(canal);
    };
  }, [supabase]);

  const visiveis = useMemo(
    () => (somentePendentes ? lista.filter((m) => !m.entregue_em) : lista),
    [lista, somentePendentes],
  );

  const pendentes = lista.filter((m) => !m.entregue_em).length;

  const registrar = async () => {
    setOcupado(true);
    const r = await registrarMercadoria(form);
    setOcupado(false);
    if (!r.ok) {
      setAviso({ tom: "erro", texto: r.erro ?? "Nao foi possivel registrar." });
      return;
    }
    const destinatario = form.destinatario;
    setForm(CHEGADA_VAZIA);
    setAviso({ tom: "sucesso", texto: "MERCADORIA REGISTRADA!" });
    await recarregar();

    // o pacote esta na mao agora: e a hora de fotografar
    if (r.dados?.id) setFotoDe({ id: r.dados.id, destinatario });
  };

  const confirmarRetirada = async () => {
    if (!retirando) return;
    setOcupado(true);
    const r = await entregarMercadoria(retirando.id, nomeRetirada);
    setOcupado(false);
    if (!r.ok) {
      setAviso({ tom: "erro", texto: r.erro ?? "Nao foi possivel dar baixa." });
      return;
    }
    setRetirando(null);
    setNomeRetirada("");
    setAviso({ tom: "sucesso", texto: "ENTREGA CONFIRMADA." });
    await recarregar();
  };

  const confirmarDesfazer = async () => {
    if (!desfazendo) return;
    setOcupado(true);
    const r = await desfazerEntregaMercadoria(desfazendo.id);
    setOcupado(false);
    setDesfazendo(null);
    if (!r.ok) {
      setAviso({ tom: "erro", texto: r.erro ?? "Nao foi possivel desfazer." });
      return;
    }
    setAviso({ tom: "sucesso", texto: "ENTREGA DESFEITA — registrada na auditoria." });
    await recarregar();
  };

  return (
    <main className="mx-auto grid w-full max-w-[1600px] grid-cols-1 gap-4 p-4 lg:grid-cols-[minmax(340px,420px)_1fr]">
      <Cartao titulo="Chegada de mercadoria">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void registrar();
          }}
        >
          <Campo
            rotulo="Destinatario *"
            value={form.destinatario}
            autoFocus
            onChange={(e) => setForm({ ...form, destinatario: maiusculas(e.target.value) })}
            dica="Para quem e a encomenda."
          />
          <Campo
            rotulo="Empresa / transportadora"
            value={form.empresa}
            onChange={(e) => setForm({ ...form, empresa: maiusculas(e.target.value) })}
          />
          <Campo
            rotulo="Entregador"
            value={form.entregador}
            onChange={(e) => setForm({ ...form, entregador: maiusculas(e.target.value) })}
            dica="Quem trouxe."
          />
          <Campo
            rotulo="Observacao"
            value={form.observacao}
            onChange={(e) => setForm({ ...form, observacao: maiusculas(e.target.value) })}
          />
          <Campo
            rotulo="Recebido por *"
            value={form.recebedor}
            onChange={(e) => setForm({ ...form, recebedor: maiusculas(e.target.value) })}
            dica="Seu nome: quem esta recebendo a mercadoria."
          />

          {aviso ? <Aviso tom={aviso.tom}>{aviso.texto}</Aviso> : null}

          <Botao type="submit" tamanho="grande" disabled={ocupado}>
            REGISTRAR CHEGADA
          </Botao>
        </form>
      </Cartao>

      <Cartao
        titulo={`Mercadorias — ${pendentes} na portaria`}
        densidade="compacto"
        acoes={
          <>
            <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-texto-2">
              <input
                type="checkbox"
                checked={somentePendentes}
                onChange={(e) => setSomentePendentes(e.target.checked)}
                className="h-4 w-4"
              />
              Somente pendentes
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-texto-2">
              Dias
              <input
                type="number"
                min={1}
                max={180}
                value={dias}
                onChange={(e) => setDias(Math.max(1, Number(e.target.value) || 1))}
                className="w-16 rounded border border-borda-forte px-2 py-1 text-sm"
              />
            </label>
          </>
        }
      >
        <div className="max-h-[70vh] overflow-auto rounded border border-borda">
          <table className="w-full border-collapse text-[15px]">
            <thead className="sticky top-0 z-10 bg-superficie-3 text-[11px] uppercase tracking-wider text-texto-2">
              <tr>
                <th className="px-2 py-2 text-left font-bold">Chegada</th>
                <th className="px-2 py-2 text-left font-bold">Destinatario</th>
                <th className="px-2 py-2 text-left font-bold">Empresa</th>
                <th className="px-2 py-2 text-left font-bold">Entregador</th>
                <th className="px-2 py-2 text-left font-bold">Recebido por</th>
                <th className="px-2 py-2 text-left font-bold">Entregue em</th>
                <th className="px-2 py-2 text-left font-bold">Retirado por</th>
                <th className="px-2 py-2 text-center font-bold">Foto</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {visiveis.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-3 py-8 text-center text-sm text-texto-suave">
                    Nenhuma mercadoria no periodo.
                  </td>
                </tr>
              ) : (
                visiveis.map((m) => (
                  <tr
                    key={m.id}
                    className={`border-t border-borda ${m.entregue_em ? "linha-entregue" : ""}`}
                  >
                    <td className="whitespace-nowrap px-2 py-1.5 tabular">
                      {formatarDataHora(m.chegada_em)}
                    </td>
                    <td className="px-2 py-1.5 font-semibold">{m.destinatario}</td>
                    <td className="px-2 py-1.5">{m.empresa_snapshot || "—"}</td>
                    <td className="px-2 py-1.5">{m.entregador || "—"}</td>
                    <td className="px-2 py-1.5">{m.recebedor || "—"}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular">
                      {m.entregue_em ? formatarDataHora(m.entregue_em) : "—"}
                    </td>
                    <td className="px-2 py-1.5">{m.retirado_por || "—"}</td>
                    <td className="px-2 py-1.5 text-center">
                      <Botao
                        tamanho="pequeno"
                        variante="secundario"
                        onClick={() => setFotoDe({ id: m.id, destinatario: m.destinatario })}
                        title={
                          comFoto.has(m.id)
                            ? "Ver as fotos ou anexar outra"
                            : "Anexar foto pelo celular"
                        }
                      >
                        {comFoto.has(m.id) ? "📷 ✓" : "📷"}
                      </Botao>
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right">
                      {m.entregue_em ? (
                        <Botao
                          tamanho="pequeno"
                          variante="secundario"
                          onClick={() => setDesfazendo(m)}
                        >
                          DESFAZER
                        </Botao>
                      ) : (
                        <Botao
                          tamanho="pequeno"
                          onClick={() => {
                            setRetirando(m);
                            setNomeRetirada("");
                          }}
                        >
                          RETIRAR
                        </Botao>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Cartao>

      {/* Dialogo do nome de quem retirou (Frm_RetiradaMercadoria) */}
      <Modal
        aberto={retirando !== null}
        titulo="Retirada de mercadoria"
        onFechar={() => setRetirando(null)}
        largura="max-w-md"
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setRetirando(null)}>
              CANCELAR
            </Botao>
            <Botao onClick={() => void confirmarRetirada()} disabled={ocupado}>
              CONFIRMAR RETIRADA
            </Botao>
          </>
        }
      >
        <p className="mb-3 text-sm text-texto-2">
          Encomenda de <strong>{retirando?.destinatario}</strong>, chegada em{" "}
          {formatarDataHora(retirando?.chegada_em)}.
        </p>
        <Campo
          rotulo="Retirado por *"
          value={nomeRetirada}
          onChange={(e) => setNomeRetirada(maiusculas(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void confirmarRetirada();
            }
          }}
        />
      </Modal>

      {fotoDe ? (
        <QrFoto
          aberto
          mercadoriaId={fotoDe.id}
          destinatario={fotoDe.destinatario}
          onFechar={() => {
            setFotoDe(null);
            void recarregarFotos();
          }}
        />
      ) : null}

      <Confirmacao
        aberto={desfazendo !== null}
        titulo="Desfazer entrega"
        perigo
        mensagem={`Desfazer a entrega de ${desfazendo?.destinatario ?? ""}? A operacao e reversivel, mas fica registrada na auditoria com quem havia retirado e quando.`}
        rotuloConfirmar="DESFAZER"
        onCancelar={() => setDesfazendo(null)}
        onConfirmar={() => void confirmarDesfazer()}
      />
    </main>
  );
}
