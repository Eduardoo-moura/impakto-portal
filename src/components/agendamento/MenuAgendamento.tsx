import { AbaPilula } from "@/components/AbaPilula";

/**
 * Abas do Agendamento: as paginas do painel administrativo do prototipo
 * (admin/dashboard.html), no layout padrao do portal - barra superior com
 * pilulas, sem o menu lateral do prototipo. Relatorio e Agendamentos manuais
 * viraram uma aba so, com o tipo escolhido na tela. O Kanban da doca
 * ("Recebimento" no prototipo) fica so no modulo Recebimento, e Usuarios
 * fica so na Administracao (/admin/usuarios).
 *
 * Todas aparecem para quem tem o setor: as que exigem nivel 1 mostram
 * "Acesso restrito" na propria pagina, e a acao e o banco repetem a barreira.
 */
export function MenuAgendamento({ pendentes = 0 }: { pendentes?: number }) {
  return (
    <>
      <AbaPilula href="/agendamento/visitantes" rotulo="Visitantes" />
      <AbaPilula href="/agendamento/portaria" rotulo="Controle de portaria" />
      <AbaPilula href="/agendamento/relatorios" rotulo="Relatórios" />
      <AbaPilula href="/agendamento/fornecedores" rotulo="Fornecedores" contador={pendentes} />
      <AbaPilula href="/agendamento/configuracoes" rotulo="Configurações" />
    </>
  );
}
