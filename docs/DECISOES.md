# Decisões de projeto e lacunas

Registro das decisões que **alteram** ou **interpretam** o que está nos `.md` de referência
(`PROJETO-WEB.md`, `TELA-CADASTRO-VEICULO.md`, `PROMPT_MIGRACAO_VERCEL_SUPABASE.md`).
Onde os dois documentos divergem, o motivo da escolha está aqui.

---

## 1. Autenticação: Supabase Auth, não a tabela `USUARIO`

**Divergência.** `PROJETO-WEB.md` §6.2 propõe uma tabela `usuario` com o hash
`PBKDF2$50000$salt$hash` do desktop, argumentando que ele é portável.
`PROMPT_MIGRACAO_VERCEL_SUPABASE.md` §4 manda usar Supabase Authentication e **não** armazenar
senha em tabela própria.

**Decisão: Supabase Auth.** O prompt de migração é o documento mais recente e mais específico
sobre a plataforma, e a autenticação própria implicaria reimplementar sessão, recuperação de
senha e rate limit à mão.

**Consequência:** as senhas do desktop **não migram**. O Supabase Auth usa bcrypt e não aceita
o formato PBKDF2 custom. O script de migração gera `usuarios-para-recriar.csv` com login, nome,
nível e situação; o administrador recria cada porteiro em `/portaria/usuarios` com uma senha
inicial, e o sistema exige a troca no primeiro acesso.

## 2. Login curto em vez de e-mail

O porteiro nunca teve e-mail no sistema — ele digita `JOAO`. O Supabase Auth exige e-mail.

**Decisão:** o campo aceita as duas coisas. Sem `@`, o sistema completa com
`NEXT_PUBLIC_DOMINIO_LOGIN` (padrão `portaria.impakto.local`). Um domínio `.local` é proposital:
não existe caixa postal, não há como alguém pedir recuperação por e-mail para um porteiro.
Quem tem e-mail corporativo digita o e-mail completo e funciona igual.

## 3. Níveis 1 e 2 viraram papel por departamento

O desktop tem `NIVEL 1|2` global. O portal é multi-departamento, então o nível vira
`user_departments.role`:

| Desktop | Aqui |
|---|---|
| Nível 1 (acesso total) | `role = 'admin'` no departamento `portaria` |
| Nível 2 (restrito) | `role = 'operador'` |
| — | `profiles.is_platform_admin` = administra a plataforma inteira |

É o caminho de evolução que o prompt §12 pede (permissões mais finas depois) sem implementar
permissão fina agora.

## 4. Uma tabela de auditoria, não uma por módulo

`portaria_auditoria` é append-only: há policy de `INSERT` e de `SELECT`, e **nenhuma** de
`UPDATE`/`DELETE` — nem o administrador apaga trilha. A leitura exige nível 1.
O `INSERT` é liberado para qualquer autenticado porque `LOGIN` precisa ser auditado antes de o
vínculo com o departamento ser resolvido; `LOGIN RECUSADO` acontece antes de existir sessão e
por isso é gravado com a service role, no servidor.

## 5. Regras de negócio no banco, não só no front

`portaria_registrar_entrada`, `portaria_registrar_saida`, as três de mercadoria e
`portaria_grade` são funções PL/pgSQL. Motivos:

- **atomicidade** — uma entrada toca `empresa`, `pessoa`, `veiculo`, `acesso`, `acompanhante` e
  `auditoria`; ou grava tudo ou não grava nada;
- **auditoria garantida** — não existe caminho de escrita que esqueça de auditar;
- **fuso** — a regra "hoje" da grade fica em um lugar só, avaliada em `America/Sao_Paulo`
  (§4.5 do PROJETO-WEB: com `DATE('now')` em UTC a grade esvaziava às 21 h).

As Server Actions em `src/lib/portaria/acoes.ts` validam de novo antes de chamar. O cliente
nunca é a única barreira.

## 6. Timer de 5 s → Supabase Realtime

O desktop recarregava a grade inteira a cada 5 s (e, na prática, o timer estava desligado).
Aqui a grade escuta `postgres_changes` em `portaria_acesso` e `portaria_mercadoria`.
Há um `setInterval` de **120 s** como rede de segurança, para o caso de o canal cair sem avisar
na rede da guarita — não é o mecanismo principal.

