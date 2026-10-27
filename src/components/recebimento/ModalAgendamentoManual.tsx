"use client";

import { useEffect, useState, useTransition } from "react";
import {
  buscarFornecedorPorCnpj,
  consultarHorarios,
  criarRecebimento,
} from "@/lib/recebimento/acoes";
import type { ParametrosRecebimento } from "@/lib/recebimento/dados";
import { ROTULO_MOTIVO_SLOT } from "@/lib/recebimento/constantes";
import { aplicarMascaraCnpj, MAX_CNPJ_FORMATADO } from "@/lib/recebimento/documento";
import { ajudantesPara, horaCurta } from "@/lib/recebimento/regras";
import {
  aplicarMascaraCelular,
  aplicarMascaraPlaca,
  MAX_CELULAR_FORMATADO,
  TAMANHO_PLACA,
} from "@/lib/portaria/mascaras";
import { hojeNoFuso } from "@/lib/portaria/datas";
import type { SlotRecebimentoDb } from "@/lib/tipos/database";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo, Seletor } from "@/components/ui/Campo";
import { Modal } from "@/components/ui/Modal";

const VAZIO = {
  cnpjEmpresa: "",
  empresa: "",
  carroProprio: false,
  transportadora: "",
  cnpjTransportadora: "",
  motorista: "",
  telefone: "",
  tipoVeiculoId: "",
  volumes: "",
  placa: "",
  data: "",
  hora: "",
  numeroPedido: "",
  notaFiscal: "",
  jaChegou: false,
};

type Encontrado = { id: number; codigo_erp: string; razao_social: string; cidade: string | null; uf: string | null };

/**
 * Agendamento manual (telefone, balcao, chegada sem aviso). Diferencas para o
 * portal, todas da especificacao: sem antecedencia de 24 h, so motorista e
 * documentos opcionais, e a busca do fornecedor pelo CNPJ na base do ERP.
 *
 * "Veiculo ja chegou" (D-04): no prototipo o manual com horario passado era
 * criado e apagado na leitura seguinte. Aqui ele nasce no patio.
 */
