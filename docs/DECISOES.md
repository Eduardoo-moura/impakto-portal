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

## 20. Recebimento de mercadorias: módulo próprio, a partir do protótipo

Referência: `ESPECIFICACAO-MIGRACAO.md` (protótipo HTML que guardava tudo no `localStorage`).
Dele vieram regras, dados, fluxos, permissões e textos; a implementação foi descartada.
Migration `0021`, código em `src/lib/recebimento/` e `src/components/recebimento/`.

- **Módulo separado do Agendamento.** Setor `recebimento`, rota `/recebimento`. O Agendamento
  continua sendo a agenda de visitas (§13). As telas "Visitantes" e "Controle de portaria" do
  protótipo **não** foram trazidas: o portal já tem a agenda de visitas e a entrada pela portaria,
  com regras melhores (CPF, foto, auditoria).
- **Perfis da especificação no modelo do portal:**

  | Protótipo | Aqui |
  |---|---|
  | `admin` | Nível 1 do setor Recebimento (ou administrador da plataforma) |
  | `recebimento` | Nível 2 do setor Recebimento |
  | `portaria` | Quem tem o setor Portaria **e** o setor Recebimento: faz o check-in no quadro |
  | `compras` | Sem perfil próprio. Quem precisar ver o quadro recebe o setor Recebimento |

  O módulo Portaria **não** foi alterado: o porteiro que faz o check-in recebe também o setor
  Recebimento (nível 2) e opera pelo `/recebimento`. Relatórios ficam para todo o setor
  Recebimento, inclusive o de manuais (D-12).
- **Transições por perfil (D-08)**, conferidas em `recebimento_mover`: portaria faz o check-in e
  pode desfazê-lo; o Recebimento anda entre Pátio, Descarga e Concluído nos dois sentidos, mas não
  entra nem sai de Agendado; o nível 1 move para qualquer coluna.
- **Nada é apagado (D-02).** O "não compareceu" vira `CANCELADO` com motivo, depois do horário
  **mais uma tolerância configurável, padrão 30 min** (D-03). O "excluir" do administrador também
  é cancelamento com motivo. Cada mudança grava `recebimento_evento` (D-09) e o carimbo da etapa
  (`chegada_em`, `inicio_descarga_em`, `concluido_em` — D-10).
- **Caminhão sem aviso (D-04).** O manual tem "o veículo já está no portão": nasce em
  Aguardando no pátio, sem reservar horário — a doca já está ocupada de fato.
- **Vaga revalidada no banco (D-06)**, com trava por data (`pg_advisory_xact_lock`). A grade da
  tela é só uma prévia. A janela de descarga **não** precisa caber no expediente nem desviar do
  almoço (D-05, mantido como no protótipo).
- **Duração da descarga congelada no agendamento.** Mudar o tempo de um veículo nas
  configurações não mexe nas reservas já feitas.
- **Protocolo** `IMK-AAAAMMDD-NNNN` sempre com a data de criação, único no banco (D-07).
- **Kanban mostra também o pátio de dias anteriores**, em âmbar (a cor de pendência da grade da
  portaria). O protótipo escondia tudo que não era de hoje; um caminhão parado desde ontem não
  pode sumir. Os indicadores contam só hoje.
- **Fornecedor é usuário do Supabase Auth sem perfil.** Não aparece em `/admin/usuarios`, não
  recebe setor e é barrado de toda tela interna (`exigirSessao`). O vínculo é
  `recebimento_fornecedor_acesso`; o gatilho de perfil ignora `user_metadata.tipo = fornecedor`.
- **Login do fornecedor pelo CNPJ** (aba Fornecedor no login). O servidor acha o e-mail do Auth
  pelo CNPJ (`recebimento_fornecedor_acesso` → Auth). Esse e-mail é o **de contato** do cadastro,
  quando há; sem ele (ou se já for de outra conta do portal), é o sintético
  `<cnpj>@fornecedor.<NEXT_PUBLIC_DOMINIO_LOGIN>`. A senha é gerada pelo nível 1 em Fornecedores,
  aparece uma vez e precisa ser trocada no primeiro acesso (D-23). Desativar bane o usuário no Auth
  e corta o RLS.
