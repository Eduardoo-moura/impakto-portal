import { FormularioTrocarSenha } from "./FormularioTrocarSenha";
import { SENHA_MINIMA } from "@/lib/portaria/constantes";

export const metadata = { title: "Definir nova senha — IMPAKTO" };

/**
 * Mesma tela para os dois caminhos: a troca obrigatoria do primeiro acesso e o
 * link de recuperacao (`?origem=recuperacao`). Quem chega pelo link ja tem
 * sessao - quem a criou foi /auth/confirmar.
 */
export default async function PaginaTrocarSenha({
  searchParams,
}: {
  searchParams: Promise<{ origem?: string }>;
}) {
  const { origem } = await searchParams;
  const porRecuperacao = origem === "recuperacao";

  return (
    <main className="flex min-h-screen items-center justify-center bg-superficie-3 p-4">
      <div className="w-full max-w-sm rounded-xl border border-borda bg-superficie p-6 shadow-lg">
        <h1 className="text-lg font-bold text-texto">Definir nova senha</h1>
        <p className="mt-1 mb-5 text-sm text-texto-2">
          {porRecuperacao
            ? "Link confirmado. Escolha a senha que passa a valer a partir de agora"
            : "Sua conta esta marcada para troca de senha. Escolha uma senha"}
          {` de no minimo ${SENHA_MINIMA} caracteres.`}
        </p>

        <FormularioTrocarSenha />
      </div>
    </main>
  );
}
