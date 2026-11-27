/**
 * Tipagem do banco, escrita a mao a partir das migrations em supabase/migrations.
 * Ao alterar uma migration, atualize aqui (ou gere com
 * `npx supabase gen types typescript --project-id <id> > src/lib/tipos/database.ts`).
 */

export type Json = string | number | boolean | null | { [k: string]: Json } | Json[];

type Timestamp = string;

export type PapelDepartamento = "admin" | "operador";
export type TipoDocumento = "CPF" | "RG" | "OUTRO";
export type TipoAuditoria = "ACESSO" | "VEICULO" | "MERCADORIA" | "USUARIO";
export type OrigemFotoPessoa = "WEBCAM" | "ARQUIVO";
export type SituacaoSugestao = "NOVA" | "EM_ANALISE" | "FEITA" | "RECUSADA";

export type DepartmentRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icone: string | null;
  ordem: number;
  active: boolean;
  created_at: Timestamp;
}

export type ProfileRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  login: string | null;
  is_platform_admin: boolean;
  must_change_password: boolean;
  active: boolean;
  last_login_at: Timestamp | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type UserDepartmentRow = {
  id: string;
  user_id: string;
  department_id: string;
  role: PapelDepartamento;
  created_at: Timestamp;
}

export type AcessoRow = {
  id: number;
  pessoa_id: number;
  veiculo_id: number | null;
  empresa_id: number | null;
  nome_snapshot: string;
  documento_snapshot: string;
  celular_snapshot: string | null;
  placa_snapshot: string | null;
  empresa_snapshot: string | null;
  tipo_veiculo_snapshot: string | null;
  entrada_em: Timestamp | null;
  saida_em: Timestamp | null;
  prestador: boolean | null;
  agregado: boolean | null;
  usuario_entrada_id: string | null;
  usuario_entrada_login: string | null;
  usuario_saida_id: string | null;
  usuario_saida_login: string | null;
  origem: "WEB" | "MIGRACAO_DESKTOP";
  legado_id: number | null;
  criado_em: Timestamp;
  /** Foto do cadastro que valia quando a pessoa entrou (0013). */
  pessoa_foto_id: number | null;
}

export type AcompanhanteRow = {
  id: number;
  acesso_id: number;
  pessoa_id: number | null;
  documento_snapshot: string | null;
  nome_snapshot: string;
  ordem: number;
}

export type MercadoriaRow = {
  id: number;
  chegada_em: Timestamp;
  destinatario: string;
  empresa_id: number | null;
  empresa_snapshot: string | null;
  entregador: string | null;
  observacao: string | null;
  usuario_registro_id: string | null;
  usuario_registro_login: string | null;
  recebedor: string | null;
  entregue_em: Timestamp | null;
  retirado_por: string | null;
  usuario_entrega_id: string | null;
  usuario_entrega_login: string | null;
  legado_id: number | null;
}

export type AuditoriaRow = {
  id: number;
  em: Timestamp;
  usuario_id: string | null;
  usuario_login: string | null;
  usuario_nome: string | null;
  tipo: TipoAuditoria;
  acao: string;
  registro: string | null;
  detalhe: string | null;
  dados: Json | null;
  ip: string | null;
  maquina: string | null;
}

export type PessoaRow = {
  id: number;
  documento: string;
  documento_norm: string;
  tipo_documento: TipoDocumento;
  nome: string;
  celular: string | null;
  empresa_id: number | null;
  observacao: string | null;
  ativo: boolean;
  criado_em: Timestamp;
  atualizado_em: Timestamp;
}

export type EmpresaRow = {
  id: number;
  nome: string;
  nome_norm: string;
  cnpj: string | null;
  criado_em: Timestamp;
}

export type TipoVeiculoRow = {
  id: number;
  nome: string;
  ativo: boolean;
}

export type VeiculoRow = {
  id: number;
  placa: string;
  placa_norm: string;
  tipo_id: number | null;
  criado_em: Timestamp;
}