export function ModalAgendamentoManual({
  aberto,
  parametros,
  onFechar,
  onCriado,
}: {
  aberto: boolean;
  parametros: ParametrosRecebimento;
  onFechar: () => void;
  onCriado: (protocolo: string, status: string) => void;
}) {
  const [form, setForm] = useState(VAZIO);
  const [encontrado, setEncontrado] = useState<Encontrado | null>(null);
  const [buscaCnpj, setBuscaCnpj] = useState<"" | "achou" | "nao-achou">("");
  const [slots, setSlots] = useState<SlotRecebimentoDb[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();

  useEffect(() => {
    if (!aberto) {
      setForm(VAZIO);
      setEncontrado(null);
      setBuscaCnpj("");
      setSlots([]);
      setErro(null);
    }
  }, [aberto]);

  const alterar = <K extends keyof typeof VAZIO>(campo: K, valor: (typeof VAZIO)[K]) =>
    setForm((f) => ({ ...f, [campo]: valor }));

  const tipo = parametros.tipos.find((t) => String(t.id) === form.tipoVeiculoId);
  const volumes = Number(form.volumes) || 0;
  const ajud = ajudantesPara(tipo, volumes, parametros.config);

  // grade do dia para o veiculo escolhido
  useEffect(() => {
    if (!aberto || form.jaChegou || !form.data || !form.tipoVeiculoId) {
      setSlots([]);
      return;
    }
    let vivo = true;
    void consultarHorarios(form.data, Number(form.tipoVeiculoId), false).then((r) => {
      if (!vivo) return;
      setSlots(r.ok ? (r.dados ?? []) : []);
      if (!r.ok) setErro(r.erro ?? null);
    });
    return () => {
      vivo = false;
    };
  }, [aberto, form.data, form.tipoVeiculoId, form.jaChegou]);

  const procurarCnpj = async () => {
    if (form.cnpjEmpresa.replace(/\D/g, "").length < 11) {
      setEncontrado(null);
      setBuscaCnpj("");
      return;
    }
    const r = await buscarFornecedorPorCnpj(form.cnpjEmpresa);
    if (r.ok && r.dados) {
      setEncontrado(r.dados);
      setBuscaCnpj("achou");
      alterar("empresa", r.dados.razao_social);
    } else {
      setEncontrado(null);
      setBuscaCnpj("nao-achou");
    }
  };

  const enviar = () => {
    setErro(null);
    if (!form.empresa.trim()) return setErro("Informe a empresa (fornecedor).");
    if (!form.carroProprio && !form.transportadora.trim()) {
      return setErro("Informe a transportadora ou marque carro próprio.");
    }
    if (!form.tipoVeiculoId) return setErro("Selecione o veículo.");
    if (volumes < 1) return setErro("Informe a quantidade de volumes (mínimo 1).");
    if (!form.jaChegou && (!form.data || !form.hora)) return setErro("Selecione a data e o horário.");

    iniciar(async () => {
      const r = await criarRecebimento({
        fornecedorId: encontrado?.id ?? null,
        fornecedorNome: form.empresa,
        fornecedorCnpj: form.cnpjEmpresa,
        carroProprio: form.carroProprio,
        transportadoraNome: form.transportadora,
        transportadoraCnpj: form.cnpjTransportadora,
        motoristaNome: form.motorista,
        motoristaTelefone: form.telefone,
        placa: form.placa,
        tipoVeiculoId: Number(form.tipoVeiculoId),
        volumes,
        data: form.data,
        hora: form.hora,
        numeroPedido: form.numeroPedido,
        notaFiscal: form.notaFiscal,
        jaChegou: form.jaChegou,
      });
      if (!r.ok || !r.dados) {
        setErro(r.erro ?? "Não foi possível agendar.");
        return;
      }
      onCriado(r.dados.protocolo, r.dados.status);
    });
  };

  return (
    <Modal
      aberto={aberto}
      titulo="Novo agendamento manual"
      onFechar={onFechar}
      largura="max-w-2xl"
      rodape={
        <>
          <Botao variante="secundario" onClick={onFechar}>
            Cancelar
          </Botao>
          <Botao onClick={enviar} disabled={pendente}>
            {pendente ? "Agendando..." : form.jaChegou ? "Criar com check-in" : "Agendar"}
          </Botao>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          enviar();
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Campo
            rotulo="CNPJ da empresa"
            value={form.cnpjEmpresa}
            inputMode="numeric"
            maxLength={MAX_CNPJ_FORMATADO}
            onChange={(e) => alterar("cnpjEmpresa", aplicarMascaraCnpj(e.target.value))}
            onBlur={() => void procurarCnpj()}
            dica="Ao sair do campo, procura no cadastro de fornecedores."
          />
          <Campo
            rotulo="Empresa *"
            value={form.empresa}
            onChange={(e) => {
              alterar("empresa", e.target.value.toUpperCase());
              // nome editado a mao deixa de ser o do cadastro
              if (encontrado && e.target.value.toUpperCase() !== encontrado.razao_social) setEncontrado(null);
            }}
          />
        </div>
        {buscaCnpj === "achou" && encontrado ? (
          <Aviso tom="sucesso">
            ✓ Encontrado no cadastro de fornecedores: {encontrado.razao_social} (cód.{" "}
            {encontrado.codigo_erp}
            {encontrado.cidade ? `, ${encontrado.cidade}/${encontrado.uf ?? ""}` : ""})
          </Aviso>
        ) : null}
        {buscaCnpj === "nao-achou" ? (
          <Aviso tom="atencao">
            CNPJ não encontrado no cadastro de fornecedores — informe o nome da empresa manualmente.
          </Aviso>
        ) : null}

        <label className="flex items-center gap-2 text-sm text-texto">
          <input
            type="checkbox"
            className="h-4 w-4 accent-marca-600"
            checked={form.carroProprio}
            onChange={(e) => alterar("carroProprio", e.target.checked)}
          />
          Carro próprio (entrega sem transportadora)
        </label>

        {!form.carroProprio ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo
              rotulo="Transportadora *"
              value={form.transportadora}
              onChange={(e) => alterar("transportadora", e.target.value.toUpperCase())}
            />
            <Campo
              rotulo="CNPJ da transportadora"
              value={form.cnpjTransportadora}
              inputMode="numeric"
              maxLength={MAX_CNPJ_FORMATADO}
              onChange={(e) => alterar("cnpjTransportadora", aplicarMascaraCnpj(e.target.value))}
            />
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Campo
            rotulo="Motorista"
            value={form.motorista}
            onChange={(e) => alterar("motorista", e.target.value.toUpperCase())}
          />
          <Campo
            rotulo="Telefone / WhatsApp"
            value={form.telefone}
            inputMode="tel"
            maxLength={MAX_CELULAR_FORMATADO}
            onChange={(e) => alterar("telefone", aplicarMascaraCelular(e.target.value))}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Seletor
            rotulo="Veículo *"
            value={form.tipoVeiculoId}
            onChange={(e) => alterar("tipoVeiculoId", e.target.value)}
            opcoes={[
              { valor: "", rotulo: "Selecione..." },
              ...parametros.tipos.map((t) => ({ valor: String(t.id), rotulo: t.nome })),
            ]}
          />
          <Campo
            rotulo="Volumes *"
            type="number"
            min={1}
            value={form.volumes}
            onChange={(e) => alterar("volumes", e.target.value)}
          />
          <Campo
            rotulo="Placa do veículo"
            value={form.placa}
            maxLength={TAMANHO_PLACA}
            onChange={(e) => alterar("placa", aplicarMascaraPlaca(e.target.value))}
          />
        </div>

        <p className="text-sm text-texto-2">
          Ajudantes exigidos:{" "}
          <strong>
            {tipo ? `${ajud.quantidade} ${ajud.quantidade === 1 ? "ajudante" : "ajudantes"}` : "—"}
          </strong>
          {ajud.reforco ? " (ajuste por volume)" : ""}
        </p>

        <label className="flex items-center gap-2 rounded-md border border-atencao-borda bg-atencao-tenue px-3 py-2 text-sm text-atencao-texto">
          <input
            type="checkbox"
            className="h-4 w-4 accent-marca-600"
            checked={form.jaChegou}
            onChange={(e) => alterar("jaChegou", e.target.checked)}
          />
          O veículo já está no portão — criar com check-in agora (Aguardando no pátio)
        </label>

        {!form.jaChegou ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo
              rotulo="Data *"
              type="date"
              min={hojeNoFuso()}
              value={form.data}
              onChange={(e) => {
                alterar("data", e.target.value);
                alterar("hora", "");
              }}
            />
            <Seletor
              rotulo="Horário *"
              value={form.hora}
              disabled={slots.length === 0}
              onChange={(e) => alterar("hora", e.target.value)}
              opcoes={[
                {
                  valor: "",
                  rotulo: !form.tipoVeiculoId || !form.data ? "Escolha veículo e data" : "Selecione...",
                },
                ...slots.map((s) => ({
                  valor: horaCurta(s.hora),
                  desabilitado: !s.disponivel,
                  rotulo: `${horaCurta(s.hora)}${
                    s.disponivel ? "" : ` — ${ROTULO_MOTIVO_SLOT[s.motivo ?? ""] ?? "indisponível"}`
                  }`,
                })),
              ]}
            />
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Campo
            rotulo="Número do pedido"
            value={form.numeroPedido}
            onChange={(e) => alterar("numeroPedido", e.target.value.toUpperCase())}
          />
          <Campo
            rotulo="Nota fiscal"
            value={form.notaFiscal}
            onChange={(e) => alterar("notaFiscal", e.target.value.toUpperCase())}
          />
        </div>

        {erro ? <Aviso tom="erro">{erro}</Aviso> : null}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