## 7. "OCULTAR SAÍDAS" não volta marcado sozinho

No desktop o filtro voltava marcado a cada `ATUALIZAR`, porque a grade era recriada.
Aqui ele é estado da tela e permanece como o porteiro deixou. Nasce marcado, como antes.

## 8. Sobrescrever saída passou a exigir confirmação

O desktop deixava gravar saída duas vezes sem perguntar (só registrava `SAIDA SOBRESCRITA`).
Aqui `portaria_registrar_saida` devolve conflito, a tela pergunta, e só então grava — e a
auditoria continua registrando `SAIDA SOBRESCRITA` com o valor substituído.
Também existe o `CHECK ck_saida_apos_entrada`, que o desktop não tinha; é por isso que a base
legada tem saída anterior à entrada.

## 9. Ajudantes: coleção, sem limite de 5

`portaria_acesso_acompanhante` substitui os 5 pares de colunas — o **modelo** deixou de ter
limite, que era o ponto: a forma achatada não sobreviveria a um sexto ajudante.

O **limite de 5 continua valendo**, mas mudou de natureza: no desktop era restrição técnica
(existiam 5 colunas), aqui é regra de operação (`MAX_ACOMPANHANTES`). Vale na tela e na Server
Action — o cliente nunca é a única barreira. Não está no banco de propósito: subir para 6 é
trocar um número, sem migration.

Lugares em branco são ignorados e a ordem é compactada na gravação, como o
`AjudantesPreenchidos()` fazia.

## 10. Tipos de veículo: tabela + de-para, com digitação livre

O seed já traz os 18 tipos mais usados consolidados (`3/4` absorve `3/4.` e a fração unicode).
Um tipo digitado que não existe é criado **normalizado** (maiúsculas, espaços colapsados), então
`FIORINO ` com espaço à direita nunca mais vira um segundo tipo. A revisão final da lista é
humana — é a decisão pendente nº 6 do PROJETO-WEB.

## 10b. Máscara do RG/CPF: dígitos e o `X` final, sem pontuação automática

O campo aceita **RG ou CPF** e agora recusa qualquer outro caractere, limitado a 11 posições
(nenhum documento brasileiro passa disso). Duas escolhas merecem justificativa:

- **O `X` é aceito** como último caractere: é o dígito verificador de RG em vários estados, SP
  incluído. Barrá-lo tornaria essas pessoas irregistráveis — o mesmo atrito que fez a caixa
  "É RG" ser removida do desktop em 31/08/2026.
- **Não há pontuação automática.** 10.857 dos 12.826 documentos da base têm 10 dígitos ou menos,
  ou seja, são RG — e RG não tem formato único entre os estados. Formatar como CPF acertaria a
  minoria e embaralharia o resto. A pontuação existe só na exibição (`formatarDocumento`, que
  formata CPF válido e deixa o RG intacto).

A máscara vale só para o que o porteiro digita. Valor vindo de consulta **não** é remascarado,
como no desktop: documento legado com pontuação ou prefixo de estado continua na tela como está
gravado. O celular, esse sim, é pontuado enquanto se digita — telefone brasileiro tem formato
único, ao contrário do RG.

## 11. Empresas: 1:1, sem deduplicação por similaridade

3.513 valores distintos migram um a um. Fundir por similaridade arrisca juntar empresas
diferentes; a consolidação é tarefa posterior, com tela e decisão humana (risco 3 do documento).

## 12. Fora do escopo, como o documento manda

- `CONTROLE` (37.534 linhas, sem data, encoding perdido) — não migra.
- `AGENDAMENTO` (tabela legada) — o módulo foi removido do desktop e a tabela órfã **não** é
  migrada. O agendamento voltou como funcionalidade nova (ver §13), com modelagem própria: nada
  vem da tabela antiga, que tinha `field5` genérico e nenhuma regra.
- Integração com catraca/cancela — não existe hoje.

---

## 13. Agendamento voltou, com modelagem nova