/** Linha devolvida por public.portaria_grade() */
export type LinhaGrade = {
  id: number;
  entrada_em: Timestamp | null;
  saida_em: Timestamp | null;
  documento: string | null;
  nome: string | null;
  celular: string | null;
  acompanhantes: string | null;
  qtd_acompanhantes: number;
  placa: string | null;
  tipo_veiculo: string | null;
  prestador: boolean | null;
  agregado: boolean | null;
  empresa: string | null;
  usuario_entrada: string | null;
  pendencia_antiga: boolean;
}

export type LinhaHistorico = {
  id: number;
  entrada_em: Timestamp | null;
  saida_em: Timestamp | null;
  nome: string | null;
  documento: string | null;
  placa: string | null;
  tipo_veiculo: string | null;
  empresa: string | null;
}

export type MercadoriaFotoRow = {
  id: number;
  mercadoria_id: number;
  caminho: string;
  bytes: number | null;
  largura: number | null;
  altura: number | null;
  usuario_id: string | null;
  usuario_login: string | null;
  criado_em: Timestamp;
};

export type PessoaFotoRow = {
  id: number;
  pessoa_id: number;
  caminho: string;
  origem: OrigemFotoPessoa;
  bytes: number | null;
  largura: number | null;
  altura: number | null;
  usuario_id: string | null;
  usuario_login: string | null;
  criado_em: Timestamp;
  /** retirada do cadastro (0020): deixa de ser a vigente, o historico continua */
  retirada_em: Timestamp | null;
  retirada_por_id: string | null;
  retirada_por_login: string | null;
};

export type SituacaoAgendamento = "AGENDADO" | "CHEGOU" | "CANCELADO" | "NAO_COMPARECEU";

export type AgendamentoRow = {
  id: number;
  visitante_nome: string;
  visitante_documento: string | null;
  visitante_documento_norm: string;
  visitante_telefone: string | null;
  empresa: string | null;
  placa: string | null;
  placa_norm: string;
  /** Controle de portaria do Agendamento (0023). */
  veiculo: string | null;
  cor: string | null;
  saida_em: Timestamp | null;
  previsto_em: Timestamp;
  previsto_ate: Timestamp | null;
  anfitriao_id: string | null;
  anfitriao_login: string | null;
  anfitriao_nome: string | null;
  department_id: string | null;
  motivo: string | null;
  observacao: string | null;
  situacao: SituacaoAgendamento;
  acesso_id: number | null;
  chegada_em: Timestamp | null;
  recebido_por_login: string | null;
  cancelado_em: Timestamp | null;
  cancelado_por_login: string | null;
  motivo_cancelamento: string | null;
  criado_por: string | null;
  criado_por_login: string | null;
  criado_em: Timestamp;
  atualizado_em: Timestamp;
};

/** Linha devolvida por public.agendamento_agenda() */
export type LinhaAgendaDb = {
  id: number;
  visitante_nome: string;
  visitante_documento: string | null;
  visitante_telefone: string | null;
  empresa: string | null;
  placa: string | null;
  previsto_em: Timestamp;
  previsto_ate: Timestamp | null;
  anfitriao_nome: string | null;
  anfitriao_login: string | null;
  setor: string | null;
  motivo: string | null;
  observacao: string | null;
  situacao: SituacaoAgendamento;
  atrasado: boolean;
  acesso_id: number | null;
  chegada_em: Timestamp | null;
};

export type ApiChaveRow = {
  id: string;
  nome: string;
  department_id: string;
  prefixo: string;
  /** Nunca chega ao cliente: a coluna nao e concedida a `authenticated`. */
  hash: string;
  escopo: "leitura" | "escrita";
  ativo: boolean;
  expira_em: Timestamp | null;
  criado_por: string | null;
  criado_por_login: string | null;
  criado_em: Timestamp;
  ultimo_uso_em: Timestamp | null;
  ultimo_uso_ip: string | null;
  total_requisicoes: number;
  janela_inicio: Timestamp | null;
  janela_contador: number;
  revogada_em: Timestamp | null;
  revogada_por_login: string | null;
};

