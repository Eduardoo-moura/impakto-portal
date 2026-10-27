import { FormularioEsqueciSenha } from "./FormularioEsqueciSenha";
import { AlternarTema } from "@/components/AlternarTema";
import { Logo } from "@/components/Logo";

export const metadata = { title: "Recuperar senha — IMPAKTO" };

export default async function PaginaEsqueciSenha({
  searchParams,
}: {
  searchParams: Promise<{ tipo?: string }>;
}) {
  const fornecedor = (await searchParams).tipo === "fornecedor";

  return (
    <main className="flex min-h-screen items-center justify-center bg-fundo p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo
            className="h-28"
            alternativa={
              <span className="text-3xl font-black tracking-tight text-marca-contraste">
                IMPAKTO
              </span>
            }
          />
          <p className="mt-3 text-xs font-semibold uppercase tracking-[0.3em] text-texto-suave">
            Recuperar senha
          </p>
        </div>

        <div className="overflow-hidden rounded-xl border border-borda bg-superficie shadow-lg">
          <div className="h-1 w-full bg-marca-amarelo" />
          <div className="p-6">
            <p className="mb-5 text-sm text-texto-2">
              {fornecedor
                ? "Informe o CNPJ da sua empresa. Enviamos um link para o e-mail de contato cadastrado na Impakto e por ele você define uma senha nova."
                : "Informe seu usuario. Enviamos um link para o e-mail do seu cadastro e por ele voce define uma senha nova."}
            </p>
            <FormularioEsqueciSenha fornecedor={fornecedor} />
          </div>
        </div>

        <div className="mt-6 flex justify-center">
          <AlternarTema />
        </div>
      </div>
    </main>
  );
}
