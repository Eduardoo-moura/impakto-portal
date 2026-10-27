/**
 * Relatorio com muitas colunas sai em A4 deitado. A regra @page so existe
 * enquanto a tela que a renderiza esta montada, entao vale so para ela.
 *
 * Nao e uma "pagina nomeada" (`page: paisagem`): com ela o Chrome quebra a
 * pagina antes e depois do bloco nomeado, e o conteiner do layout imprimia
 * uma folha em branco em cima e outra embaixo.
 */
export function ImpressaoPaisagem() {
  return <style>{"@page { size: A4 landscape; margin: 10mm; }"}</style>;
}