export type SugestaoRow = {
  id: number;
  autor_id: string;
  autor_login: string | null;
  autor_nome: string | null;
  /** Primeiro trecho da URL onde foi aberta: portaria, compras, portal, admin. */
  modulo: string;
  pagina: string | null;
  texto: string;
  situacao: SituacaoSugestao;
  resposta: string | null;
  respondida_em: Timestamp | null;
  respondida_por_login: string | null;
  criado_em: Timestamp;
  atualizado_em: Timestamp;
};

// ---------------------------------------------------------------------------
// Recebimento (0021)
// ---------------------------------------------------------------------------
export type StatusRecebimento = "AGENDADO" | "PATIO" | "DESCARGA" | "CONCLUIDO" | "CANCELADO";
export type OrigemRecebimento = "PORTAL" | "MANUAL";

export type RecebimentoConfigRow = {
  id: number;
  /** "HH:MM:SS" */
  horario_abertura: string;
  horario_fechamento: string;
  /** isodow: 1 = segunda ... 7 = domingo */
  dias_uteis: number[];
  pausa_inicio: string | null;
  pausa_fim: string | null;
  vagas_doca: number;
  antecedencia_horas: number;
  tolerancia_atraso_min: number;
  limite_volumes_reforco: number;
  ajudantes_reforco: number;
  atualizado_em: Timestamp;
  atualizado_por_login: string | null;
};

export type RecebimentoTipoVeiculoRow = {
  id: number;
  nome: string;
  duracao_min: number;
  ajudantes: number;
  ativo: boolean;
  ordem: number;
  /** Maximo por dia aceito pelo portal (conta os manuais). Nulo = sem limite. */
  limite_diario_portal: number | null;
  /** Unico horario ("HH:MM:SS") oferecido no portal. Nulo = toda a grade. */
  hora_portal: string | null;
};

export type RecebimentoBloqueioRow = {
  data: string;
  motivo: string;
  criado_por_login: string | null;
  criado_em: Timestamp;
};

export type RecebimentoFornecedorRow = {
  id: number;
  codigo_erp: string;
  razao_social: string;
  nome_fantasia: string | null;
  cnpj: string | null;
  ie: string | null;
  cidade: string | null;
  uf: string | null;
  ramo: string | null;
  situacao_erp: string | null;
  importado_em: Timestamp;
};

export type RecebimentoFornecedorAcessoRow = {
  user_id: string;
  fornecedor_id: number;
  cnpj: string;
  email_contato: string | null;
  ativo: boolean;
  trocar_senha: boolean;
  enviado_em: Timestamp;
  enviado_por_login: string | null;
  ultimo_acesso_em: Timestamp | null;
  criado_em: Timestamp;
};

export type RecebimentoAgendamentoRow = {
  id: number;
  protocolo: string;
  origem: OrigemRecebimento;
  fornecedor_id: number | null;
  fornecedor_nome: string;
  fornecedor_cnpj: string | null;
  carro_proprio: boolean;
  transportadora_nome: string | null;
  transportadora_cnpj: string | null;
  motorista_nome: string | null;
  motorista_telefone: string | null;
  placa: string | null;
  tipo_veiculo_id: number | null;
  veiculo: string;
  duracao_min: number;
  volumes: number;
  ajudantes: number;
  /** yyyy-MM-dd, horario de parede da portaria */
  data: string;
  /** "HH:MM:SS" */
  hora: string;
  status: StatusRecebimento;
  motivo_cancelamento: string | null;
  numero_pedido: string | null;
  nota_fiscal: string | null;
  criado_por: string | null;
  criado_por_login: string | null;
  criado_em: Timestamp;
  atualizado_em: Timestamp;
  chegada_em: Timestamp | null;
  inicio_descarga_em: Timestamp | null;
  concluido_em: Timestamp | null;
  cancelado_em: Timestamp | null;
  cancelado_por_login: string | null;
  /** Entrada da portaria que fez o check-in pela placa (0028) */
  acesso_id: number | null;
};

