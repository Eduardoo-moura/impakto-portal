"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import {
  adicionarBloqueio,
  excluirTipoVeiculo,
  removerBloqueio,
  salvarConfiguracao,
  salvarTipoVeiculo,
  type Resultado,
} from "@/lib/recebimento/acoes";
import type { ParametrosRecebimento } from "@/lib/recebimento/dados";
import { dataCurta, horaCurta } from "@/lib/recebimento/regras";
import { formatarDataHora, hojeNoFuso } from "@/lib/portaria/datas";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";
import { Cartao } from "@/components/ui/Cartao";

const DIAS = [
  { n: 1, rotulo: "Seg" },
  { n: 2, rotulo: "Ter" },
  { n: 3, rotulo: "Qua" },
  { n: 4, rotulo: "Qui" },
  { n: 5, rotulo: "Sex" },
  { n: 6, rotulo: "Sáb" },
  { n: 7, rotulo: "Dom" },
];

type TipoEditavel = {
  id?: number;
  nome: string;
  horas: string;
  ajudantes: string;
  ativo: boolean;
  ordem: number;
  /** Vazio = sem limite no portal. */
  limitePortal: string;
  /** "HH:MM"; vazio = toda a grade no portal. */
  horaPortal: string;
};

/**
 * Configuracao central (D-27): vale para todo mundo, nao mais por navegador.
 * Inclui o que no prototipo era so enfeite de tela (13.2): ajudantes por
 * veiculo, reforco por volume, antecedencia e dias uteis.
 * O Agendamento reaproveita a tela sem os tipos de veiculo, que ficam so no
 * Recebimento.
 */