Decisão pendente nº 7 do PROJETO-WEB, resolvida: o agendamento **volta**, como requisito novo.
A tabela `AGENDAMENTO` do desktop continua fora da migração — ela tinha `field5` genérico e
nenhuma regra; não há o que aproveitar.

Escolhas que precisaram de julgamento:

- **Quem agenda é quem espera a visita**, não a portaria. Compras agenda o fornecedor, RH agenda
  o candidato. A portaria só consulta e dá baixa. Por isso a policy de `INSERT` é de qualquer
  usuário autenticado, e não de um departamento — mas a tela vive em `/agendamento`, que segue a
  regra do portal: quem precisa agendar recebe o setor Agendamento em `/admin/usuarios`.
- **A portaria não edita a visita.** Só registra a chegada, por uma função `SECURITY DEFINER`
  que mexe apenas na situação. Se a portaria pudesse alterar tudo, o combinado entre setores
  passaria a ser reescrito no portão, sem rastro.
- **Atrasado continua na tela.** Quem foi esperado ontem e não chegou não some da agenda; sai em
  âmbar, a mesma cor que a grade usa para pendência de dia anterior. Sumir seria pior: o porteiro
  receberia a visita sem saber que ela era esperada.
- **A baixa não pode derrubar a entrada.** Se a gravação do acesso funciona mas a baixa na agenda
  falha, o acesso continua valendo e a falha vai para o log. É o mesmo princípio da auditoria
  (§4): apoio não derruba a operação do portão.
- **Horário é o da portaria.** `datetime-local` devolve o horário de parede do navegador; a
  conversão para o fuso da portaria é explícita. Quem agenda de casa, de outro fuso, ainda está
  marcando uma visita que acontece no portão.

## 14. Foto do motorista: no cadastro, e a entrada aponta

A portaria confere o rosto de quem entra. No formulário de entrada, a foto vem da webcam do
balcão ou de um arquivo anexado, e a do cadastro aparece assim que o documento é reconhecido.

- **A foto é do cadastro da pessoa, não de cada acesso.** O mesmo motorista volta toda semana.
  Fotografar a cada entrada gastaria perto de 18 MB/dia de Storage para guardar o mesmo rosto, e
  o 1 GB do plano free acabaria em cerca de dois meses.
- **Mas o acesso continua sendo documento histórico (PROJETO-WEB 6.3).** Foto nova não substitui
  a antiga: é linha nova em `portaria_pessoa_foto`, e cada acesso grava em `pessoa_foto_id` a
  foto que valia quando a pessoa entrou. Sem isso, o registro do ano passado passaria a mostrar o
  rosto de hoje. O vínculo é um gatilho em `portaria_acesso`, para valer em qualquer inserção.
- **Por isso a foto não tem UPDATE nem DELETE.** A foto de mercadoria se apaga (migration 0009)
  porque nada aponta para ela; esta é referenciada pelos acessos. Foto errada se corrige tirando
  outra, que passa a ser a vigente. Desde a migration 0020 ela também pode ser retirada do cadastro
  sem ser apagada (§18).
- **É opcional.** Webcam quebrada, permissão negada ou sistema aberto pelo IP da rede — onde o
  navegador não libera a câmera, por não ser HTTPS — não podem parar o portão. ANEXAR fica sempre
  ao lado da webcam.
- **A foto não derruba a entrada.** Ela sobe depois que o acesso existe, porque pessoa nova só
  ganha id dentro da gravação. Se o envio falhar, a entrada continua valendo e a falha aparece na
  tela, como na baixa da agenda (§13).
- **Rosto é dado pessoal (LGPD).** Mesmo bucket privado das mercadorias, sempre por URL assinada
  de curta duração. O prazo de retenção da lacuna 2, abaixo, precisa cobrir as fotos também.

## 15. Fotos em WebP, inclusive no iPhone

As fotos de mercadoria e de motorista são gravadas em WebP: na mesma qualidade visual, ocupam
menos que JPEG, o que estica o 1 GB de Storage do plano free.

