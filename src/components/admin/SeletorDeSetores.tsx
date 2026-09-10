"use client";

import { Icone } from "@/components/Icone";
import type { DepartmentRow, PapelDepartamento } from "@/lib/tipos/database";
import type { VinculoDepartamento } from "@/lib/admin/usuarios";

/**
 * Escolha dos setores do usuario. Marcar o setor da acesso; o nivel ao lado
 * decide o que ele faz dentro dele:
 *   nivel 1 (admin)    = cadastro de usuarios do setor e auditoria
 *   nivel 2 (operador) = operacao
 * Setor nao marcado nem aparece no portal e a URL direta e bloqueada - a
 * mesma regra vale no banco, via RLS.
 */
export function SeletorDeSetores({
  departamentos,
  vinculos,
  onChange,
}: {
  departamentos: DepartmentRow[];
  vinculos: VinculoDepartamento[];
  onChange: (vinculos: VinculoDepartamento[]) => void;
}) {
  const papel = (id: string) => vinculos.find((v) => v.departmentId === id)?.role;

  const alternar = (id: string, marcado: boolean) =>
    onChange(
      marcado
        ? [...vinculos, { departmentId: id, role: "operador" as PapelDepartamento }]
        : vinculos.filter((v) => v.departmentId !== id),
    );

  const trocarPapel = (id: string, role: PapelDepartamento) =>
    onChange(vinculos.map((v) => (v.departmentId === id ? { ...v, role } : v)));

  return (
    <fieldset className="rounded-md border border-borda">
      <legend className="ml-3 px-1 text-[11px] font-bold uppercase tracking-widest text-texto-suave">
        Setores autorizados ({vinculos.length} de {departamentos.length})
      </legend>

      <div className="flex items-center justify-end gap-2 px-3 pt-1">
        <button
          type="button"
          onClick={() =>
            onChange(
              departamentos.map((d) => ({
                departmentId: d.id,
                role: papel(d.id) ?? ("operador" as PapelDepartamento),
              })),
            )
          }
          className="text-xs font-bold uppercase tracking-wider text-marca-link hover:underline"
        >
          Marcar tudo
        </button>
        <span className="text-texto-fraco">·</span>
        <button
          type="button"
          onClick={() => onChange([])}
          className="text-xs font-bold uppercase tracking-wider text-texto-suave hover:underline"
        >
          Limpar
        </button>
      </div>

      <ul className="divide-y divide-borda px-3 pb-3">
        {departamentos.map((d) => {
          const marcado = papel(d.id) !== undefined;
          return (
            <li key={d.id} className="flex items-center gap-3 py-2">
              <input
                type="checkbox"
                id={`setor-${d.id}`}
                checked={marcado}
                onChange={(e) => alternar(d.id, e.target.checked)}
                className="h-4 w-4 shrink-0"
              />
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded ${
                  marcado ? "bg-marca-600 text-white" : "bg-superficie-3 text-texto-fraco"
                }`}
              >
                <Icone nome={d.icone} className="h-4 w-4" />
              </span>

              <label htmlFor={`setor-${d.id}`} className="min-w-0 flex-1 cursor-pointer">
                <span className="block text-sm font-semibold text-texto">{d.name}</span>
                <span className="block truncate text-xs text-texto-suave">{d.description}</span>
              </label>

              <select
                value={papel(d.id) ?? "operador"}
                disabled={!marcado}
                onChange={(e) => trocarPapel(d.id, e.target.value as PapelDepartamento)}
                className="shrink-0 rounded border border-borda-forte px-2 py-1 text-sm disabled:bg-superficie-3 disabled:text-texto-fraco"
                aria-label={`Nivel em ${d.name}`}
              >
                <option value="operador">Nivel 2 — operacao</option>
                <option value="admin">Nivel 1 — total</option>
              </select>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
