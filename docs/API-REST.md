# API REST — IMPAKTO

API de **leitura** dos dados do portal. Serve para painéis, relatórios e integrações com outros
sistemas. Autenticação por chave; não há login, cookie nem OAuth.

- **Base:** `https://impakto-portal.vercel.app/api/v1`
- **Formato:** JSON (UTF-8)
- **Método:** `GET` apenas. `POST`, `PUT` e `DELETE` respondem **405** — escrita por API não existe.
- **Fuso das datas:** `America/Sao_Paulo`

---

## 1. Chave de acesso

A chave é criada no portal pelo administrador da plataforma:

1. entre no módulo (ex.: **Portaria**);
2. clique em **API REST**, no topo da tela;
3. informe um nome (quem vai usar a chave) e a validade;
4. **copie o token na hora.** Ele aparece uma única vez; depois fica gravado só o resumo
   (`impakto_sk_abc123…`). Perdeu, gere outra e revogue a antiga.

O token começa com `impakto_sk_`. Trate-o como senha: ele lê dados pessoais (nome, CPF, celular).

Cada chave nasce presa a **um módulo** e com escopo de **leitura**. Pedir outro módulo com ela
responde **403**.

### Como enviar

Um cabeçalho ou o outro, como preferir:

```
X-API-Key: impakto_sk_SEU_TOKEN
```
```
Authorization: Bearer impakto_sk_SEU_TOKEN
```

---

## 2. Teste rápido

```bash
curl -H "x-api-key: impakto_sk_SEU_TOKEN" \
  https://impakto-portal.vercel.app/api/v1/portaria/resumo
```

PowerShell:

```powershell
Invoke-RestMethod `
  -Uri "https://impakto-portal.vercel.app/api/v1/portaria/resumo" `
  -Headers @{ "x-api-key" = "impakto_sk_SEU_TOKEN" }
```

Resposta (os números são de exemplo):

```json
{
  "modulo": "portaria",
  "recurso": "resumo",
  "dados": {
    "entradas_hoje": 94,
    "dentro_agora": 13,
    "mercadorias_pendentes": 1
  }
}
```

---

## 3. Recursos da Portaria

### 3.1 `GET /portaria/acessos`

Entradas e saídas de veículos e pessoas. **Sem período informado, devolve os últimos 7 dias** —
nunca a base inteira.

| Parâmetro   | Descrição                                                | Exemplo       |
| ----------- | -------------------------------------------------------- | ------------- |
| `de`        | Data inicial (`AAAA-MM-DD`)                               | `2026-09-01`  |
| `ate`       | Data final, **inclusiva**                                 | `2026-09-17`  |
| `dentro`    | `true` = só quem ainda não registrou saída                | `true`        |
| `placa`     | Placa; espaço e hífen são ignorados                       | `GCT6604`     |
| `documento` | CPF ou RG, só dígitos                                     | `52998224725` |
| `pagina`    | Página, a partir de 1 (padrão `1`)                        | `2`           |
| `limite`    | Linhas por página: padrão `100`, máximo `500`             | `250`         |

```bash
curl -H "x-api-key: $TOKEN" \
  "https://impakto-portal.vercel.app/api/v1/portaria/acessos?de=2026-09-01&ate=2026-09-17&limite=5"
```

Resposta, encurtada e com valores de exemplo:

```json
{
  "modulo": "portaria",
  "recurso": "acessos",
  "periodo": { "de": "2026-09-01", "ate": "2026-09-17", "fuso": "America/Sao_Paulo" },
  "pagina": 1,
  "porPagina": 5,
  "total": 1312,
  "dados": [
    {
      "id": 104372,
      "entrada_em": "2026-09-16T07:15:22+00:00",
      "saida_em": null,
      "nome_snapshot": "RAQUEL APARECIDA DA MOTA",
      "documento_snapshot": "17692089841",
      "celular_snapshot": "11971348858",
      "placa_snapshot": "EQG4A59",
      "tipo_veiculo_snapshot": "DOBLO",
      "empresa_snapshot": "AGREGADO 87",
      "prestador": null,
      "agregado": null,
      "usuario_entrada_login": "PORTARIA1",
      "usuario_saida_login": null,
      "origem": "WEB",
      "acompanhantes": [
        { "nome_snapshot": "JOAO DA SILVA", "documento_snapshot": "12345678909", "ordem": 1 }
      ]
    }
  ]
}
```

Sobre os campos:

- **`_snapshot`** é o dado **como foi registrado naquela entrada**, não o cadastro de hoje. Se a
  pessoa trocou de empresa, o acesso do ano passado continua mostrando a empresa antiga. É um
  registro histórico e não é reescrito.
- **`saida_em: null`** = ainda está na planta.
- **`origem`**: `WEB` (registrado no portal) ou `MIGRACAO_DESKTOP` (veio do sistema antigo).
- **`prestador` / `agregado`**: `true`, `false` ou `null`. `null` é "não informado", um estado real
  — não equivale a `false`.
