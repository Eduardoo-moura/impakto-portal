/**
 * Apresentacao dos modulos no portal: cor de identidade, se ja esta pronto e
 * a descricao do card. Unico lugar dessas definicoes.
 *
 * Quem enxerga qual modulo continua vindo do banco (`departments` +
 * `user_departments`); isto aqui so decide como o card aparece. A descricao
 * fica no front porque a do banco foi gravada sem acentos e a tela inicial
 * nao deve depender de migracao para corrigir texto.
 */
export interface ConfigModulo {
  /** Cor do setor: filete do card, fundo do icone e link. */
  cor: string;
  /** Pronto = card clicavel. Em construcao = card apagado, sem link. */
  pronto: boolean;
  descricao: string;
}

export const MODULOS: Record<string, ConfigModulo> = {
  portaria: {
    cor: "#6C7BFF",
    pronto: true,
    descricao: "Controle de acesso de veículos e pessoas, mercadorias e relatórios",
  },
  compras: {
    cor: "#E0A24A",
    pronto: false,
    descricao: "Requisições, cotações e pedidos de compra",
  },
  rh: { cor: "#D670AA", pronto: false, descricao: "Pessoal, ponto e documentos" },
  ti: { cor: "#3FB3C9", pronto: false, descricao: "Chamados, ativos e acessos" },
  financeiro: { cor: "#4FBF86", pronto: false, descricao: "Contas a pagar e a receber" },
  estoque: { cor: "#B48CF0", pronto: false, descricao: "Entradas, saídas e inventário" },
  agendamento: { cor: "#E57B5A", pronto: true, descricao: "Agenda de visitas" },
  recebimento: {
    cor: "#8FA14A",
    pronto: true,
    descricao: "Agendamento de entregas, doca, fornecedores e relatórios",
  },
};

/** Modulo cadastrado no banco e ainda sem entrada aqui: neutro e em construcao. */
const PADRAO: Omit<ConfigModulo, "descricao"> = { cor: "#8A94A6", pronto: false };

export function configDoModulo(slug: string, descricaoBanco: string | null): ConfigModulo {
  return MODULOS[slug] ?? { ...PADRAO, descricao: descricaoBanco ?? "" };
}
