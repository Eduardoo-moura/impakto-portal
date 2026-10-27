import { FormularioLogin } from "./FormularioLogin";
import { AlternarFundo, FundoLogin } from "./FundoLogin";
import { Aviso } from "@/components/ui/Aviso";
import { BotaoTema } from "@/components/AlternarTema";
import { Logo } from "@/components/Logo";

export const metadata = { title: "Entrar — IMPAKTO" };

export default async function PaginaLogin({
  searchParams,
}: {
  searchParams: Promise<{ proximo?: string; erro?: string; tipo?: string }>;
}) {
  const { proximo, erro, tipo } = await searchParams;

  return (
    // Fundo claro: a marca e azul-marinho sobre transparente e so aparece
    // inteira assim - dispensa a caixa branca que a protegia no fundo azul.
    // O fundo animado (fluxo ou aurora) e so desta tela. Aqui tema e fundo
    // sao um botao cada, que alterna entre as duas opcoes.
    <FundoLogin>
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          {/* A arte ja traz o nome. Sem os arquivos, o texto entra no lugar. */}
          <Logo
            className="h-28"
            alternativa={
              <span className="text-3xl font-black tracking-tight text-marca-contraste">
                IMPAKTO
              </span>
            }
          />
          <p className="mt-3 text-xs font-semibold uppercase tracking-[0.3em] text-texto-suave">
            Portal do Sistema
          </p>
        </div>

        <div className="overflow-hidden rounded-xl border border-borda bg-superficie shadow-lg">
          {/* filete amarelo da marca, o mesmo acento da barra do sistema */}
          <div className="h-1 w-full bg-marca-amarelo" />

          <div className="p-6">
            {erro === "inativo" ? (
              <Aviso tom="erro" className="mb-4">
                {tipo === "fornecedor"
                  ? "Este acesso de fornecedor está desativado. Fale com o Recebimento da Impakto."
                  : "Este usuario esta inativo. Procure o administrador."}
              </Aviso>
            ) : null}

            {erro === "link-expirado" ? (
              <Aviso tom="atencao" className="mb-4">
                O link de redefinicao venceu ou ja foi usado. Peca outro em &quot;Esqueci minha
                senha&quot;.
              </Aviso>
            ) : null}

            {erro === "link-invalido" ? (
              <Aviso tom="atencao" className="mb-4">
                Este link nao esta completo. Abra o endereco inteiro que veio no e-mail.
              </Aviso>
            ) : null}

            <FormularioLogin
              proximo={proximo || "/portal"}
              // link do portal do fornecedor que caiu no login abre a aba dele
              tipoInicial={
                tipo === "fornecedor" || proximo?.startsWith("/fornecedor") ? "fornecedor" : "usuario"
              }
            />
          </div>
        </div>

        <div className="mt-6 flex justify-center gap-2">
          <BotaoTema />
          <AlternarFundo />
        </div>

        <p className="mt-4 text-center text-xs text-texto-suave">
          Acesso restrito. Toda entrada e registrada na trilha de auditoria.
        </p>
      </div>
    </FundoLogin>
  );
}
