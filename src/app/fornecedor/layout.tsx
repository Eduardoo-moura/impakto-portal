import { redirect } from "next/navigation";
import { exigirFornecedor } from "@/lib/auth/fornecedor";
import { AbaPilula } from "@/components/AbaPilula";
import { BarraSuperior } from "@/components/BarraSuperior";
import { BotaoWhatsApp } from "@/components/recebimento/Institucional";

export const metadata = { title: "Portal do fornecedor — IMPAKTO" };

/**
 * Canal do fornecedor (FOR-01..08). Mesma barra do resto do portal, sem o
 * botao de sugestao (canal da equipe) e sem nivel.
 */
export default async function LayoutFornecedor({ children }: { children: React.ReactNode }) {
  const { acesso, fornecedor } = await exigirFornecedor();
  // senha gerada pela administracao nunca fica valendo (mesma regra dos usuarios)
  if (acesso.trocar_senha) redirect("/trocar-senha");

  return (
    <div className="min-h-screen">
      <BarraSuperior
        titulo="Portal do fornecedor"
        usuario={fornecedor.nome_fantasia || fornecedor.razao_social}
        hrefInicio="/fornecedor"
        sugestoes={false}
        // As paginas publicas do prototipo (Inicio, Acompanhar, Duvidas) moram
        // aqui, junto do que o fornecedor faz: agendar e ver os agendamentos.
        abas={
          <>
            <AbaPilula href="/fornecedor" rotulo="Início" />
            <AbaPilula href="/fornecedor/agendamentos" rotulo="Meus agendamentos" />
            <AbaPilula href="/fornecedor/agendar" rotulo="Novo agendamento" />
            <AbaPilula href="/fornecedor/acompanhar" rotulo="Acompanhar processo" />
            <AbaPilula href="/fornecedor/relatorio" rotulo="Relatório" />
            <AbaPilula href="/fornecedor/duvidas" rotulo="Dúvidas" />
          </>
        }
      />
      {children}
      <BotaoWhatsApp assunto="agendamento" />
    </div>
  );
}
