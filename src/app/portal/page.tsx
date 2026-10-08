import Link from "next/link";
import { exigirSessao, nomeExibicao } from "@/lib/auth/sessao";
import { BarraSuperior } from "@/components/BarraSuperior";
import { Aviso } from "@/components/ui/Aviso";
import { Icone } from "@/components/Icone";
import { contarSugestoesNovas } from "@/lib/sugestoes/dados";
import { GradeModulos } from "@/components/portal/GradeModulos";

export const metadata = { title: "Portal — IMPAKTO" };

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
      <BarraSuperior
        titulo="Portal"
        usuario={nomeExibicao(sessao)}
        nivel={sessao.perfil?.is_platform_admin ? 1 : undefined}
      />

      <main className="mx-auto w-full max-w-[1200px] px-4 py-8">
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
            Você não tem autorização para o módulo <strong>{negado.toUpperCase()}</strong>. Peça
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
                Usuários e setores
              </span>
              <span className="block text-sm text-marca-contraste">
                Criar usuário e escolher em quais setores ele entra, com o nível em cada um.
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
              <span className="block text-base font-bold text-texto">Sugestões solicitadas</span>
              <span className="block text-sm text-texto-2">
                {novas === 0
                  ? "Nenhuma sugestão nova."
                  : novas === 1
                    ? "1 sugestão nova esperando resposta."
                    : `${novas} sugestões novas esperando resposta.`}
              </span>
            </span>
            <span className="ml-auto shrink-0 text-sm font-bold text-marca-link">Abrir →</span>
          </Link>
        ) : null}

        {sessao.departamentos.length === 0 ? (
          <Aviso tom="atencao">
            Nenhum departamento vinculado a este usuário ainda. O administrador precisa liberar os
            módulos em <code>user_departments</code>.
          </Aviso>
        ) : (
          <GradeModulos departamentos={sessao.departamentos} />
        )}
      </main>
    </div>
  );
}
