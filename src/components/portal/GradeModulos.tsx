import Link from "next/link";
import { Icone } from "@/components/Icone";
import { configDoModulo, type ConfigModulo } from "@/lib/portal/modulos";
import type { DepartamentoDoUsuario } from "@/lib/auth/sessao";
import type { PapelDepartamento } from "@/lib/tipos/database";

const NOME_PAPEL: Record<PapelDepartamento, string> = {
  admin: "Administrador",
  operador: "Operador",
};

type Item = DepartamentoDoUsuario & { cfg: ConfigModulo };

/**
 * Cards dos modulos autorizados, um tom por setor.
 *
 * A cor vem de `src/lib/portal/modulos.ts` e entra no card como a variavel
 * `--cor-setor`; as classes so referenciam a variavel. No tema claro o texto
 * na cor do setor e escurecido: ambar e verde puros sobre branco nao alcancam
 * o contraste minimo de leitura.
 */
export function GradeModulos({ departamentos }: { departamentos: DepartamentoDoUsuario[] }) {
  const itens: Item[] = departamentos.map((d) => ({
    ...d,
    cfg: configDoModulo(d.slug, d.description),
  }));
  // prontos primeiro; dentro de cada grupo, a ordem do banco (sort e estavel)
  const ordenados = [...itens].sort((a, b) => Number(b.cfg.pronto) - Number(a.cfg.pronto));
  const prontos = itens.filter((d) => d.cfg.pronto).length;

  // O nivel mais comum vai para a linha do topo; o card so leva selo quando
  // foge dele - repetir "Administrador" em todo card nao informa nada.
  const contagem = new Map<PapelDepartamento, number>();
  for (const d of itens) contagem.set(d.role, (contagem.get(d.role) ?? 0) + 1);
  const papeis = [...contagem].sort((a, b) => b[1] - a[1]);
  const papelBase = papeis[0]?.[0];

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <p className="text-texto-2">
          Seu acesso:{" "}
          {papeis.map(([papel, n], i) => (
            <span key={papel}>
              {i > 0 ? " · " : null}
              <strong className="font-semibold text-texto">{NOME_PAPEL[papel]}</strong> em {n}{" "}
              {n === 1 ? "setor" : "setores"}
            </span>
          ))}
        </p>
        <p className="font-semibold text-texto-2">
          {prontos} de {itens.length} {itens.length === 1 ? "pronto" : "prontos"}
        </p>
      </div>

      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {ordenados.map((dep) => (
          <li key={dep.id}>
            <CardModulo dep={dep} selo={dep.role !== papelBase ? NOME_PAPEL[dep.role] : null} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function CardModulo({ dep, selo }: { dep: Item; selo: string | null }) {
  const { cor, pronto, descricao } = dep.cfg;
  const estilo = { "--cor-setor": cor } as React.CSSProperties;
  const corTexto = "text-[color-mix(in_srgb,var(--cor-setor)_62%,black)] dark:text-(--cor-setor)";

  const conteudo = (
    <>
      {/* filete do setor; apagado quando o modulo ainda nao existe */}
      <span
        aria-hidden
        className={`absolute inset-x-0 top-0 h-1.5 ${
          pronto ? "bg-(--cor-setor)" : "bg-[color-mix(in_srgb,var(--cor-setor)_45%,transparent)]"
        }`}
      />

      <span className="flex items-start justify-between gap-2">
        <span
          className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-[14px] ${
            pronto
              ? "bg-(--cor-setor) text-white"
              : `bg-[color-mix(in_srgb,var(--cor-setor)_16%,transparent)] ${corTexto}`
          }`}
        >
          <Icone nome={dep.icone} className="h-7 w-7" />
        </span>
        {selo ? (
          <span className="rounded bg-superficie-3 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-texto-2">
            {selo}
          </span>
        ) : null}
      </span>

      <span>
        <span className="block text-lg font-bold text-texto">{dep.name}</span>
        <span className="mt-1 block text-sm leading-snug text-texto-2">{descricao}</span>
      </span>

      {pronto ? (
        <span className={`mt-auto text-sm font-bold ${corTexto}`}>Abrir →</span>
      ) : (
        // o status vai escrito: so o card apagado dependeria da cor
        <span className="mt-auto self-start rounded-full bg-superficie-3 px-2.5 py-0.5 text-xs font-semibold text-texto-2">
          Em breve
        </span>
      )}
    </>
  );

  const base =
    "relative flex h-full flex-col gap-4 overflow-hidden rounded-xl border border-borda bg-superficie p-5 pt-7 shadow-sm";

  // Em construcao nao tem link: a rota continua existindo (o admin chega
  // pela URL), so o portal deixa de oferecer o que ainda nao funciona.
  if (!pronto) {
    return (
      <div style={estilo} className={`${base} opacity-80`}>
        {conteudo}
      </div>
    );
  }

  return (
    <Link
      href={`/${dep.slug}`}
      style={estilo}
      className={`${base} transition hover:-translate-y-0.5 hover:border-(--cor-setor) hover:shadow-md focus-visible:outline-offset-2 focus-visible:outline-(--cor-setor)`}
    >
      {conteudo}
    </Link>
  );
}