- **"Esqueci minha senha" do fornecedor**, pelo CNPJ (`/login/esqueci-senha?tipo=fornecedor`). O
  link vai para o e-mail de contato do cadastro, pelo mesmo SMTP, template e rota
  (`/auth/confirmar`) dos usuários; nunca para um endereço digitado na hora. Resposta única, exista
  o CNPJ ou não. Sem e-mail de contato nada é enviado e o pedido fica na trilha — quem gera senha
  nova é a Impakto. O e-mail de contato pode ser trocado na lista de fornecedores sem gerar senha.
- **Login do usuário aceita o nome completo**, além de login e e-mail, desde que o nome seja único
  entre os ativos. Dois homônimos caem no erro genérico.
- **Base do ERP importada pela tela** (CSV do rel061, lido no navegador em Windows-1252). Importa
  todas as linhas e guarda a `SITUACAO`; nenhum fornecedor é apagado (D-30 continua em aberto).
  O CNPJ do cadastro precisa ser válido para gerar acesso. Dois códigos do ERP com o mesmo CNPJ:
  só um entra, porque o login é o CNPJ.
- **Cadastro de fornecedores na Administração.** Aba **Fornecedores** em `/admin`, ao lado de
  Usuários e setores: o fornecedor é uma conta do portal. É a mesma tela do Recebimento (nível 1),
  com importação do ERP, geração de acesso e o **cadastro manual** de quem ainda não está no ERP.
  O manual recusa CNPJ ou código repetidos; sem código do ERP, grava `M` + CNPJ. Limite conhecido:
  quando esse fornecedor chegar depois na importação do rel061, com o código de verdade, ele entra
  como outra linha com o mesmo CNPJ — o acesso continua na linha manual.
- **Validações (D-21):** CNPJ com dígito verificador, placa nos dois formatos da portaria,
  telefone com DDD.
- **Fornecedor cancela o próprio agendamento** enquanto o veículo não chegou (parte de D-28/EV-1).
  Remarcar é cancelar e agendar de novo.
- **Acompanhamento público** em `/acompanhar` (rota pública no middleware), por
  `recebimento_acompanhar`, que devolve só protocolo, fornecedor, veículo, volumes, ajudantes,
  horário e status. Sem Realtime para quem não tem login: consulta a cada 5 s enquanto a entrega
  estiver em andamento.
- **WhatsApp** só aparece com `NEXT_PUBLIC_WHATSAPP_RECEBIMENTO` configurado (D-29).

- **Portal do fornecedor com as páginas públicas do protótipo** (`localhost:8080`: Início,
  Dúvidas, Acompanhamento e o fluxo de agendamento). `/fornecedor` abre na Início, com as abas
  Início · Meus agendamentos · Novo agendamento · Acompanhar · Dúvidas. Visual do protótipo com os
  tokens do projeto: o amarelo é o `destaque` das abas e o azul-escuro é o `marca-900`.
- **Módulo Agendamento = painel administrativo do protótipo** (`admin/dashboard.html`), "com todos
  os acessos", **no layout padrão do portal**: barra superior com abas em pílula, sem o menu lateral
  do protótipo. Abas Visitantes · Controle de portaria · Relatórios · Fornecedores ·
  Configurações. Saíram a pedido o Kanban da doca ("Recebimento" no protótipo), que fica só no
  módulo Recebimento, e Usuários, que fica só em `/admin/usuarios`.
- **Relatórios do Agendamento são de visitas** (27/10): todas, com entrada, não compareceram e
  canceladas, pela data prevista, com CSV e impressão. No começo a aba repetia o relatório de
  entregas do protótipo (entradas, manuais ou todos), mas sem o Kanban nada chegava a "concluído"
  e ele só aparecia vazio. As entregas seguem no relatório do módulo Recebimento.