- **Safari nunca codificou WebP no canvas.** No Mac e no iPhone, pedir WebP ao `toBlob` devolve
  PNG, sem erro nenhum. O tipo do arquivo gerado é conferido; se não veio WebP, a codificação usa o
  libwebp em WebAssembly (`@jsquash/webp`), carregado só nesse caso. Isso importa porque a foto do
  pacote é tirada no celular, pelo QR do balcão.
- **Duas exceções ficam fora do WebP, de propósito.** A imagem que o navegador não consegue abrir
  (HEIC anexado no Windows, por exemplo) sobe como veio; e, se o WebAssembly não carregar, a foto
  sobe em JPEG reduzido. Foto em outro formato é melhor que foto perdida.
- **A captura da webcam é PNG**, sem perda. A única compressão com perda é a do envio.
- **Fotos gravadas antes continuam como estão.** O formato não muda nada na exibição.

## 16. Sugestões solicitadas: botão flutuante, resposta do administrador

Toda tela logada tem o botão **💡 Sugestão** no canto inferior esquerdo — na portaria, só o ícone, em cima do
farol da API de motoristas. Quem sugere acompanha as próprias sugestões e a resposta no mesmo
botão; o administrador da plataforma trata tudo em `/admin/sugestoes`.

- **O X esconde o botão até o próximo login**, não para sempre. A marca guardada é o horário do
  login atual: entrar de novo ou trocar de turno traz o botão de volta.
- **O banco decide o autor e a situação inicial.** Um gatilho grava quem está logado e força
  `NOVA`; o grant por coluna só deixa o autor gravar módulo, página e texto, e o administrador só
  muda situação e resposta. Ninguém reescreve o texto de ninguém.
- **Exclusão (0015).** O administrador exclui qualquer sugestão. Quem escreveu exclui a própria
  só enquanto ela está Nova e ninguém da administração mexeu nela — depois disso, a resposta não
  some sem rastro.
- **O setor sai da URL** (primeiro trecho: portaria, compras, portal…), sem pedir para a pessoa
  escolher. A query string é descartada: filtro de relatório pode carregar nome ou documento.

## 17. Parecer do cadastro de motoristas: só o administrador vê

A consulta à API de motoristas devolve o status do cadastro (aprovado, em análise, reprovado).
Esse veredito conta **por que** a empresa aceitou ou recusou o motorista — triagem criminal,
entrevista, ficha cadastral — e passou a ser restrito ao administrador (do departamento ou da
plataforma).

- **O corte é no servidor, não na tela.** `consultarMotorista` remove `status`, `situacao` e
  `rotuloStatus` antes de responder a quem não é administrador: esconder só na renderização
  deixaria o parecer no payload da ação, visível no F12.
- **O porteiro continua vendo o cadastro**, sem o veredito: nome, veículo, placa e protocolo, que
  é o que ele usa para conferir e preencher a entrada. "Não encontrado" e "cadastro indisponível"
  continuam aparecendo para todo mundo — são sobre a consulta, não sobre a pessoa.
- **Para o administrador nada mudou**: cor, título e o aviso de que a entrada de reprovado pode
  ser registrada mesmo assim (decisão de quem está no portão, §4.2 do PROJETO-WEB).

## 18. Excluir a foto do motorista: retirar do cadastro, sem apagar

A operação pediu um botão para excluir a foto do cadastro do motorista (foto de outra pessoa, foto
ruim sem webcam à mão para substituir, motorista que pediu). O botão **EXCLUIR FOTO** fica ao lado
da foto no formulário de entrada e pede confirmação.

- **Excluir aqui é retirar, não apagar.** A linha e o arquivo ficam; a foto ganha `retirada_em`
  (migration 0020). Os acessos que já apontam para ela continuam mostrando o rosto conferido no
  portão — o mesmo motivo do §14 para a foto não ter DELETE.
- **A vigente passa a ser a mais recente não retirada.** Se havia uma foto anterior, ela volta a
  valer e aparece na tela; quem quiser o cadastro sem foto retira de novo. Entrada nova não se
  vincula a foto retirada (o gatilho de vínculo foi reescrito).
- **Qualquer porteiro pode retirar**, como já pode tirar foto nova (que substitui a vigente) e
  apagar foto de mercadoria. A tabela continua sem policy de UPDATE: a única porta é a função
  `portaria_pessoa_foto_retirar`, que grava `FOTO DO MOTORISTA RETIRADA` na auditoria.