export function TelaConfiguracoes({
  parametros,
  comTiposVeiculo = true,
}: {
  parametros: ParametrosRecebimento;
  comTiposVeiculo?: boolean;
}) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [aviso, setAviso] = useState<{ tom: "erro" | "sucesso"; texto: string } | null>(null);
  const c = parametros.config;

  const [cfg, setCfg] = useState({
    abertura: horaCurta(c.horario_abertura),
    fechamento: horaCurta(c.horario_fechamento),
    dias: c.dias_uteis,
    pausaInicio: horaCurta(c.pausa_inicio),
    pausaFim: horaCurta(c.pausa_fim),
    vagas: String(c.vagas_doca),
    antecedencia: String(c.antecedencia_horas),
    tolerancia: String(c.tolerancia_atraso_min),
    limite: String(c.limite_volumes_reforco),
    reforco: String(c.ajudantes_reforco),
  });

  const paraEdicao = (): TipoEditavel[] =>
    parametros.tipos.map((t) => ({
      id: t.id,
      nome: t.nome,
      horas: String(t.duracao_min / 60).replace(".", ","),
      ajudantes: String(t.ajudantes),
      ativo: t.ativo,
      ordem: t.ordem,
      limitePortal: t.limite_diario_portal == null ? "" : String(t.limite_diario_portal),
      horaPortal: horaCurta(t.hora_portal),
    }));
  const [tipos, setTipos] = useState<TipoEditavel[]>(paraEdicao);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setTipos(paraEdicao()), [parametros.tipos]);

  const [bloqueio, setBloqueio] = useState({ data: "", motivo: "" });

  const executar = (fn: () => Promise<Resultado<unknown>>, sucesso: string, depois?: () => void) =>
    iniciar(async () => {
      const r = await fn();
      if (!r.ok) {
        setAviso({ tom: "erro", texto: r.erro ?? "Não foi possível salvar." });
        return;
      }
      setAviso({ tom: "sucesso", texto: sucesso });
      depois?.();
      router.refresh();
    });

  const inteiro = (v: string) => (v.trim() === "" ? NaN : Number(v));

  const salvarRegras = () =>
    executar(
      () =>
        salvarConfiguracao({
          horarioAbertura: cfg.abertura,
          horarioFechamento: cfg.fechamento,
          diasUteis: cfg.dias,
          pausaInicio: cfg.pausaInicio || null,
          pausaFim: cfg.pausaFim || null,
          vagasDoca: inteiro(cfg.vagas),
          antecedenciaHoras: inteiro(cfg.antecedencia),
          toleranciaAtrasoMin: inteiro(cfg.tolerancia),
          limiteVolumesReforco: inteiro(cfg.limite),
          ajudantesReforco: inteiro(cfg.reforco),
        }),
      "Configurações salvas. Valem para os próximos agendamentos.",
    );

  const salvarTipo = (t: TipoEditavel) => {
    const horas = Number(t.horas.replace(",", "."));
    executar(
      () =>
        salvarTipoVeiculo({
          id: t.id,
          nome: t.nome,
          duracaoMin: Math.round(horas * 60),
          ajudantes: inteiro(t.ajudantes),
          ativo: t.ativo,
          ordem: t.ordem,
          // 0 tambem e "sem limite": e o que se digita para apagar o limite
          limiteDiarioPortal:
            t.limitePortal.trim() === "" || Number(t.limitePortal) === 0 ? null : inteiro(t.limitePortal),
          horaPortal: t.horaPortal || null,
        }),
      `Veículo ${t.nome.toUpperCase()} salvo.`,
    );
  };

  const excluirTipo = (i: number, t: TipoEditavel) => {
    // linha nova, ainda nao salva: so some da tela
    if (!t.id) {
      setTipos((lista) => lista.filter((_, j) => j !== i));
      return;
    }
    const id = t.id;
    if (
      !window.confirm(
        `Excluir o veículo ${t.nome}? Ele sai das opções de agendamento. Os agendamentos antigos continuam com o nome do veículo.`,
      )
    ) {
      return;
    }
    executar(() => excluirTipoVeiculo(id), `Veículo ${t.nome} excluído.`);
  };

  const mudarTipo = (i: number, campo: keyof TipoEditavel, valor: string | boolean) =>
    setTipos((lista) => lista.map((t, j) => (j === i ? { ...t, [campo]: valor } : t)));

  return (
    <main className="mx-auto grid w-full max-w-[1400px] grid-cols-1 gap-4 p-4 xl:grid-cols-2">
      {aviso ? (
        <Aviso tom={aviso.tom} className="xl:col-span-2">
          {aviso.texto}
        </Aviso>
      ) : null}

      <Cartao titulo="Funcionamento e regras de agendamento">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            salvarRegras();
          }}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Campo
              rotulo="Abertura"
              type="time"
              step={1800}
              value={cfg.abertura}
              onChange={(e) => setCfg({ ...cfg, abertura: e.target.value })}
            />
            <Campo
              rotulo="Fechamento"
              type="time"
              step={1800}
              value={cfg.fechamento}
              onChange={(e) => setCfg({ ...cfg, fechamento: e.target.value })}
            />
            <Campo
              rotulo="Pausa — início"
              type="time"
              step={1800}
              value={cfg.pausaInicio}
              onChange={(e) => setCfg({ ...cfg, pausaInicio: e.target.value })}
            />
            <Campo
              rotulo="Pausa — fim"
              type="time"
              step={1800}
              value={cfg.pausaFim}
              onChange={(e) => setCfg({ ...cfg, pausaFim: e.target.value })}
            />
          </div>
          <p className="-mt-2 text-xs text-texto-suave">
            Os horários de chegada são de hora em hora, dentro do expediente. Nenhum horário começa
            durante a pausa (deixe a pausa em branco para não ter).
          </p>

          <fieldset>
            <legend className="mb-1 text-[11px] font-bold uppercase tracking-widest text-texto-suave">
              Dias de funcionamento
            </legend>
            <div className="flex flex-wrap gap-2">
              {DIAS.map((d) => (
                <label key={d.n} className="flex items-center gap-1.5 text-sm text-texto">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-marca-600"
                    checked={cfg.dias.includes(d.n)}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        dias: e.target.checked
                          ? [...cfg.dias, d.n]
                          : cfg.dias.filter((x) => x !== d.n),
                      })
                    }
                  />
                  {d.rotulo}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Campo
              rotulo="Vagas na doca"
              type="number"
              min={1}
              value={cfg.vagas}
              onChange={(e) => setCfg({ ...cfg, vagas: e.target.value })}
              dica="Veículos descarregando ao mesmo tempo."
            />
            <Campo
              rotulo="Antecedência (horas)"
              type="number"
              min={0}
              value={cfg.antecedencia}
              onChange={(e) => setCfg({ ...cfg, antecedencia: e.target.value })}
              dica="Só no portal do fornecedor."
            />
            <Campo
              rotulo="Tolerância de atraso (min)"
              type="number"
              min={0}
              value={cfg.tolerancia}
              onChange={(e) => setCfg({ ...cfg, tolerancia: e.target.value })}
              dica="Depois disso, sem check-in, vira “não compareceu”."
            />
            <Campo
              rotulo="Volumes para reforço"
              type="number"
              min={1}
              value={cfg.limite}
              onChange={(e) => setCfg({ ...cfg, limite: e.target.value })}
              dica="Acima disso, a equipe sobe para o reforço."
            />
            <Campo
              rotulo="Ajudantes no reforço"
              type="number"
              min={0}
              value={cfg.reforco}
              onChange={(e) => setCfg({ ...cfg, reforco: e.target.value })}
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-texto-suave">
              Última alteração: {formatarDataHora(c.atualizado_em)}
              {c.atualizado_por_login ? ` por ${c.atualizado_por_login}` : ""}
            </span>
            <Botao type="submit" disabled={pendente}>
              Salvar
            </Botao>
          </div>
        </form>
      </Cartao>

      <div className="flex flex-col gap-4">
        {comTiposVeiculo ? (
          <Cartao
            titulo="Tipos de veículo"
            acoes={
              <Botao
                tamanho="pequeno"
                variante="secundario"
                onClick={() =>
                  setTipos((l) => [
                    ...l,
                    {
                      nome: "",
                      horas: "1",
                      ajudantes: "1",
                      ativo: true,
                      ordem: l.length + 1,
                      limitePortal: "",
                      horaPortal: "",
                    },
                  ])
                }
              >
                + Veículo
              </Botao>
            }
            densidade="compacto"
          >
            <table className="w-full border-collapse text-sm">
              <thead className="text-[11px] uppercase tracking-wider text-texto-2">
                <tr>
                  <th className="px-1 py-1 text-left font-bold">Veículo</th>
                  <th className="px-1 py-1 text-left font-bold">Descarga (h)</th>
                  <th className="px-1 py-1 text-left font-bold">Ajudantes</th>
                  <th className="px-1 py-1 text-left font-bold" title="Máximo por dia no portal do fornecedor">
                    Limite/dia
                  </th>
                  <th className="px-1 py-1 text-left font-bold" title="Único horário oferecido no portal do fornecedor">
                    Só às
                  </th>
                  <th className="px-1 py-1 text-left font-bold">Ativo</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {tipos.map((t, i) => (
                  <tr key={t.id ?? `novo-${i}`} className="border-t border-borda">
                    <td className="px-1 py-1">
                      <input
                        aria-label="Nome do veículo"
                        value={t.nome}
                        onChange={(e) => mudarTipo(i, "nome", e.target.value.toUpperCase())}
                        className="w-full rounded-md border border-borda-forte bg-superficie px-2 py-1"
                      />
                    </td>
                    <td className="px-1 py-1">
                      <input
                        aria-label="Tempo de descarga em horas"
                        inputMode="decimal"
                        value={t.horas}
                        onChange={(e) => mudarTipo(i, "horas", e.target.value)}
                        className="w-20 rounded-md border border-borda-forte bg-superficie px-2 py-1 tabular"
                      />
                    </td>
                    <td className="px-1 py-1">
                      <input
                        aria-label="Ajudantes"
                        type="number"
                        min={0}
                        value={t.ajudantes}
                        onChange={(e) => mudarTipo(i, "ajudantes", e.target.value)}
                        className="w-16 rounded-md border border-borda-forte bg-superficie px-2 py-1 tabular"
                      />
                    </td>
                    <td className="px-1 py-1">
                      <input
                        aria-label="Limite por dia no portal"
                        type="number"
                        min={1}
                        placeholder="—"
                        value={t.limitePortal}
                        onChange={(e) => mudarTipo(i, "limitePortal", e.target.value)}
                        className="w-16 rounded-md border border-borda-forte bg-superficie px-2 py-1 tabular"
                      />
                    </td>
                    <td className="px-1 py-1">
                      <input
                        aria-label="Horário fixo no portal"
                        type="time"
                        step={3600}
                        value={t.horaPortal}
                        onChange={(e) => mudarTipo(i, "horaPortal", e.target.value)}
                        className="w-28 rounded-md border border-borda-forte bg-superficie px-2 py-1 tabular"
                      />
                    </td>
                    <td className="px-1 py-1">
                      <input
                        type="checkbox"
                        aria-label="Ativo"
                        className="h-4 w-4 accent-marca-600"
                        checked={t.ativo}
                        onChange={(e) => mudarTipo(i, "ativo", e.target.checked)}
                      />
                    </td>
                    <td className="px-1 py-1 text-right">
                      <div className="flex justify-end gap-1">
                        <Botao tamanho="pequeno" disabled={pendente} onClick={() => salvarTipo(t)}>
                          Salvar
                        </Botao>
                        <Botao
                          tamanho="pequeno"
                          variante="fantasma"
                          disabled={pendente}
                          title={t.id ? `Excluir ${t.nome}` : "Descartar esta linha"}
                          aria-label={t.id ? `Excluir ${t.nome}` : "Descartar esta linha"}
                          onClick={() => excluirTipo(i, t)}
                        >
                          {t.id ? "Excluir" : "Descartar"}
                        </Botao>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-texto-suave">
              A duração vale para os novos agendamentos; os já marcados guardam a janela com que foram
              reservados. Desativar tira o veículo das opções sem apagar o histórico; excluir apaga o
              cadastro (os agendamentos antigos guardam o nome) e só é possível sem entrega em andamento.
            </p>
            <p className="mt-1 text-xs text-texto-suave">
              <strong>Limite/dia</strong> e <strong>Só às</strong> valem só para o portal do
              fornecedor (em branco ou 0 = sem restrição). O limite conta também os agendamentos feitos
              aqui dentro, mas a casa pode agendar além dele.
            </p>
          </Cartao>
        ) : null}

        <Cartao titulo="Datas sem recebimento" densidade="compacto">
          <form
            className="mb-3 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              executar(
                () => adicionarBloqueio(bloqueio.data, bloqueio.motivo),
                "Data bloqueada.",
                () => setBloqueio({ data: "", motivo: "" }),
              );
            }}
          >
            <div className="w-44">
              <Campo
                rotulo="Data"
                type="date"
                min={hojeNoFuso()}
                value={bloqueio.data}
                onChange={(e) => setBloqueio({ ...bloqueio, data: e.target.value })}
              />
            </div>
            <div className="min-w-48 flex-1">
              <Campo
                rotulo="Motivo"
                value={bloqueio.motivo}
                placeholder="FERIADO, INVENTÁRIO..."
                onChange={(e) => setBloqueio({ ...bloqueio, motivo: e.target.value.toUpperCase() })}
              />
            </div>
            <Botao type="submit" disabled={pendente}>
              Bloquear
            </Botao>
          </form>

          {parametros.bloqueios.length === 0 ? (
            <p className="py-3 text-center text-sm text-texto-suave">Nenhuma data bloqueada.</p>
          ) : (
            <ul className="divide-y divide-borda rounded border border-borda">
              {parametros.bloqueios.map((b) => (
                <li key={b.data} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                  <span>
                    <strong className="tabular">{dataCurta(b.data)}</strong> — {b.motivo}
                  </span>
                  <Botao
                    tamanho="pequeno"
                    variante="fantasma"
                    disabled={pendente}
                    onClick={() => executar(() => removerBloqueio(b.data), "Bloqueio removido.")}
                  >
                    Remover
                  </Botao>
                </li>
              ))}
            </ul>
          )}
        </Cartao>
      </div>
    </main>
  );
}
