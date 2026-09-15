import Link from "next/link";
import { exigirSessao, nomeExibicao } from "@/lib/auth/sessao";
import { BarraSuperior } from "@/components/BarraSuperior";
import { Aviso } from "@/components/ui/Aviso";
import { Icone } from "@/components/Icone";
import { contarSugestoesNovas } from "@/lib/sugestoes/dados";

export const metadata = { title: "Portal — IMPAKTO" };

/** Modulos ainda sem implementacao: aparecem, mas avisam. */
const IMPLEMENTADOS = new Set(["portaria"]);

export default async function PaginaPortal({
  searchParams,
}: {
  searchParams: Promise<{ negado?: string }>;
}) {
  const { negado } = await searchParams;
  const sessao = await exigirSessao();
  const novas = sessao.perfil?.is_platform_admin ? await contarSugestoesNovas() : 0;

  return (
    <div className="min-h-screen">
      <BarraSuperior titulo="Portal" usuario={nomeExibicao(sessao)} ehAdmin={!!sessao.perfil?.is_platform_admin} />

      <main className="mx-auto w-full max-w-5xl px-4 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-texto">
            Bem-vindo, {sessao.perfil?.full_name || nomeExibicao(sessao)}
          </h1>
          <p className="mt-1 text-sm text-texto-2">
            {sessao.email}
            {sessao.perfil?.login ? ` · login ${sessao.perfil.login}` : null}
          </p>
        </div>

        {negado ? (
          <Aviso tom="erro" className="mb-6">
            Voce nao tem autorizacao para o modulo <strong>{negado.toUpperCase()}</strong>. Peca
            acesso ao administrador.
          </Aviso>
        ) : null}

        {sessao.perfil?.is_platform_admin ? (
          <Link
            href="/admin/usuarios"
            className="mb-6 flex items-center gap-4 rounded-xl border border-marca-tenue-2 bg-marca-tenue p-4 transition hover:border-marca-500 hover:bg-marca-tenue-2"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-marca-600 text-white">
              <Icone nome="rh" />
            </span>
            <span className="min-w-0">
              <span className="block text-base font-bold text-marca-contraste">
                Usuarios e setores
              </span>
              <span className="block text-sm text-marca-contraste">
                Criar usuario e escolher em quais setores ele entra, com o nivel em cada um.
              </span>
            </span>
            <span className="ml-auto shrink-0 text-sm font-bold text-marca-link">Abrir →</span>
          </Link>
        ) : null}

        {sessao.perfil?.is_platform_admin ? (
          <Link
            href="/admin/sugestoes"
            className="mb-6 flex items-center gap-4 rounded-xl border border-borda bg-superficie p-4 transition hover:border-marca-500 hover:bg-superficie-2"
          >
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-marca-tenue text-xl"
              aria-hidden
            >
              💡
            </span>
            <span className="min-w-0">
              <span className="block text-base font-bold text-texto">Sugestoes solicitadas</span>
              <span className="block text-sm text-texto-2">
                {novas > 0
                  ? `${novas} sugestao(oes) nova(s) esperando resposta.`
                  : "Nenhuma sugestao nova."}
              </span>
            </span>
            <span className="ml-auto shrink-0 text-sm font-bold text-marca-link">Abrir →</span>
          </Link>
        ) : null}

        {sessao.departamentos.length === 0 ? (
          <Aviso tom="atencao">
            Nenhum departamento vinculado a este usuario ainda. O administrador precisa liberar os
            modulos em <code>user_departments</code>.
          </Aviso>
        ) : (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {sessao.departamentos.map((dep) => {
              const pronto = IMPLEMENTADOS.has(dep.slug);
              return (
                <li key={dep.id}>
                  <Link
                    href={`/${dep.slug}`}
                    className="group flex h-full flex-col gap-3 rounded-xl border border-borda bg-superficie p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-marca-500 hover:shadow-md"
                  >
                    <span className="flex items-center justify-between">
                      <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-marca-tenue text-marca-link group-hover:bg-marca-600 group-hover:text-white">
                        <Icone nome={dep.icone} />
                      </span>
                      {dep.role === "admin" ? (
                        <span className="rounded bg-marca-tenue px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-marca-contraste">
                          Administrador
                        </span>
                      ) : null}
                    </span>

                    <span>
                      <span className="block text-base font-bold text-texto">{dep.name}</span>
                      <span className="mt-1 block text-sm leading-snug text-texto-2">
                        {dep.description}
                      </span>
                    </span>

                    <span className="mt-auto text-xs font-semibold uppercase tracking-wider text-marca-link">
                      {pronto ? "Abrir modulo →" : "Em construcao"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