- **Setor Agendamento vale o setor Recebimento** (0023): `recebimento_operador()` e
  `recebimento_admin()` contam os dois setores, e as funções/policies da 0021/0022 foram reescritas
  com eles. Nível 1 do Agendamento = administrador (Fornecedores e Configurações); nível 2 = equipe.
  Quem não alcança uma aba vê "Acesso restrito", como no protótipo.
- **Visitantes e Controle de portaria do protótipo** sobre a agenda de visitas (§13): reunião de 1 h
  nos horários fixos 08–11 h e 13–16 h (D-13 mantido), uma visita por horário na empresa inteira
  (`agendamento_horario_ocupado`), sem fim de semana, exclusão com confirmação (D-15). A visita
  ganhou veículo, cor e saída; entrada e saída são o instante do clique, com "reabrir" para a saída
  por engano (`agendamento_visita_entrada`/`_saida`). A antiga tela de visitas do Agendamento foi
  substituída por essas duas.
- **Confirmar a entrada da visita lança no Movimento** (0024), nas duas portas: na Agenda da
  Portaria e no Controle de portaria do Agendamento. A visita agendada sem CPF não manda mais o
  porteiro ao formulário completo: o documento é pedido na própria janela (na Agenda, CPF válido,
  como para o motorista; no Controle, CNH, CPF ou RG — 11 dígitos têm de ser CPF válido). A saída
  registrada no Controle é lançada no mesmo acesso do Movimento; "reabrir" só vale para visita sem
  acesso, porque a saída do Movimento se corrige no Movimento.
- **Excluir a visita na agenda exclui a entrada no Movimento** (0025, `agendamento_excluir_visita`),
  no calendário de Visitantes, no Controle de portaria e na Agenda da Portaria (botão só para o
  nível 1). A visita excluída some das listas. A visita não é apagada: fica cancelada
  com o motivo, como já era. O acesso no Movimento é apagado com a mesma trilha da exclusão da
  Portaria (registro inteiro na auditoria). Visita que não entrou: quem agendou ou o nível 1.
  Visita que entrou: só o nível 1 do Agendamento ou da Portaria, e com motivo — é exclusão de
  registro de movimento.
- **E o inverso: excluir a entrada no Movimento cancela a visita na agenda** (0026, reescreve
  `portaria_excluir_acesso`). Antes a visita só perdia o vínculo e ficava "chegou" sem acesso,
  aparecendo como se a pessoa tivesse entrado. Agora ela fica cancelada com o motivo da exclusão
  e grava VISITA EXCLUIDA na auditoria. A permissão não muda: nível 1 da Portaria, com motivo.

Fica em aberto: limite de tentativas no acompanhamento público (o protocolo é adivinhável e
expõe o nome do fornecedor), critério de filtro do rel061 (D-30), número do WhatsApp (D-29) e a
migração dos dados do `localStorage` do protótipo (§16 da especificação), que depende dos arquivos
exportados de cada máquina.

## 21. Sino do Agendamento: aviso de entrada do visitante

Quando a portaria dá entrada numa visita (pela agenda da Portaria, pelo Movimento ou pelo Controle
de portaria do Agendamento), o sino na barra do Agendamento acende e, se a pessoa permitiu, sobe
uma notificação do sistema (o aviso do canto da tela no Windows).

- **Quem recebe:** quem agendou a visita e o anfitrião, não o setor inteiro. Avisar todo mundo de
  toda visita vira ruído e ensina a ignorar o sino. O aviso sai mesmo quando quem agendou deu a
  entrada com o próprio usuário: a pessoa quer saber de toda chegada das suas visitas.
- **O que conta como entrada:** situação `CHEGOU` com `recebido_por_login` preenchido, que só as
  funções de entrada da portaria gravam. Mudar o status à mão não dispara aviso.
- **Sem tabela de notificações:** o sino lista as entradas dos últimos 7 dias direto de
  `agendamento`, e o "lido" fica no `localStorage` de cada navegador. É conforto, não registro: a
  entrada em si está no Movimento.
- **Só com o portal aberto:** a notificação do Windows usa a Notification API do navegador, então
  exige uma aba do Agendamento aberta (pode estar em segundo plano). Aviso com o navegador fechado
  pediria Web Push (service worker + chaves VAPID), que fica para depois se fizer falta.