- **Ordenação:** entrada mais recente primeiro.

Placa ou documento que não existem no cadastro devolvem **200 com `dados: []`**, não 404.

### 3.2 `GET /portaria/mercadorias`

Encomendas recebidas na portaria e sua baixa. Sem período, os últimos 7 dias pela data de chegada.

| Parâmetro   | Descrição                                     | Exemplo      |
| ----------- | --------------------------------------------- | ------------ |
| `de`        | Data inicial da chegada                       | `2026-09-01` |
| `ate`       | Data final da chegada                         | `2026-09-17` |
| `pendentes` | `true` = só o que ainda não foi retirado      | `true`       |
| `pagina`    | Página, a partir de 1                         | `1`          |
| `limite`    | Linhas por página: padrão `100`, máximo `500` | `100`        |

```json
{
  "modulo": "portaria",
  "recurso": "mercadorias",
  "periodo": { "de": "2026-09-11", "ate": "2026-09-17", "fuso": "America/Sao_Paulo" },
  "pagina": 1,
  "porPagina": 100,
  "total": 1,
  "dados": [
    {
      "id": 812,
      "chegada_em": "2026-09-17T11:40:03+00:00",
      "destinatario": "MARCOS — TI",
      "empresa_snapshot": "CORREIOS",
      "entregador": "SEDEX",
      "recebedor": "ANA PAULA",
      "entregue_em": null,
      "retirado_por": null,
      "usuario_registro_login": "PORTARIA1",
      "usuario_entrega_login": null
    }
  ]
}
```

- **`recebedor`**: quem recebeu o pacote na portaria, digitado por essa pessoa.
- **`usuario_registro_login`**: o usuário logado que registrou. Os dois podem ser diferentes.
- **`entregue_em: null`** = ainda está na portaria.

### 3.3 `GET /portaria/resumo`

Contadores do dia, para painel. Não aceita parâmetros.

| Campo                   | Significado                                          |
| ----------------------- | ---------------------------------------------------- |
| `entradas_hoje`         | Entradas registradas hoje                            |
| `dentro_agora`          | Entrou hoje e ainda não registrou saída              |
| `mercadorias_pendentes` | Encomendas ainda não retiradas, de qualquer data     |

`dentro_agora` conta **só quem entrou hoje**. Registros antigos sem saída não entram na conta: eles
continuam no sistema, como pendência, mas não dizem quem está na planta agora.

---

## 4. Limites e erros

**120 requisições por minuto por chave.** Toda resposta traz quantas restam:

```
X-RateLimit-Remaining: 117
```

| Status | Quando acontece                          | O que fazer                                                 |
| ------ | ---------------------------------------- | ----------------------------------------------------------- |
| `401`  | Sem chave, inválida, revogada ou expirada | Confira o cabeçalho e se a chave continua ativa no portal    |
| `403`  | A chave é de outro módulo                 | Use a chave do módulo que você está consultando              |
| `404`  | Recurso inexistente                       | A resposta traz `disponiveis` com os recursos válidos        |
| `405`  | `POST`, `PUT`, `DELETE`                   | A API é só de leitura                                        |
| `429`  | Passou de 120 por minuto                  | Espere o `Retry-After` (60 s) e reduza a frequência          |
| `500`  | Falha ao consultar                        | Tente de novo; se insistir, avise quem mantém o portal       |

O corpo do erro sempre traz `erro` em texto e, no 401, um `motivo` (`ausente`, `chave_invalida`,
`chave_expirada`, `limite_excedido`).

```json
{ "erro": "Chave invalida ou revogada.", "motivo": "chave_invalida" }
```

---

## 5. Boas práticas

- **Guarde o token fora do código** (variável de ambiente, cofre de segredos). Ele nunca deve ir
  para o repositório nem para o navegador do usuário final: consulte pelo seu servidor.
- **Peça períodos curtos e pagine.** Puxar meses inteiros de uma vez é lento e desnecessário; use
  `de`/`ate` e siga as páginas até somar o `total`.
- **Não faça polling agressivo.** Para um painel, 1 chamada por minuto ao `resumo` é suficiente e
  cabe folgado no limite.
- **Uma chave por sistema.** Assim dá para revogar uma integração sem derrubar as outras. Revogar é
  imediato, no mesmo botão **API REST**.
- **Dado pessoal.** `acessos` devolve nome, CPF e celular. Guarde só o necessário e pelo tempo
  necessário (LGPD).

---

## 6. Ambiente local

Com o portal rodando em desenvolvimento (`npm run dev`), a base é `http://localhost:3000/api/v1`. A
chave é a mesma, porque o banco é o mesmo.

```bash
curl -H "x-api-key: $TOKEN" http://localhost:3000/api/v1/portaria/resumo
```
