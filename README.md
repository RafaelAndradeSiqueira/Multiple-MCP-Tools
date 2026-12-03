<div align="center">

<img src="docs/banner.svg" width="820" alt="Multiple MCP Tools: CSV e pergunta passam pelo intentParser e pelo agent, que usa MongoDB MCP, filesystem MCP e csv_to_json para gerar um relatório">

# Multiple MCP Tools

**Mande um CSV e uma pergunta. O agente importa no MongoDB, consulta e escreve o relatório — com números que vêm do banco, não da imaginação do modelo.**

![Node](https://img.shields.io/badge/Node-24.10+-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-native-3178C6?logo=typescript&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-1.x-1C3C3C?logo=langchain&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-8-47A248?logo=mongodb&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-MongoDB_+_filesystem-6E56CF)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[Como funciona](#como-funciona) · [Uma execução por dentro](#uma-execução-por-dentro) · [Armadilhas resolvidas](#armadilhas-resolvidas) · [Problemas comuns](#problemas-comuns)

</div>

---

Pedir para uma LLM "ranquear os 5 produtos mais vendidos" colando 100 linhas de CSV no prompt
costuma dar errado do jeito mais perigoso: a resposta vem bem escrita, confiante e com a soma errada.
Modelo de linguagem não é calculadora.

Aqui a LLM não faz a conta — ela **orquestra ferramentas reais**. Converte o CSV em JSON, insere os
registros no MongoDB em lotes, escreve o pipeline de agregação, lê o resultado e salva um relatório
em disco. Tudo via [Model Context Protocol](https://modelcontextprotocol.io), com dois servidores MCP
e uma tool local trabalhando no mesmo agente.

## O resultado

Entrada: [`data/sales-complete.csv`](data/sales-complete.csv) (100 vendas) + _"Rank the top 5 most
sold products"_. Trecho da saída real, gravada pelo agente em `reports/`:

```text
TOP 5 MOST SOLD PRODUCTS
========================
Source file: products.csv (100 sales rows, 2024-01-01 to 2024-01-20)
Database/Collection: shop.products (100 documents)
Ranking basis: number of sales transactions per product (each row = 1 unit sold;
the source data has no quantity column, so units sold = row count).
Ties broken by total revenue (descending).

Rank | Product | Units Sold | Unit Price | Total Revenue
-----+---------+------------+------------+--------------
1    | milk    | 7          | $6.99      | $48.93
2    | soap    | 6          | $5.49      | $32.94
3    | bread   | 5          | $7.49      | $37.45
4    | rice    | 4          | $22.90     | $91.60
5    | eggs    | 4          | $14.99     | $59.96

- Rice is the top revenue product in the entire dataset at $91.60 despite
  ranking only 4th by volume.
- Note on the #4/#5 boundary: THREE products sold exactly 4 units - rice,
  eggs and shampoo. Rice and eggs take ranks 4 and 5 on the revenue tiebreak.
```

Repare que o agente explicita o critério (não há coluna de quantidade, então 1 linha = 1 unidade),
o desempate e o empate triplo na 4ª posição. É o tipo de ressalva que some quando o modelo "chuta".

E o mais importante: **duas execuções independentes, com nomes de coleção e caminhos diferentes,
chegaram exatamente ao mesmo top 5 e aos mesmos totais.** O texto varia; os números, não — porque
quem calcula é o `$group` do MongoDB.

## O que ele faz

- **Números vêm de agregação no banco** — o agente escreve um `$group`/`$sort` e o MongoDB calcula.
  A LLM só interpreta o resultado, então a soma é a soma.
- **Separa pergunta e dados antes de agir** — um nó de intenção com _structured output_ (Zod) extrai
  `intent`, `fileContent` e `fileType` da mensagem crua. Se não entender, para ali com uma mensagem
  clara em vez de sair chamando ferramentas.
- **Três fontes de ferramentas, um agente** — servidor MCP do MongoDB, servidor MCP de filesystem e a
  tool local `csv_to_json`, todas carregadas via `@langchain/mcp-adapters` e expostas juntas ao
  modelo.
- **Inserção em lotes verificados** — 25 documentos por `insert-many`, com a contagem conferida antes
  do próximo lote. Um único insert com 100 registros truncava o JSON da chamada.
- **Modelo trocável em uma linha** — usa OpenRouter com lista de fallback em
  [`src/config.ts`](src/config.ts). Hoje roda no DeepSeek V4.1 Flash, a menos de um centavo de dólar
  por execução.
- **Rastreável no LangSmith** — com `LANGCHAIN_TRACING_V2=true`, cada nó, chamada de modelo e de tool
  aparece no trace.

## Rodando local

Requer **Node 24.10+** (roda TypeScript nativo, sem build) e **Docker**.

```bash
npm install
cp .env.example .env          # preencha OPENROUTER_API_KEY
npm run docker:infra:up       # MongoDB + mongo-express
npm start
```

O `npm start` sobe o servidor, envia a pergunta de exemplo com `data/sales-complete.csv` para o
endpoint `/chat`, registra a resposta no log e encerra. O relatório fica em `reports/`.

Para inspecionar os dados que o agente inseriu, abra o mongo-express em <http://localhost:8081>
(usuário `rafael`, senha `abc123` — credenciais apenas de desenvolvimento, definidas no
[`docker-compose.yaml`](docker-compose.yaml)).

<details>
<summary>Outros scripts</summary>

| Script                         | O que faz                                                              |
| ------------------------------ | ---------------------------------------------------------------------- |
| `npm run dev`                  | Igual ao `start`, com `--watch` e inspector na porta 9229              |
| `npm run langgraph:serve`      | Abre o grafo no LangGraph Studio para testar perguntas interativamente |
| `npm run docker:infra:down`    | Para os containers                                                     |
| `npm run docker:infra:cleanup` | Para os containers e apaga volumes                                     |
| `npm run docker:infra:logs`    | Segue os logs do MongoDB e do mongo-express                            |
| `npm run format`               | Formata o projeto com Prettier                                         |

> O `npm run dev` reexecuta o fluxo inteiro a cada arquivo salvo — e cada execução consome
> chamadas pagas ao modelo. Para iterar em prompts, prefira o LangGraph Studio.

A configuração de debug do VS Code em [`.vscode/launch.json`](.vscode/launch.json) inclui um
_attach_ para o `npm run dev`.

</details>

## Usando com seus dados

Troque o arquivo e a pergunta em [`src/index.ts`](src/index.ts):

```ts
const salesData = readFileSync('./data/sales-complete.csv', 'utf-8');

const question = `
Rank the top 5 most sold products:

${salesData}
`;
```

A pergunta é livre — _"What's the total revenue?"_, _"Which day sold the most?"_,
_"Export the data as JSON to reports/sales.json and tell me the average ticket"_. O nó de intenção
separa o texto dos dados, e o agente decide quais passos aplicar.

## Como funciona

```mermaid
flowchart LR
    Q[Pergunta + CSV] --> I[intentParser<br/>structured output]
    I -->|não entendeu| X[Fim com erro amigável]
    I --> A[agent<br/>loop de tool calling]
    A <--> C[csv_to_json<br/>tool local]
    A <--> M[(MongoDB<br/>servidor MCP)]
    A <--> F[filesystem<br/>servidor MCP]
    F --> R[reports/*.txt]
```

O grafo tem dois nós ([`src/graph/graph.ts`](src/graph/graph.ts)):

1. **`intentParser`** — chama o modelo com um schema Zod e recebe um objeto tipado com a intenção, o
   conteúdo do arquivo e o tipo (`csv`, `json` ou `unknown`). Nenhuma ferramenta é exposta aqui.
2. **`agent`** — um agente ReAct do LangChain com todas as ferramentas. O system prompt
   ([`src/prompts/v1/agentNode.ts`](src/prompts/v1/agentNode.ts)) impõe uma sequência fixa: limpar
   as coleções → converter o CSV → (opcional) exportar o JSON → inserir em lotes → consultar →
   salvar o relatório.

Os servidores MCP rodam como subprocessos `stdio`, iniciados sob demanda na primeira chamada do
agente, e juntos expõem **47 ferramentas** ao modelo — de `find` e `aggregate` a `write_file` e
`directory_tree`.

> **Sobre o filesystem:** o diretório permitido é a raiz do projeto
> ([`src/tools/fsTool.ts`](src/tools/fsTool.ts)), então o agente consegue ler e escrever em qualquer
> arquivo dali — inclusive o `.env`. Ótimo para desenvolvimento; fora dele, aponte para uma pasta
> dedicada.

<details>
<summary>Estrutura do projeto</summary>

```text
src/
├── index.ts                  # sobe o servidor e dispara a pergunta de exemplo
├── server.ts                 # Fastify com POST /chat
├── config.ts                 # modelo, temperatura, max tokens, roteamento OpenRouter
├── graph/
│   ├── graph.ts              # StateGraph: intentParser → agent
│   ├── state.ts              # estado do grafo (Zod)
│   └── nodes/                # intentNode e agentNode
├── prompts/v1/               # prompts versionados de cada nó
├── services/
│   ├── openRouterService.ts  # ChatOpenAI apontado para o OpenRouter + createAgent
│   └── mcpService.ts         # MultiServerMCPClient com MongoDB + filesystem
└── tools/                    # definição dos servidores MCP e da tool csv_to_json
```

</details>

## Uma execução por dentro

Medido numa execução real do fluxo completo, com os callbacks do LangChain:

| Métrica                  | Valor                                      |
| ------------------------ | ------------------------------------------ |
| Tempo total              | **41,7 s**                                 |
| Chamadas ao modelo       | **15**                                     |
| Chamadas de ferramenta   | **16**                                     |
| Tokens (entrada / saída) | 331.679 / 9.901                            |
| Custo                    | **US$ 0,0086** (preço de tabela do modelo) |

E a sequência de ferramentas que o agente escolheu, sem nenhum roteiro além do system prompt:

| Tempo       | Ferramenta                                                                      | O que o agente estava fazendo                                     |
| ----------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 9,2 s       | `list-databases` `list_allowed_directories` `list-collections` `list_directory` | Se orientando: quais bancos existem e onde ele pode escrever      |
| 11,4 s      | `drop-collection`                                                               | Passo 0 — limpa a coleção da execução anterior                    |
| 16,6 s      | `csv_to_json`                                                                   | Passo 1 — 100 linhas de CSV viram JSON                            |
| 19,5–25,6 s | `insert-many` ×4                                                                | Passo 3 — quatro lotes de 25, cada um confirmado antes do próximo |
| 29,4 s      | `count`                                                                         | Confere se os 100 documentos estão lá                             |
| 29,4–32,6 s | `aggregate` ×3                                                                  | Passo 4 — `$group` por produto, `$sort`, totais do dataset        |
| 40,4 s      | `write_file`                                                                    | Passo 5 — salva o relatório em `reports/`                         |

Duas leituras que valem para qualquer agente com MCP:

- **O gargalo é o modelo, não as ferramentas.** Nenhuma ferramenta levou mais de 24 ms. Os 41 s são
  o modelo decidindo o próximo passo, 15 vezes.
- **Ferramenta tem custo mesmo sem ser chamada.** São ~22 mil tokens de entrada por chamada ao
  modelo, porque cada uma reenvia o histórico e os schemas das 47 ferramentas expostas. Cortar as
  ferramentas que o fluxo não usa é a otimização mais barata disponível.

## Armadilhas resolvidas

Problemas reais que apareceram no desenvolvimento — e que você provavelmente vai encontrar ao montar
um agente parecido.

**1. O `aggregate` do MongoDB MCP só aceitava busca vetorial.**
O `mongodb-mcp-server` declara cada estágio do pipeline com `required: ["$vectorSearch"]`. Para o
modelo, isso significa que todo estágio precisa ser uma busca vetorial — e um `$group` vira chamada
inválida. O [`fixMongoAggregateSchema`](src/services/mcpService.ts) reescreve o schema dos estágios
para um objeto livre, com exemplos de `$match`, `$group` e `$sort` na descrição.

**2. JSON truncado no meio do `insert-many`.**
Com 100 registros num único argumento de ferramenta, a resposta do modelo passava do limite de
tokens de saída e o JSON chegava cortado: `Unterminated string in JSON at position 3945`. A solução
foi dupla: o [prompt do agente](src/prompts/v1/agentNode.ts) exige lotes de no máximo 25 documentos
com verificação entre eles, e o `maxTokens` subiu para 8192 — limite não é custo, só se paga o que é
gerado.

**3. `Recursion limit of 25 reached`.**
O `createAgent` do LangChain para em 25 passos por padrão, e cada chamada ao modelo ou a uma
ferramenta conta como passo. Os lotes somados às chamadas de descoberta passaram desse teto. O limite
agora é 60, em [`openRouterService.ts`](src/services/openRouterService.ts).

**4. Cota grátis esgotada parece lentidão do modelo.**
Modelos `:free` do OpenRouter têm limite diário (50 requisições em contas sem créditos). Quando
estoura, a API responde 429 e o cliente tenta de novo 6 vezes com backoff exponencial: foram
**279 segundos** "pensando" antes do erro aparecer. Se uma execução trava por minutos, desconfie
disso antes de culpar o modelo.

## Plugando outro servidor MCP

Qualquer servidor MCP `stdio` entra no agente em dois passos. Crie a definição em `src/tools/`,
seguindo o formato de [`fsTool.ts`](src/tools/fsTool.ts):

```ts
export const getMyTool = () => {
  return {
    myServer: {
      transport: 'stdio' as const,
      command: 'npx',
      args: ['-y', '<pacote-do-servidor-mcp>'],
    },
  };
};
```

E registre em [`src/services/mcpService.ts`](src/services/mcpService.ts):

```ts
const client = new MultiServerMCPClient({
  mcpServers: {
    ...getMongoDBTool(),
    ...getFSTool(),
    ...getMyTool(),
  },
});
```

As novas ferramentas chegam ao modelo automaticamente. Depois, diga no
[prompt do agente](src/prompts/v1/agentNode.ts) quando usá-las — e lembre que cada schema a mais
entra em todas as chamadas.

## Problemas comuns

| Sintoma                                                  | Causa provável                                      | O que fazer                                                     |
| -------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------- |
| Execução parada por minutos                              | Cota de modelo `:free` esgotada (429 + retries)     | Use um modelo pago em `src/config.ts` ou adicione créditos      |
| `429 Rate limit exceeded: free-models-per-day`           | Mesma causa, depois das tentativas                  | Idem                                                            |
| `OPENROUTER_API_KEY is not set in environment variables` | `.env` ausente ou vazio                             | `cp .env.example .env` e preencha a chave                       |
| `listen EADDRINUSE: address already in use 0.0.0.0:3000` | Outro `npm run dev`/`npm start` rodando             | Encerre o processo anterior                                     |
| Erro de conexão em `localhost:27017`                     | MongoDB não está de pé                              | `npm run docker:infra:up`                                       |
| `Recursion limit of N reached`                           | O agente precisou de mais passos que o limite       | Aumente `recursionLimit` em `src/services/openRouterService.ts` |
| `Unterminated string in JSON`                            | Resposta do modelo cortada no meio de uma tool call | Aumente `maxTokens` ou reduza o tamanho dos lotes no prompt     |

## Stack

- **Agente:** LangGraph · LangChain · `@langchain/mcp-adapters` · Zod
- **Modelo:** OpenRouter → DeepSeek V4.1 Flash
- **MCP:** `mongodb-mcp-server` · `@modelcontextprotocol/server-filesystem`
- **Servidor:** Node 24 (TypeScript nativo) · Fastify 5 com logger pino
- **Dados:** MongoDB 8 · mongo-express · Docker Compose

## Roadmap

- [x] Nó de intenção com structured output
- [x] Agente com múltiplos servidores MCP e tool local
- [x] Inserção em lotes verificados para evitar truncamento de tool calls
- [x] Correção do schema do `aggregate` e do limite de recursão
- [ ] Expor ao modelo só as ferramentas que o fluxo usa (hoje são 47 schemas por chamada)
- [ ] Tool determinística de ingestão (CSV → MongoDB sem o modelo reescrever os registros)
- [ ] Servidor HTTP persistente, com a pergunta de exemplo movida para um script separado
- [ ] Testes do grafo com modelo mockado

## Contribuindo

Abra uma issue antes de PRs grandes. Rode `npm run format:check` antes de enviar.

## Licença

MIT — veja [LICENSE](LICENSE).

## Autor

**Rafael de Andrade**