## 22. Feriados nacionais no calendário de Visitantes

O calendário de Visitantes mostra os feriados nacionais (nome em vermelho, célula como a de fim de
semana) e os pontos facultativos de Carnaval e Corpus Christi (nome em âmbar). Escolher uma dessas
datas na nova reunião ou na edição mostra um aviso.

- **Informa, não bloqueia:** a empresa pode ter expediente num feriado, e Carnaval e Corpus Christi
  nem são feriado por lei. O servidor continua recusando só o fim de semana.
- **Calculado no código** (`src/lib/agendamento/feriados.ts`): datas fixas e as móveis a partir da
  Páscoa, sem tabela nem API externa. Consciência Negra (20/11) entra a partir de 2024
  (Lei 14.759/2023). Feriados estaduais e municipais ficam de fora; se fizerem falta, pedem uma
  tabela editável nas Configurações.

## 23. Dashboard de recebimento mostra os próximos dias

O protótipo (6.9) mostrava no quadro só as entregas do dia. Como o portal do fornecedor exige
antecedência (24 h por padrão), nenhum agendamento feito por ele aparecia no dashboard até o
próprio dia. Agora o quadro carrega também os agendamentos futuros não cancelados: ficam na coluna
Agendado, depois dos de hoje, sob o separador "Próximos dias", com a data no cartão. Os KPIs de
hoje continuam só com o dia; um quarto KPI conta os dos próximos dias. A regra de check-in não
mudou: o banco não a prende à data, então um caminhão adiantado pode ser recebido.

O "não compareceu" (D-02/D-03) continua sendo cancelado automaticamente depois do horário mais a
tolerância, mas não some mais do quadro: até o fim do dia ele fica na coluna Agendado, com borda
tracejada e o selo "Não compareceu", só para consulta: não tem botões nem arrasta, porque o banco
recusa mover cartão cancelado. Os que o sistema já tinha cancelado no dia aparecem do mesmo jeito,
sem mexer em dado. Caminhão que chega depois disso entra por um agendamento manual novo, ou
pela própria entrada na portaria (§24).

## 24. Entrada na portaria faz o check-in do recebimento pela placa

Antes o porteiro registrava a entrada no Movimento e repetia o check-in no quadro do
Recebimento. Agora um gatilho em `portaria_acesso` (migration 0028) move sozinho o cartão para
"Aguardando no pátio" quando a placa da entrada bate com uma entrega do mesmo dia:

- a placa é comparada só por letras e números e precisa estar completa (7 caracteres), então
  hífen e máscara não atrapalham e "S/ PLACA" nunca casa;
- vale para o AGENDADO e também para o "não compareceu" do dia: o caminhão que chega depois da
  tolerância chegou de fato, e o cartão volta para o pátio;
- se houver mais de uma entrega da placa no dia, fica a de horário mais próximo da entrada;
- entrega de outro dia não é tocada: caminhão adiantado continua pelo check-in manual;
- a trilha do cartão registra o porteiro e o acesso, e `recebimento_agendamento.acesso_id`
  guarda o vínculo, como `agendamento.acesso_id` nas visitas;
- antes de salvar, assim que a placa digitada fica completa (sem esperar o Enter, que continua
  sendo a busca que preenche os campos), o Movimento mostra a faixa "Entrega de fornecedor
  agendada — hoje às HH:MM (fornecedor)". Só isso, a pedido: o porteiro lê num relance;
- a entrada já vem preenchida com o que o fornecedor informou: motorista, telefone, veículo e,
  como empresa, o fornecedor. Com a placa completa, só os campos vazios são ocupados; no Enter, o
  motorista do agendamento passa na frente do histórico da placa (é quem vem hoje). O portal não
  pede CPF: o documento só é aproveitado do cadastro de motoristas ou da última visita quando o
  nome é o mesmo do agendamento — senão fica em branco, porque CPF de outro motorista gravaria a
  entrada no nome errado;
- depois de salvar, o Movimento avisa o porteiro com o protocolo que recebeu o check-in;
- excluir a entrada no Movimento devolve para Agendado o cartão que ainda está no pátio; se a
  descarga já começou, só o vínculo é solto;
