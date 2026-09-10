"use server";

import { exigirDepartamento } from "@/lib/auth/sessao";
import {
  consultarCadastroExterno,
  verificarDisponibilidade,
  type ConsultaMotorista,
  type SaudeCadastro,
} from "./api";

/**
 * Consulta do porteiro ao cadastro externo.
 *
 * Passa pelo servidor de proposito: a chave da API da acesso a dado pessoal
 * sensivel e nao pode existir no navegador. Aqui tambem se confirma que quem
 * pergunta e da portaria - a API externa nao sabe quem esta do outro lado.
 */
export async function consultarMotorista(dados: {
  documento?: string | null;
  placa?: string | null;
}): Promise<ConsultaMotorista> {
  await exigirDepartamento("portaria");
  return consultarCadastroExterno(dados);
}

/** Sonda usada pelo indicador do rodape. Nao expoe dado de ninguem. */
export async function verificarCadastroMotoristas(): Promise<SaudeCadastro> {
  await exigirDepartamento("portaria");
  return verificarDisponibilidade();
}
