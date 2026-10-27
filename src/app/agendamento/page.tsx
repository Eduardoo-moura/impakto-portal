import { redirect } from "next/navigation";

/**
 * O Kanban da doca saiu do Agendamento (fica no modulo Recebimento): a
 * entrada do modulo e a agenda de visitantes.
 */
export default function PaginaAgendamento() {
  redirect("/agendamento/visitantes");
}
