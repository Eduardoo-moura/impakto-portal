import { AbaPilula } from "@/components/AbaPilula";

/**
 * Abas do modulo. Fornecedores e Configuracoes sao do nivel 1 - escondidas
 * aqui E barradas na rota e no banco (esconder botao nao e autorizacao).
 */
export function MenuRecebimento({ ehAdmin }: { ehAdmin: boolean }) {
  return (
    <>
      <AbaPilula href="/recebimento" rotulo="Quadro" />
      <AbaPilula href="/recebimento/relatorios" rotulo="Relatórios" />
      {ehAdmin ? <AbaPilula href="/recebimento/fornecedores" rotulo="Fornecedores" /> : null}
      {ehAdmin ? <AbaPilula href="/recebimento/configuracoes" rotulo="Configurações" /> : null}
    </>
  );
}
