"use server";

import { exigirDepartamento } from "@/lib/auth/sessao";
import {
  consultarCadastroExterno,
  semParecer,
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
 *
 * O PARECER SAI AQUI, NAO NA TELA. Aprovado, em analise e reprovado so vao
 * para o administrador; para o porteiro os campos nem chegam ao navegador.
 * Esconder na renderizacao deixaria o veredito no payload da acao, a um F12
 * de distancia - e o motivo de restringir e justamente o conteudo do dado.
 */
export async function consultarMotorista(dados: {
  documento?: string | null;
  placa?: string | null;
}): Promise<ConsultaMotorista> {
  const { ehAdmin } = await exigirDepartamento("portaria");
  const consulta = await consultarCadastroExterno(dados);

  if (ehAdmin || !consulta.motorista) return consulta;
  return { motorista: semParecer(consulta.motorista), indisponivel: consulta.indisponivel };
}

/** Sonda usada pelo indicador do rodape. Nao expoe dado de ninguem. */
export async function verificarCadastroMotoristas(): Promise<SaudeCadastro> {
  await exigirDepartamento("portaria");
  return verificarDisponibilidade();
}