- falha no gatilho vira WARNING e não desfaz a entrada (operação de apoio não derruba a do
  portão). A saída na portaria não mexe no cartão: concluir continua com o Recebimento.

## 25. Concluir no recebimento dá a saída na portaria

O caminho inverso do §24. Quando o cartão vai para Concluído, um gatilho em
`recebimento_agendamento` (migration 0029) registra a saída do veículo na portaria:

- o acesso é o que fez o check-in (`acesso_id`); cartão sem vínculo (check-in feito à mão no
  quadro) procura a entrada ainda aberta da mesma placa desde a véspera do dia agendado — o
  caminhão que dormiu no pátio também sai — e grava o vínculo;
- a saída leva o horário da conclusão e o login de quem concluiu; a auditoria da portaria
  registra "SAIDA REGISTRADA" com o protocolo da entrega. Entrada que já tem saída não é tocada;
- a gravação é feita pelo próprio gatilho, e não por `portaria_registrar_saida`: quem conclui é
  a equipe do Recebimento, que não precisa ter o setor Portaria;
- voltar o cartão de Concluído desfaz a saída se foi a conclusão que a deu (mesmo horário), com
  "SAIDA DESFEITA" na auditoria. Saída dada pelo porteiro fica como está;
- falha vira WARNING e o cartão conclui do mesmo jeito: o porteiro ainda dá a saída pelo botão.

## 26. Carreta no portal: até 3 por dia, só às 09:00

Pedido: no portal do fornecedor, no máximo 3 carretas por dia, e carreta só no horário das
09:00. A regra não foi amarrada ao nome "CARRETA": virou parâmetro do tipo de veículo
(migration 0030), editável em Configurações como a duração e os ajudantes:

- `limite_diario_portal` — quantos agendamentos desse veículo o portal aceita no dia;
- `hora_portal` — único horário oferecido a esse veículo no portal (hora cheia, porque a grade
  é de hora em hora).

A CARRETA nasce com 3 e 09:00; os outros veículos ficam sem restrição. Detalhes:

- vale **só para o portal**. O agendamento manual (Recebimento, Agendamento, Portaria) continua
  livre, mas **conta** no limite: o limite é de carretas no dia, não de carretas vindas do
  portal. Cancelado não conta; concluído conta (o limite é diário, não de vagas simultâneas);
- no portal, a grade da carreta mostra só o 09:00; com o limite atingido ele aparece como
  "Limite do dia". A vaga na doca (§20, 6.6) continua valendo por cima disso;
- `recebimento_criar` confere de novo sob a trava por data (D-06), então dois fornecedores não
  levam a mesma última carreta do dia;
- a etapa de horários mostra quantas sobram no dia escolhido ("restam 2 vagas de 3"). Só o
  texto fixo "até 3 por dia" fazia o fornecedor achar que o limite era dele. Como pela RLS ele
  só vê os próprios agendamentos, o número vem de `recebimento_restantes_portal` (migration
  0031), que devolve só a contagem, sem dizer quem agendou.

## 27. Tipo de veículo pode ser excluído

Antes só dava para desativar. Agora a tela de Configurações tem **Excluir** em cada veículo
(migration 0032):

- o agendamento já guarda o veículo congelado (`veiculo`, `duracao_min`, `ajudantes`), então a
  FK `tipo_veiculo_id` passou a `ON DELETE SET NULL`: excluir solta o vínculo e o histórico e
  os relatórios continuam com o nome;
- a exclusão passa por `recebimento_excluir_tipo_veiculo`, que recusa veículo com entrega em
  andamento (agendada, no pátio ou descarregando). Essas entregas contam no limite diário do
  portal (§26), que é pelo `tipo_veiculo_id`; sem o vínculo, deixariam de contar;
- só o nível 1 do Recebimento/Agendamento exclui. Desativar continua existindo para tirar o
  veículo das opções sem perder o cadastro;
- a linha nova do "+ Veículo" que ainda não foi salva tem **Descartar**.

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