export type RecebimentoEventoRow = {
  id: number;
  agendamento_id: number;
  status_de: StatusRecebimento | null;
  status_para: StatusRecebimento;
  usuario_id: string | null;
  usuario_login: string | null;
  ocorrido_em: Timestamp;
  observacao: string | null;
};

/** Linha devolvida por public.recebimento_slots() */
export type SlotRecebimentoDb = {
  hora: string;
  disponivel: boolean;
  motivo: "FECHADO" | "BLOQUEADO" | "ANTECEDENCIA" | "PASSADO" | "LIMITE" | "LOTADO" | null;
};

/** Linha devolvida por public.recebimento_fornecedores() */
export type LinhaFornecedorDb = {
  id: number;
  codigo_erp: string;
  razao_social: string;
  nome_fantasia: string | null;
  cnpj: string | null;
  ie: string | null;
  cidade: string | null;
  uf: string | null;
  ramo: string | null;
  situacao_erp: string | null;
  com_acesso: boolean;
  acesso_ativo: boolean;
  email_contato: string | null;
  enviado_em: Timestamp | null;
  enviado_por_login: string | null;
  ultimo_acesso_em: Timestamp | null;
  total: number;
};

type Tabela<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      departments: Tabela<DepartmentRow>;
      profiles: Tabela<ProfileRow>;
      user_departments: Tabela<UserDepartmentRow>;
      portaria_empresa: Tabela<EmpresaRow>;
      portaria_pessoa: Tabela<PessoaRow>;
      portaria_tipo_veiculo: Tabela<TipoVeiculoRow>;
      portaria_veiculo: Tabela<VeiculoRow>;
      portaria_acesso: Tabela<AcessoRow>;
      portaria_acesso_acompanhante: Tabela<AcompanhanteRow>;
      portaria_mercadoria: Tabela<MercadoriaRow>;
      portaria_mercadoria_foto: Tabela<MercadoriaFotoRow>;
      portaria_pessoa_foto: Tabela<PessoaFotoRow>;
      sugestao: Tabela<SugestaoRow>;
      portaria_auditoria: Tabela<AuditoriaRow>;
      api_chave: Tabela<ApiChaveRow>;
      agendamento: Tabela<AgendamentoRow>;
      recebimento_config: Tabela<RecebimentoConfigRow>;
      recebimento_tipo_veiculo: Tabela<RecebimentoTipoVeiculoRow>;
      recebimento_bloqueio: Tabela<RecebimentoBloqueioRow>;
      recebimento_fornecedor: Tabela<RecebimentoFornecedorRow>;
      recebimento_fornecedor_acesso: Tabela<RecebimentoFornecedorAcessoRow>;
      recebimento_agendamento: Tabela<RecebimentoAgendamentoRow>;
      recebimento_evento: Tabela<RecebimentoEventoRow>;
    };
    Views: Record<string, never>;
    Functions: {
      portaria_grade: {
        Args: { p_dias?: number; p_fuso?: string };
        Returns: LinhaGrade[];
      };
      portaria_historico: {
        Args: { p_placa?: string | null; p_documento?: string | null; p_limite?: number };
        Returns: LinhaHistorico[];
      };
      portaria_ultima_visita: {
        Args: { p_placa?: string | null; p_documento?: string | null };
        Returns: Json;
      };
      portaria_registrar_entrada: { Args: { p_dados: Json }; Returns: number };
      portaria_registrar_saida: {
        Args: {
          p_acesso_id: number;
          p_forcar?: boolean;
          p_saida_em?: string | null;
          p_motivo?: string | null;
        };
        Returns: Json;
      };
      portaria_excluir_acesso: {
        Args: { p_acesso_id: number; p_motivo: string };
        Returns: undefined;
      };
      portaria_mercadoria_registrar: { Args: { p_dados: Json }; Returns: number };
      portaria_mercadoria_entregar: {
        Args: { p_id: number; p_retirado_por: string };
        Returns: undefined;
      };
      portaria_mercadoria_desfazer_entrega: { Args: { p_id: number }; Returns: undefined };
      portaria_resumo: { Args: { p_fuso?: string }; Returns: Json };
      portaria_pessoa_foto_registrar: {
        Args: {
          p_pessoa_id: number;
          p_caminho: string;
          p_origem: OrigemFotoPessoa;
          p_bytes?: number | null;
          p_largura?: number | null;
          p_altura?: number | null;
          p_acesso_id?: number | null;
        };
        Returns: number;
      };
      portaria_pessoa_foto_retirar: { Args: { p_foto_id: number }; Returns: undefined };
      has_department: { Args: { p_slug: string }; Returns: boolean };
      is_department_admin: { Args: { p_slug: string }; Returns: boolean };
      is_platform_admin: { Args: Record<string, never>; Returns: boolean };
      agendamento_agenda: {
        Args: { p_dias?: number; p_fuso?: string };
        Returns: LinhaAgendaDb[];
      };
      agendamento_registrar_entrada: {
        Args: {
          p_id: number;
          p_placa?: string | null;
          p_tipo_veiculo?: string | null;
          /** 0024: documento informado no portao, para a visita agendada sem ele. */
          p_documento?: string | null;
        };
        Returns: Json;
      };
      agendamento_marcar_chegada: {
        Args: { p_id: number; p_acesso_id?: number | null };
        Returns: Json;
      };
      agendamento_cancelar: {
        Args: { p_id: number; p_motivo?: string | null };
        Returns: undefined;
      };
      recebimento_fornecedor_atual: { Args: Record<string, never>; Returns: number | null };
      recebimento_operador: { Args: Record<string, never>; Returns: boolean };
      recebimento_admin: { Args: Record<string, never>; Returns: boolean };
      agendamento_horario_ocupado: {
        Args: { p_inicio: string; p_ignorar?: number | null };
        Returns: boolean;
      };
      agendamento_visita_entrada: {
        Args: {
          p_id: number;
          p_documento?: string | null;
          p_placa?: string | null;
          p_veiculo?: string | null;
          p_cor?: string | null;
          p_observacao?: string | null;
        };
        Returns: Json;
      };
      agendamento_visita_saida: { Args: { p_id: number; p_reabrir?: boolean }; Returns: undefined };
      agendamento_excluir_visita: { Args: { p_id: number; p_motivo?: string | null }; Returns: Json };
      recebimento_slots: {
        Args: { p_data: string; p_tipo_veiculo_id: number; p_portal?: boolean; p_fuso?: string };
        Returns: SlotRecebimentoDb[];
      };
      recebimento_restantes_portal: {
        Args: { p_data: string; p_tipo_veiculo_id: number };
        Returns: number | null;
      };
      recebimento_excluir_tipo_veiculo: { Args: { p_id: number }; Returns: Json };
      recebimento_expirar: { Args: { p_fuso?: string }; Returns: number };
      recebimento_criar: { Args: { p_dados: Json; p_fuso?: string }; Returns: Json };
      recebimento_mover: {
        Args: { p_id: number; p_para: string; p_observacao?: string | null };
        Returns: Json;
      };
      recebimento_cancelar: {
        Args: { p_id: number; p_motivo?: string | null };
        Returns: undefined;
      };
      recebimento_acompanhar: { Args: { p_protocolo: string; p_fuso?: string }; Returns: Json };
      recebimento_regras_publicas: { Args: Record<string, never>; Returns: Json };
      recebimento_fornecedores: {
        Args: {
          p_busca?: string | null;
          p_filtro?: string;
          p_limite?: number;
          p_offset?: number;
          /** 0027 */
          p_uf?: string | null;
          p_cidade?: string | null;
          p_ramo?: string | null;
          p_situacao?: string | null;
          p_email?: string | null;
          p_uso?: string | null;
          p_ordem?: string;
        };
        Returns: LinhaFornecedorDb[];
      };
      /** 0027: { ufs, ramos, situacoes } */
      recebimento_fornecedores_opcoes: { Args: Record<string, never>; Returns: Json };
      recebimento_importar_fornecedores: { Args: { p_linhas: Json }; Returns: Json };
      api_chave_autenticar: {
        Args: { p_hash: string; p_ip?: string | null; p_limite?: number };
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