- **A retirada vale na hora**, sem esperar SALVAR ENTRADA: é correção do cadastro, não parte da
  visita em andamento.
- **Não atende a um pedido de eliminação pela LGPD.** O arquivo continua no bucket e nas entradas
  antigas. Apagar de fato depende do prazo de retenção (lacuna 2, abaixo).

## 19. Cabeçalho redesenhado (todo o portal)

Começou na Portaria e foi estendido a todas as telas logadas: Portal, Administração, Agendamento
e módulos em construção usam a mesma `BarraSuperior`. Cada tela informa só o que tem de próprio:
abas, linha de resumo, API REST e troca de usuário.

- **Abas em pílulas, só com a inicial maiúscula.** Exceção pedida à regra do "tudo em
  maiúsculas" herdada do desktop. A regra continua valendo para os dados digitados e o resto da
  tela. A Administração ganhou abas no mesmo formato (Usuários e setores, Sugestões).
- **Trocar usuário, API REST e Sair saíram da barra** e foram para o menu do chip do usuário. O
  nome continua à vista no chip (o "USUÁRIO: &lt;nome&gt;" do desktop), salvo abaixo de 1100 px,
  onde fica só a inicial. Trocar usuário continua só na Portaria, a única com turno.
- **O chip mostra o nível nos módulos para os dois tipos de usuário**: Nv 1 para administrador,
  Nv 2 para operador. Antes só aparecia a marca do nível 1. No Portal, só o administrador da
  plataforma mostra nível: os outros usuários podem ter níveis diferentes em cada setor.
- **A linha de resumo do dia é só da Portaria**; nas outras telas ela não aparece.
- **A logo fica direto sobre a barra**, sem selo escuro no tema claro, com a arte de cada tema.
  O filete amarelo sob a barra continua.
- **O fundo animado do login corre por trás da barra**, nos dois temas: o mesmo que o usuário
  escolheu no login (fluxo ou aurora, guardado no navegador). A aurora sai dos dois cantos de cima
  (esquerdo e direito); o fluxo só do direito, porque as curvas convergem para o centro e, vindo
  dos dois lados, o miolo viraria um nó. Alcance: pleno até 20% e some em 70%, com a aurora em 70%
  de opacidade no tema escuro e cheia, com o dobro de saturação, no claro (sobre o branco ela saía
  lavada), e o fluxo com opacidade cheia. O fluxo usa 40% das curvas do login, com traço 1,5× mais
  grosso, para não virar mancha em 64 px. Custo: o fluxo é um canvas redesenhado a cada quadro
  enquanto a tela estiver aberta; a aurora é só CSS. Os dois ficam parados com o "reduzir
  movimento" do sistema.

## Lacunas que precisam de decisão do usuário

Herdadas do §13 do PROJETO-WEB, atualizadas para esta implementação:

1. **Domínio de login.** `portaria.impakto.local` é um palpite. Se a empresa tem domínio real e
   quer que o porteiro use o e-mail corporativo, é só trocar a variável de ambiente.
2. **Retenção de dados (LGPD).** A base tem CPF, RG, nome e celular de ~12.800 pessoas. Nenhuma
   política de expurgo foi implementada porque o prazo precisa vir do jurídico.
3. **Cadastro de pessoas consultável.** As tabelas `portaria_pessoa` e `portaria_veiculo` já
   existem e são alimentadas a cada entrada, mas a busca continua sendo "última visita", como no
   desktop, para não mudar o hábito do porteiro. Virar cadastro consultável é uma tela nova.
4. **Notificação ao destinatário da mercadoria.** Exige cadastro de funcionários, que não existe.
5. **Multi-portaria/guarita.** O modelo não tem coluna de unidade. Se houver mais de uma
   portaria, é preciso decidir antes de migrar os dados.
6. **Revisão dos tipos de veículo** (decisão 6 do documento original) — quem assina a lista.
7. **Backup.** O Supabase faz backup no plano pago; no plano free, não. Sem isso, o requisito de
   "dump diário + retenção de 30 dias + teste de restauração" não está atendido.
