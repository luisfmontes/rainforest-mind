# Plano: o orquestrador despacha por número de chamadas

Design: `docs/rainforest/design/2026-12-21-orquestrador-despacha.md`

## O que não pode quebrar

- O núcleo injetado fica em 5918 B (`node scripts/medir-skill.cjs` imprime `nucleo=5918`), abaixo de `NUCLEOS_MAX_BYTES` (6000), e a sobra da combinação 22.1 de `hooks/testa-contexto-sessao.sh` fica em 700 B ou mais. A folga era 1 B: crescer o núcleo, mesmo 2 B, quebra a 22.1.
- `skills/rainforest-mind/SKILL.md` segue abaixo de 11000 B (`SKILL_MAX_BYTES`) e de 16384 B / 500 linhas (`scripts/testa-teto-skills.sh`); `regra-10.md` e `regra-10-portaria.md` seguem abaixo de `REFERENCE_MAX_BYTES` (11500 B; a portaria está em 11331 B, então cabem só +169 B).
- A frase `3.000+ tokens` continua uma vez no núcleo da regra 10 (`skills/rainforest-mind/invariantes.json`).
- O bloco `PostToolUse` de `hooks/hooks.json` não muda: continua com as duas exceções que `hooks/testa-config.sh:272` e `hooks/testa-memoria-marca.sh:63` fixam. O hook novo mora num evento novo.
- O hook novo nunca imprime `decision`, nunca sai com exit diferente de 0, e fica calado em qualquer erro (payload, transcript, config, subagente).
- `node scripts/conferir-caixas.cjs --base origin/main` sai 0 (o hook novo exige `scripts/lib/uso-contexto.cjs` e `hooks/lib/config.cjs`), e `node scripts/conferir-categoria.cjs` sai 0 com a peça nova marcada.
- Nada de cliente, projeto privado ou caminho de máquina nos arquivos novos (o repositório é público).

## Tarefas

### 1. Regra 10 conta chamadas: núcleo pago por subtração, elaboração, repetições do limiar e contratos de bytes [tipo: implementar]
atende: D1, D11, D12
arquivos: `skills/rainforest-mind/SKILL.md`, `skills/rainforest-mind/references/regra-10.md`, `skills/rainforest-mind/references/regra-10-portaria.md`, `skills/modo-dev/references/despacho.md`, `hooks/testa-contexto-sessao.sh`, `hooks/testa-abertura-mod-config.sh`, `hooks/testa-abertura-fora-git.cjs`
depende de: nenhuma
desfecho: estender
mutacao:
  arquivo: `skills/rainforest-mind/SKILL.md`
  de: `**8+ chamadas**`
  para: `**9+ chamadas**`
  bateria: `node hooks/testa-abertura-fora-git.cjs`
  fixture: `testa-abertura-fora-git.cjs, caso "hook traz as 8+ chamadas no núcleo da regra 10"`
prova: `grep -c "8+ chamadas" skills/rainforest-mind/SKILL.md`
pronto quando: com o hook real `hooks/foco-session-start.cjs` rodado no worktree (a função `abertura(RAIZ)` de `hooks/testa-abertura-fora-git.cjs`), o `additionalContext` traz `**8+ chamadas**` entre `**10. Agentes baratos` e `**11.`, e `node scripts/medir-skill.cjs` imprime `nucleo=5918 regras=17` — provado por `node hooks/testa-abertura-fora-git.cjs` imprimindo a linha `ok   hook traz as 8+ chamadas no núcleo da regra 10` e `0 falha(s)`, e por `bash hooks/testa-contexto-sessao.sh` imprimindo `ok    D7: nucleo emitido mede exatamente 5918 B (contrato: 5918 B)` e `ok    22.1 sobra calculada para o foco: 704 B (>= piso FOCO_MIN_BYTES de 700 B)` (a sobra de 704 B é INFERIDA da conta do design D11; se vier outro número, o que vale é ele estar em 700 ou mais, e o número impresso entra na linha datada abaixo). Na base, a frase não existe: o `grep -c` da prova imprime `0` (exit code 1); depois da mudança imprime `1` (exit code 0).

Forma, para quem executa sem a conversa:

- **Núcleo da regra 10 em `skills/rainforest-mind/SKILL.md`.** Troque exatamente o parágrafo que começa em `**10. Agentes baratos, e a portaria REGISTRA.**` (6 linhas, até a linha em branco que precede `<!-- detalhe -->`) por este, com estas 6 quebras de linha e o fim em `\n` (fim de linha do arquivo é LF):

```
**10. Agentes baratos, e a portaria REGISTRA.** Task de **3.000+ tokens** ou **8+ chamadas**
(ler e buscar contam) vai para o agente da **função**; abaixo, fazer é mais barato. Barram a 11
(`isolation: "worktree"`, nunca nomeado) e a folha. Agente declarado que escreve,
fora do estágio e sem `leve`, é barrado.
Fora isso, manifesto e estágio são **declaração**. `ListAgents`
fecha rodada parando a sobra.
```

  O que mudou em relação ao texto atual: entrou ` ou **8+ chamadas**` e `(ler e buscar contam)`; `abaixo disso` virou `abaixo`; saiu ` (com trilho de fluxo e \`aviso-fluxo\`)`. Confira com `node scripts/medir-skill.cjs`: `nucleo=5918`. Não mexa em outra regra.
- **Contratos de bytes.** Em `hooks/testa-contexto-sessao.sh`: troque `NUCLEO_ESPERADO=5921` (linha 743) por `NUCLEO_ESPERADO=5918` e acrescente, logo depois da linha datada de 2026-12-18 (linha 742), a linha `# 2026-12-21: 5921 -> 5918 — a regra 10 passou a contar chamadas ("ou **8+ chamadas** (ler e buscar contam)", +42 B) pagando por SUBTRACAO no proprio texto: "abaixo disso" virou "abaixo" e "(com trilho de fluxo e \`aviso-fluxo\`)" saiu (ja esta em references/regra-10-portaria.md). Folga sobre NUCLEOS_MAX_BYTES: 82 B; a da 22.1 sobe para 4 B (sobra 704 B, piso 700 B).` (se a sobra medida for outra, escreva a medida). Em `hooks/testa-abertura-mod-config.sh`: na linha 59 troque `nucleoBytes:5921` por `nucleoBytes:5918` (`elaboracoesBytes:34242` não muda), e na linha 63 troque os três `40163` (o valor, o texto `nucleo + elaboracoes = 40163 B` e a mensagem `regrasBytes diferente de 40163`) por `40160`.
- **Caso novo em `hooks/testa-abertura-fora-git.cjs`**, logo depois do caso `hook traz a precedência do CLAUDE.md no núcleo da regra 1` (dentro do `try`, sobre a variável `dentro`): `const regra10 = (dentro.split('**10. Agentes baratos')[1] || '').split('**11.')[0];` e `checa('hook traz as 8+ chamadas no núcleo da regra 10', regra10.includes('**8+ chamadas**') && regra10.includes('**3.000+ tokens**'), regra10.slice(0, 300) || '(regra 10 ausente)');`. Acrescente ao comentário do topo uma linha citando este fluxo (`2026-12-21-orquestrador-despacha`: o núcleo da regra 10 conta chamadas). O caso afirma sobre o núcleo emitido pelo hook real, não sobre o texto do arquivo.
- **`skills/rainforest-mind/references/regra-10.md`.** (a) Logo depois do parágrafo que começa em `**Quando despachar — 3.000 tokens.**` (termina em `decide. A forma do briefing e o encadeamento de vários despachos moram na skill` / `` `modo-dev`. ``), insira em linha em branco própria este parágrafo novo, exatamente este texto:

  `**Quando despachar — 8 chamadas.** O limiar de tokens não vê a tarefa que se faz em muitas chamadas pequenas: cada leitura ou busca devolve pouco, e o custo está em reler o contexto inteiro a cada chamada (com 250 mil de contexto, cerca de 25 mil tokens novos por chamada, seja qual for o tamanho do resultado). Por isso a conta de chamadas vale ao lado da de tokens, e se faz sobre a tarefa inteira, antes do primeiro comando: a que vai pedir umas 8 chamadas ou mais, **inclusive de leitura e busca**, vai para agente — leitura e busca para o agente nativo \`Explore\`, execução mecânica para \`rainforest-mind:executor\`. Perto do fim, terminar uma ou duas chamadas que faltam é aceitável: despachar sai mais caro que fazer, como no limiar de tokens. O hook \`hooks/aviso-orquestrador.cjs\` (\`PostToolBatch\`) conta as mensagens distintas à API, e não as ferramentas, e avisa, sem barrar, quando a janela principal passa de 10 chamadas seguidas sem despachar com 120 mil tokens de contexto ou mais; despacho de \`Agent\` e pedido novo do usuário zeram a conta, notificação de tarefa e lembrete do sistema não; repete a cada 10 chamadas. As chaves \`orquestrador-chamadas\` e \`orquestrador-contexto-tokens\` ajustam os dois números, e \`0\` desliga. Medição de origem: \`docs/rainforest/relatorios/2026-12-21-orquestrador-vs-agentes.md\`.` (escreva as crases como crases simples, sem a contrabarra; a contrabarra aqui só protege o texto do plano).

  (b) No bloco `<!-- indice -->` do topo, acrescente o item `- Quando despachar — 8 chamadas.` logo depois de `- Quando despachar — 3.000 tokens.` e antes de `- A portaria — admissão por manifesto (fluxo 9)` (o `scripts/conferir-indice-referencias.cjs` exige a ordem do corpo). Os dois arquivos que o parágrafo cita (`hooks/aviso-orquestrador.cjs` e o relatório) nascem nas tarefas 3 e 4: a ausência deles durante esta tarefa é esperada.
- **`skills/modo-dev/references/despacho.md`, linha 11:** troque `é a regra 10 (~3.000 tokens). Aqui está o` por `é a regra 10 (~3.000 tokens, ou umas 8 chamadas). Aqui está o` (se a linha quebrar diferente, troque só a expressão `(~3.000 tokens)` por `(~3.000 tokens, ou umas 8 chamadas)`).
- **`skills/rainforest-mind/references/regra-10-portaria.md`, linha 19:** troque `limiar de 3.000 tokens, agente que edita` por `limiar de 3.000 tokens ou 8 chamadas, agente que edita` (o arquivo tem de continuar abaixo de 11500 B).
- Antes do `ok`, rode `bash scripts/testa-teto-skills.sh`, `node scripts/conferir-indice-referencias.cjs` e `bash scripts/testa-conferir-invariantes.sh`, e cole as três saídas.

### 2. Duas chaves de config: `orquestrador-chamadas` e `orquestrador-contexto-tokens` [tipo: implementar]
atende: D8
arquivos: `hooks/lib/config.cjs`, `hooks/testa-config.sh`, `skills/setup/SKILL.md`
depende de: nenhuma
busca:
- catalogo | pulado: só acrescenta duas entradas ao objeto CHAVES, sem criar função
desfecho: estender
mutacao:
  arquivo: `hooks/lib/config.cjs`
  de: `padrao: 120000,`
  para: `padrao: 250000,`
  bateria: `bash hooks/testa-config.sh`
  fixture: `testa-config.sh, caso "(e) orquestrador-contexto-tokens padrao 120 mil"`
prova: `node -e "const c=require('./hooks/lib/config.cjs').CHAVES;process.exit(c['orquestrador-chamadas']&&c['orquestrador-contexto-tokens']?0:1)"`
pronto quando: com a config do projeto que o usuário grava (`.rainforest/config.json` com `{"orquestrador-chamadas":5}`), `resolverConfig` devolve `5` com origem `projeto`, e sem o arquivo devolve `10` com origem `padrao` e `120000` para a outra chave — provado por `node -e "const c=require('./hooks/lib/config.cjs');const t=require('os').tmpdir();const r=c.resolverConfig({projeto:t,dados:t});console.log(r.valores['orquestrador-chamadas'],r.origem['orquestrador-chamadas'],r.valores['orquestrador-contexto-tokens'])"` imprimindo `10 padrao 120000`, e por `node scripts/conferir-setup.cjs` imprimindo `ok: 55 chaves conferidas (catalogo e SKILL.md)` (eram 53; a linha da tabela do setup é o que o conferidor exige). Na base, a prova sai 1 (chaves ausentes).

Forma:

- **`hooks/lib/config.cjs`**: logo depois da entrada `'contexto-alto-tokens': { ... },` (linha 353 em diante) e antes do comentário `// CODEX COMO RUNTIME`, acrescente as duas entradas, nesta forma exata (ambas `tipo: 'tokens'`, que é o inteiro maior ou igual a 0 de `validarTipo`; não crie tipo novo):

```
  'orquestrador-chamadas': {
    tipo: 'tokens',
    padrao: 10,
    descricao: 'chamadas seguidas ao modelo sem despachar agente, acima das quais a janela principal é avisada (é contagem de chamadas, não de tokens; o tipo só exige inteiro maior ou igual a 0); 0 desliga o aviso',
    entrevista: null,
  },
  'orquestrador-contexto-tokens': {
    tipo: 'tokens',
    padrao: 120000,
    descricao: 'tokens de contexto a partir dos quais o aviso de chamadas seguidas sem despachar vale; 0 desliga o aviso',
    entrevista: null,
  },
```

- **`skills/setup/SKILL.md`**: logo depois da linha da tabela que começa em `` | `contexto-alto-tokens` | — | ``, acrescente as duas linhas `` | `orquestrador-chamadas` | — | chamadas seguidas ao modelo sem despachar agente a partir das quais a janela principal é avisada; padrão 10, `0` desliga | `` e `` | `orquestrador-contexto-tokens` | — | tokens de contexto a partir dos quais esse aviso vale; padrão 120000, `0` desliga | ``.
- **`hooks/testa-config.sh`**: depois da linha `igual "(e) contexto-alto-tokens invalido cai no padrao" ...` (linha 383), acrescente exatamente estas oito linhas:

```
igual "(e) orquestrador-chamadas padrao 10" "10 padrao" "$(chave16 '{}' orquestrador-chamadas)"
igual "(e) orquestrador-chamadas do projeto vale" "5 projeto" "$(chave16 '{"orquestrador-chamadas":5}' orquestrador-chamadas)"
igual "(e) orquestrador-chamadas zero vale" "0 projeto" "$(chave16 '{"orquestrador-chamadas":0}' orquestrador-chamadas)"
igual "(e) orquestrador-chamadas texto cai no padrao" "10 padrao" "$(chave16 '{"orquestrador-chamadas":"muitas"}' orquestrador-chamadas)"
igual "(e) orquestrador-chamadas negativo cai no padrao" "10 padrao" "$(chave16 '{"orquestrador-chamadas":-1}' orquestrador-chamadas)"
igual "(e) orquestrador-contexto-tokens padrao 120 mil" "120000 padrao" "$(chave16 '{}' orquestrador-contexto-tokens)"
igual "(e) orquestrador-contexto-tokens do projeto vale" "150000 projeto" "$(chave16 '{"orquestrador-contexto-tokens":150000}' orquestrador-contexto-tokens)"
igual "(e) orquestrador-contexto-tokens zero vale" "0 projeto" "$(chave16 '{"orquestrador-contexto-tokens":0}' orquestrador-contexto-tokens)"
```

### 3. Hook `aviso-orquestrador.cjs` em `PostToolBatch`, com bateria, registro e contagem de peças [tipo: implementar]
atende: D2, D3, D4, D5, D6, D7, D9, D10
arquivos: `hooks/aviso-orquestrador.cjs`, `hooks/testa-aviso-orquestrador.cjs`, `hooks/hooks.json`, `scripts/lib/uso-contexto.cjs`, `scripts/testa-conferir-categoria.sh`
depende de: 2
busca:
- repo | rg "transcript_path|isSidechain" hooks | aviso-termo-recusado.cjs e gate-pergunta-memoria.cjs leem o transcript inteiro de uma vez para achar o turno; nenhum lê de trás para frente por blocos nem conta mensagens distintas
- catalogo | listar --raiz scripts/lib | reaproveito promptDoUso de scripts/lib/uso-contexto.cjs:44; a lerCauda de scripts/lib/uso-contexto.cjs:29 lê só 1 MiB do fim e não serve para varrer até o ponto de zerar
- doc | https://code.claude.com/docs/en/hooks | PostToolBatch dispara uma vez por lote antes da próxima chamada ao modelo, sem matcher, e aceita hookSpecificOutput.additionalContext; não verificado: os campos de cada item de tool_calls além de tool_name e tool_use_id
desfecho: compor
mutacao:
  arquivo: `hooks/aviso-orquestrador.cjs`
  de: `vistas.add(id);`
  para: `vistas.add(reg.uuid);`
  bateria: `node hooks/testa-aviso-orquestrador.cjs`
  fixture: `testa-aviso-orquestrador.cjs, caso "chamadas paralelas na mesma mensagem contam uma"`
prova: `node hooks/testa-aviso-orquestrador.cjs`
pronto quando: com o payload de `PostToolBatch` (`hook_event_name`, `session_id`, `transcript_path`, `cwd`, `tool_calls`) e um transcrito no formato que o Claude Code grava (uma linha por bloco de conteúdo, `message.id` repetido por mensagem, `origin.kind` nos pedidos, `isMeta` nos lembretes, `usage` em toda linha de assistente), o hook real imprime uma única linha JSON `{"hookSpecificOutput":{"hookEventName":"PostToolBatch","additionalContext":"aviso: 11 chamadas seguidas ao modelo sem despachar agente, com 250 mil tokens de contexto. ..."}}` na 11ª mensagem com `tool_use` depois do último pedido, com 250 mil tokens de contexto, e imprime nada, com exit 0 e stderr vazio, na 10ª, com 119999 tokens, depois de despacho de `Agent`, depois de pedido novo, em subagente e com a chave em `0` — provado por `node hooks/testa-aviso-orquestrador.cjs` imprimindo `0 falha(s)` e a linha `real: <n> transcritos`, com n de 1 a 3 (a seção `real` roda o hook contra os 3 transcritos mais recentes de `~/.claude/projects` e exige exit 0 com stdout vazio ou JSON válido; sem transcritos ela imprime `real: pulada, 0 transcritos` e não conta como ok), por `node scripts/conferir-categoria.cjs` imprimindo `Total de peças varridas: 72`, e por `node scripts/conferir-caixas.cjs --base origin/main` saindo 0. Na base, a prova sai 1 (a bateria não existe).

Forma, para quem executa sem a conversa. Nenhuma linha de teste pode afirmar sobre o texto do fonte do hook: todos os casos rodam o hook real em processo filho (`spawnSync(process.execPath, [hook], { input: JSON.stringify(payload), encoding: 'utf8', windowsHide: true, timeout: 30000 })`).

**Emenda da revisão (21/12/2026).** Pedido digitado no meio do turno também zera a conta: linha `attachment` com `attachment.type` `queued_command`, sem `isMeta` e com `attachment.origin.kind` `human` (D5). A bateria ganha os casos: fila com pedido humano zera; fila de notificação, de outra sessão ou meta não zera; registro meta sem prefixo de lembrete não zera; 5 chamadas mais 6 de sidechain ficam caladas; pedido de sidechain não zera; com limite 5, 7 chamadas ficam caladas e 11 avisam.

**`scripts/lib/uso-contexto.cjs`**: a última linha passa de `module.exports = { usoDoTranscrito, avisoDeContexto };` para `module.exports = { usoDoTranscrito, avisoDeContexto, promptDoUso };`. Nada mais muda ali.

**`hooks/hooks.json`**: logo depois do `],` que fecha o `"PostToolUse"` e antes de `"UserPromptSubmit"`, insira este bloco (não mexa em `PostToolUse`):

```
    "PostToolBatch": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/aviso-orquestrador.cjs\"",
            "timeout": 5
          }
        ]
      }
    ],
```

**`hooks/aviso-orquestrador.cjs`** (arquivo novo; linha 1 `#!/usr/bin/env node`, linha 2 exatamente `// @categoria: sensor`, depois um comentário de cabeçalho no estilo de `hooks/aviso-duplicata.cjs` com o design, o modelo de ameaça da D10 em duas linhas "Protege contra / Não protege contra", e a frase "Nunca bloqueia: não imprime `decision` e sai sempre 0"). `require` apenas `node:fs`, `node:path`, `./lib/config.cjs` (`resolverConfig`) e `../scripts/lib/uso-contexto.cjs` (`promptDoUso`), este último por `require(path.join(__dirname, '..', 'scripts', 'lib', 'uso-contexto.cjs'))`. Constantes: `CHUNK = 256 * 1024`, `MAX_BYTES = 4 * 1024 * 1024`, `LIMITE_PADRAO = 10`, `CONTEXTO_PADRAO = 120000`, `PESO_CACHE_LIDO = 0.1`. Funções, nesta ordem e com estas assinaturas:

- `ehPedidoDoUsuario(reg)` → boolean. Verdadeiro quando `reg.type === 'user'`, `reg.isSidechain !== true`, `reg.isMeta !== true`, o conteúdo (`reg.message.content`) não é array com bloco `tool_result`, e, sendo `texto` o conteúdo se for string ou a junção dos blocos `text` se for array (um array só com `image` conta como pedido, com texto vazio), `texto.trim()` não começa com `<task-notification` nem com `<system-reminder`, e vale uma destas: `reg.origin` ausente (resumo de compactação e transcrito antigo), `reg.origin.kind === 'human'`, ou `texto.trim()` começa com `<command-name>` (comando de barra, que chega com `origin.kind` `plugin`). Qualquer outro `origin.kind` (`task-notification`, `plugin` sem `<command-name>`) é falso.
- `blocosDe(reg)` → array: `reg.message.content` se for array, senão `[]`.
- `despachaAgente(reg)` → boolean: `reg.type === 'assistant'`, `reg.isSidechain !== true` e algum bloco com `type === 'tool_use'` e `name` igual a `Agent` ou `Task`.
- `medirSequencia(caminho)` → `{ chamadas: number, uso: number | null }`. Copie este corpo:

```js
function medirSequencia(caminho) {
  const vistas = new Set();
  let uso = null;
  // true = ponto de zerar: para de ler.
  const trataLinha = (linha) => {
    if (!linha.includes('"type":"assistant"') && !linha.includes('"type":"user"')) return false;
    let reg;
    try { reg = JSON.parse(linha); } catch { return false; }
    if (!reg || typeof reg !== 'object') return false;
    if (ehPedidoDoUsuario(reg)) return true;
    if (reg.type !== 'assistant' || reg.isSidechain === true || !reg.message) return false;
    const id = reg.message.id || reg.uuid;
    if (uso === null && reg.message.usage) {
      const u = promptDoUso(reg.message.usage);
      if (u > 0) uso = u;
    }
    if (despachaAgente(reg)) { vistas.delete(id); return true; }
    if (blocosDe(reg).some((b) => b && b.type === 'tool_use')) {
      vistas.add(id);
    }
    return false;
  };
  const fd = fs.openSync(caminho, 'r');
  try {
    let pos = fs.fstatSync(fd).size;
    let lidos = 0;
    let resto = Buffer.alloc(0); // começo de linha cortado, à espera do bloco anterior
    while (pos > 0 && lidos < MAX_BYTES) {
      const n = Math.min(CHUNK, pos);
      const bloco = Buffer.alloc(n);
      fs.readSync(fd, bloco, 0, n, pos - n);
      pos -= n;
      lidos += n;
      const tudo = Buffer.concat([bloco, resto]);
      let inicio = 0; // no começo do arquivo a primeira linha já está inteira
      if (pos > 0) {
        const quebra = tudo.indexOf(0x0a);
        if (quebra === -1) { resto = tudo; continue; }
        resto = tudo.subarray(0, quebra);
        inicio = quebra + 1;
      }
      const linhas = tudo.subarray(inicio).toString('utf8').split('\n');
      for (let i = linhas.length - 1; i >= 0; i--) {
        if (trataLinha(linhas[i])) return { chamadas: vistas.size, uso };
      }
    }
  } finally {
    fs.closeSync(fd);
  }
  return { chamadas: vistas.size, uso };
}
```

  Mensagem sem `usage` conta em `vistas` do mesmo jeito. Quando os `MAX_BYTES` acabam sem ponto de zerar, o `resto` é descartado e a função devolve o que leu: a conta só erra para menos. `vistas.add(id);` é a única ocorrência de `vistas.add(` no arquivo.
- `montarAviso(chamadas, uso)` → string, com `mil = Math.round(uso / 1000)` e `novo = Math.round((uso * PESO_CACHE_LIDO) / 1000)`, exatamente (uma linha só, sem quebra):

  `aviso: ${chamadas} chamadas seguidas ao modelo sem despachar agente, com ${mil} mil tokens de contexto. Cada chamada relê esse contexto inteiro e custa cerca de ${novo} mil tokens novos, seja qual for o tamanho do resultado. A regra 10 manda para agente a tarefa que pede umas 8 chamadas ou mais, inclusive de leitura e busca: leitura e busca vão para um agente Explore, execução mecânica para o rainforest-mind:executor. Se faltam só uma ou duas chamadas para terminar, terminar aqui é aceitável.`

  O texto não contém `/compact`, `pare`, `compacte` nem o nome do arquivo do hook.
- `main()`: lê o stdin inteiro (`fs.readFileSync(0, 'utf8')`) e `JSON.parse` em `try` (falha → `process.exit(0)`). Nesta ordem, cada uma saindo com 0 calado: payload não é objeto; `Object.prototype.hasOwnProperty.call(payload, 'agent_id')` (subagente; vale a presença da chave); `Array.isArray(payload.tool_calls)` com algum item de `tool_name` `Agent` ou `Task`; `payload.transcript_path` não é string não vazia ou o arquivo não existe (`fs.existsSync`); `payload.cwd` não é string não vazia. Depois lê `resolverConfig({ projeto: payload.cwd }).valores`, com `limite = valores['orquestrador-chamadas']` e `limiar = valores['orquestrador-contexto-tokens']`, trocando `undefined` por `LIMITE_PADRAO` e `CONTEXTO_PADRAO`; `limite` ou `limiar` igual a `0` (ou não inteiro) → sai 0 (desligado). Depois `const { chamadas, uso } = medirSequencia(payload.transcript_path)`. Sai 0 calado quando `uso === null`, `uso < limiar`, `chamadas <= limite`, ou `(chamadas - limite - 1) % limite !== 0`. Senão `fs.writeSync(1, JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolBatch', additionalContext: montarAviso(chamadas, uso) } }) + '\n')` e `process.exit(0)`. O `main()` inteiro vai dentro de `try { main(); } catch { process.exit(0); }` seguido de `process.exit(0);`, e nada escreve em stderr.

**`hooks/testa-aviso-orquestrador.cjs`** (arquivo novo, no estilo de `hooks/testa-aviso-termo-recusado.cjs`: caixa em `fs.mkdtempSync`, `RFM_ROOT` apontando para uma pasta vazia da caixa, `cwd` do payload numa pasta de projeto da caixa fora de repositório git, `delete env.RAINFOREST_GATE_OFF`, última linha `${ok} ok, ${falhas} falha(s)` e `process.exit(falhas ? 1 : 0)`). Construtores de linha, no formato real conferido nos transcritos: `assist(id, bloco, uso, extra)` devolve `{ type: 'assistant', isSidechain: false, uuid: <único>, message: { id, role: 'assistant', content: [bloco], usage: { input_tokens: 1, cache_creation_input_tokens: 2, cache_read_input_tokens: uso - 3, output_tokens: 5 } } }` (um bloco por linha; uma mensagem com três `tool_use` paralelos são três linhas com o mesmo `id`); `toolUse(nome)` → `{ type: 'tool_use', id: <único>, name: nome, input: {} }`; `resultado()` → linha `user` com `content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }]`; `humano(texto)` → `{ type: 'user', isSidechain: false, origin: { kind: 'human' }, message: { role: 'user', content: texto } }`; `notificacao()` → `origin: { kind: 'task-notification' }` com `content` `<task-notification> ...`; `lembrete()` → `isMeta: true` com `content` `<system-reminder> ...`; `lote(n, uso, blocosPorMensagem)` devolve n mensagens (cada uma com `thinking`, depois `blocosPorMensagem` `tool_use` de `Read`, e uma linha `resultado()` depois). Os `id` e `uuid` saem de um contador do arquivo (`m1`, `m2`, ...). Em `assist`, `extra` (opcional) é espalhado por último na linha (`{ ...linha, ...extra }`). Mais quatro construtores, com `U = 250000`:

```js
const agente = () => [assist(novoId(), toolUse('Agent'), U), resultado()];
const readEAgente = () => { const id = novoId(); return [assist(id, toolUse('Read'), U), assist(id, toolUse('Agent'), U), resultado()]; };
const comImagem = () => ({ type: 'user', isSidechain: false, origin: { kind: 'human' }, message: { role: 'user', content: [{ type: 'text', text: 'x' }, { type: 'image', source: {} }] } });
const semOrigem = (texto, extra) => ({ type: 'user', isSidechain: false, message: { role: 'user', content: texto }, ...extra });
```
 O payload é `{ hook_event_name: 'PostToolBatch', session_id: 's', transcript_path, cwd, tool_calls: [{ tool_name: 'Read', tool_use_id: 't', tool_input: {}, tool_response: 'x' }] }`. Casos (cada nome entre aspas é o texto do `checa`, e os de falha calada checam exit 0, stdout e stderr vazios):

1. `dez chamadas seguidas com 250 mil de contexto: nada` (humano + `lote(10, 250000, 1)`).
2. `onze chamadas com 250 mil: uma linha JSON com o aviso`: exit 0; stdout é uma linha; `JSON.parse` dá `hookSpecificOutput.hookEventName === 'PostToolBatch'`; o `additionalContext` contém `11 chamadas seguidas`, `250 mil tokens de contexto`, `cerca de 25 mil tokens novos`, `Explore`, `rainforest-mind:executor` e `uma ou duas chamadas`, e não contém `/compact`; o JSON não tem a chave `decision`; stderr vazio.
3. `contexto 119999 não avisa e 120000 avisa` (onze chamadas nos dois).
4. `chamadas paralelas na mesma mensagem contam uma`: humano + `lote(10, 250000, 3)` (30 blocos `tool_use`, 10 mensagens) → nada; e humano + `lote(11, 250000, 3)` → avisa com `11 chamadas seguidas`.
5. `thinking e texto antes do tool_use não viram chamada própria`: 11 mensagens com três linhas (`thinking`, `text`, `tool_use`) → avisa com `11 chamadas seguidas`.
6. `despacho de Agent no histórico zera`: `lote(15)`, `agente()`, `lote(5)` → nada; e `lote(15)`, `agente()`, `lote(11)` → avisa com `11 chamadas seguidas`.
7. `mensagem com Agent e Read em paralelo sai da conta inteira`: `lote(11)`, `readEAgente()` → nada; e o mesmo com as duas linhas do mesmo `id` trocadas de ordem (`Agent` antes de `Read`), `lote(10)` depois → nada.
8. `Agent ou Task no lote do payload: nada mesmo com 20 chamadas` (`tool_calls` com `tool_name` `Agent`, depois com `Task`; transcrito com `lote(20)`).
9. `pedido novo do usuário zera`: `lote(15)`, `humano`, `lote(3)` → nada.
10. `pedido com imagem (array text e image) zera`: `lote(15)`, `comImagem()`, `lote(3)` → nada.
11. `comando de barra (origin plugin, command-name) zera`: `lote(15)`, `semOrigem('<command-name>/x</command-name>', { origin: { kind: 'plugin' } })`, `lote(3)` → nada. `recado de plugin sem command-name não zera`: `lote(6)`, `semOrigem('The plugin sent a message', { origin: { kind: 'plugin' } })`, `lote(5)` → avisa com `11 chamadas seguidas`. `resumo de compactação (sem origin) zera`: `lote(15)`, `semOrigem('This session is being continued from a previous conversation', { isCompactSummary: true })`, `lote(3)` → nada.
12. `notificação de tarefa não zera`: `lote(6)`, `notificacao()`, `lote(5)` → avisa com `11 chamadas seguidas`.
13. `lembrete do sistema não zera`: o mesmo com `lembrete()` (`isMeta`) e, em outro transcrito, com um `user` de texto `<system-reminder>` sem `isMeta`.
14. `tool_result não zera`: coberto pelo caso 2 (todo `lote` intercala `resultado()`); acrescente a asserção de que o caso 2 tem pelo menos 11 linhas `tool_result`.
15. `sidechain não conta`: `humano`, `lote(5)` e 11 linhas `assist(novoId(), toolUse('Read'), U, { isSidechain: true })` → nada.
16. `subagente (agent_id no payload) não avisa`: `lote(11)` com `agent_id: 'a1'` → nada.
17. `repete a cada 10`: com `lote(20)` nada, com `lote(21)` avisa com `21 chamadas seguidas`, com `lote(22)` nada, com `lote(31)` avisa.
18. `chave orquestrador-chamadas`: com `{"orquestrador-chamadas":0}` em `<cwd>/.rainforest/config.json` e `lote(30)` → nada; com `5` e `lote(6)` → avisa com `6 chamadas seguidas`, e `lote(5)` → nada; com `"muitas"` (inválida) e `lote(11)` → avisa (cai no 10).
19. `chave orquestrador-contexto-tokens`: com `300000` e 250 mil → nada; com `0` → nada; com `100000` e `lote(11, 100000)` → avisa (abaixo do padrão de 120000, então só passa se a chave foi lida).
20. `falha calada`: stdin vazio; stdin `{`; payload sem `transcript_path`; `transcript_path` de arquivo inexistente; transcrito vazio; payload sem `cwd`; transcrito com `lote(11)` sem `usage` em nenhuma linha. Todos: exit 0, stdout e stderr vazios.
21. `linha corrompida no meio do transcrito não derruba a conta`: lixo (`{"type":"assistant"` cortado e `nao e json`) entre linhas válidas de `lote(11)`; avisa com `11 chamadas seguidas`.
22. `sem message.id vale o uuid da linha`: 11 mensagens sem `message.id`, uma linha por mensagem → avisa.
23. Com `grande = () => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ç'.repeat(2048) }] } })` (4 KB em UTF-8), três casos:
    - `transcrito de 12 MiB com a sequência fora dos 4 MiB do fim: nada`: `humano`, `lote(11)`, 3.000 `grande()` → exit 0, stdout e stderr vazios.
    - `transcrito de 12 MiB com a sequência no fim avisa`: 3.000 `grande()`, `humano`, `lote(11)` → avisa com `11 chamadas seguidas`.
    - `linha maior que o bloco de leitura não parte a conta`: `humano`, `lote(6)`, uma linha como `grande()` com `'ç'.repeat(400000)`, `lote(5)` → avisa com `11 chamadas seguidas`.
24. `registro em hooks.json`: `PostToolBatch` tem exatamente um bloco, sem `matcher`, com um hook cujo `command` contém `aviso-orquestrador.cjs` e `timeout` 5; `PostToolUse` continua com 2 blocos.
25. `real`: pega os 3 `*.jsonl` mais recentes em `projects/*/` sob `process.env.CLAUDE_CONFIG_DIR || ~/.claude`, monta o payload com `cwd` da caixa e roda o hook em cada um; exige exit 0, stderr vazio, stdout vazio ou uma linha JSON com `additionalContext` string; imprime `real: <n> transcritos` (ou `real: pulada, 0 transcritos`). Pulada não soma em `ok` nem em `falhas`: no CI, que não tem transcritos, a bateria continua saindo 0.

**`scripts/testa-conferir-categoria.sh`**: troque `71 pecas, distribuicao 28/40/3` por `72 pecas, distribuicao 28/41/3` (linha 103), `conta as 71 pecas` por `conta as 72 pecas` e `Total de peças varridas: 71` por `Total de peças varridas: 72` (linha 106), na linha 110 `"$N_SENSOR" = "40"` por `"$N_SENSOR" = "41"`, e `distribuicao 28 guia / 40 sensor / 3 dado` por `distribuicao 28 guia / 41 sensor / 3 dado` (linha 111), e `(esperava 28/40/3)` por `(esperava 28/41/3)` (linha 113). Acrescente ao comentário do topo, depois da entrada `71 e 28 guia desde 2026-12-15`, a linha `#      72 e 41 sensor desde 2026-12-21: entrou hooks/aviso-orquestrador.cjs, hook de PostToolBatch (avisa depois do lote de ferramentas, antes da proxima chamada) — sensor.`

### 4. Relatório da medição: o orquestrador contra os agentes [tipo: docs]
atende: D14
arquivos: `docs/rainforest/relatorios/2026-12-21-orquestrador-vs-agentes.md`
depende de: nenhuma
mutacao: n/a
  motivo: relatório de medição, sem comportamento a inverter.
pronto quando: com o design `docs/rainforest/design/2026-12-21-orquestrador-despacha.md` e o relatório novo, o conjunto de números com `%` e os pares `509 mi` e `999 mi` do relatório é igual ao da seção `## Objetivo` do design, e o relatório não traz caminho de máquina, e-mail nem nome de usuário do sistema — provado por `node -e "const fs=require('fs');const ex=(t)=>[...new Set(t.match(/\d+%|\d+ mi\b|\d+ mil\b/g)||[])].sort().join(',');const d=fs.readFileSync('docs/rainforest/design/2026-12-21-orquestrador-despacha.md','utf8').split('## Objetivo')[1].split('## Decisões fechadas')[0];const r=fs.readFileSync('docs/rainforest/relatorios/2026-12-21-orquestrador-vs-agentes.md','utf8');console.log(ex(d)===ex(r)?'numeros iguais':'DIVERGE '+ex(d)+' | '+ex(r))"` imprimindo `numeros iguais`, e por `grep -ciE "[A-Za-z]:[\\/]|@[a-z]+\.|Users" docs/rainforest/relatorios/2026-12-21-orquestrador-vs-agentes.md` imprimindo `0`. O `revisar` confere à mão que não há nome de cliente, de projeto privado nem de fonte de domínio (a lista de nomes não pode ser escrita aqui, porque este plano também é público).

Forma: relatório curto (no máximo 60 linhas), em português, com estas seções: `# O orquestrador contra os agentes: medição de 21/12/2026`; `## O que foi medido` (transcritos de 19/10 a 20/12; peso = cache lido 0,1, cache escrito 1,6, saída 5, entrada 1; uma chamada à API = uma mensagem distinta, `message.id`); `## O que saiu` (os números da seção Objetivo do design: 64% do peso do último mês, 50% na semana de 19/10, 71% na de 14/12; volume semanal de 509 mi para 999 mi; contexto médio de 230 a 250 mil por chamada; 42% do gasto com contexto acima de 310 mil; sequências de 10 ou mais chamadas sem despachar em 65% do gasto; ler e buscar 26%, git 10%; uma chamada com 250 mil de contexto custa cerca de 25 mil tokens novos); `## Por que o limiar de 3.000 tokens não segurou` (o custo de uma leitura é reler o contexto, não o tamanho do resultado); `## O que mudou` (a regra 10 conta chamadas, 8 ou mais; o hook `aviso-orquestrador.cjs` avisa com mais de 10 chamadas seguidas e contexto de 120.000 tokens ou mais, escrito assim e nunca como "120 mil", porque a prova compara os números em "mil" com os do Objetivo; ver o design); `## Limites da medição` (a cauda do transcript foi medida em 7 transcritos locais: 25 KB por chamada na mediana, 42 a 52 KB no percentil 90, 100 KB no máximo, maior sequência sem despachar com 185 chamadas; o peso é uma conta de custo, não a fatura). Não escreva caminho de máquina, nome de cliente, de projeto nem de usuário.

### 5. Versão 2.42.0, README, CHANGELOG e tabela de travas [tipo: docs]
atende: D13
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`, `CHANGELOG.md`, `docs/travas-mecanicas.md`
depende de: 1, 2, 3, 4
mutacao: n/a
  motivo: número de versão e texto de documentação, sem comportamento a inverter.
pronto quando: os dois `plugin.json` e o selo do `README.md` trazem `2.42.0`, o `CHANGELOG.md` abre com `## 2.42.0 — 2026-12-21`, e os números do parágrafo novo do README (10 chamadas, 120 mil tokens, 4 MiB, as chaves `orquestrador-chamadas` e `orquestrador-contexto-tokens`) são os da D6, D7 e D8 do design — provado por `node scripts/conferir-versao.cjs` saindo 0 (a base é `origin/main`, em 2.41.0, e 2.42.0 é maior), por `node -e "const fs=require('fs');const r=fs.readFileSync('README.md','utf8');const d=fs.readFileSync('docs/rainforest/design/2026-12-21-orquestrador-despacha.md','utf8');const p=r.split('aviso-orquestrador.cjs')[1].split('\n\n')[0];const ok=/passa de 10 chamadas/.test(p)&&/120 mil tokens/.test(p)&&/4 MiB/.test(p)&&/padrão 10/.test(p)&&/padrão 120000/.test(p)&&/orquestrador-chamadas/.test(d)&&/120000/.test(d)&&/4 MiB/.test(d);console.log(ok?'README e design batem':'DIVERGE')"` imprimindo `README e design batem`, e por `bash scripts/testa-mapa-regras.sh` saindo 0 (a linha da regra 10 e a do hook novo citam arquivo que existe).

Forma:

- **`.claude-plugin/plugin.json` e `.codex-plugin/plugin.json`**: `"version": "2.41.0"` vira `"version": "2.42.0"`. **`README.md`**: no selo (linha 7) troque `vers%C3%A3o-2.41.0-` por `vers%C3%A3o-2.42.0-` e `alt="versão 2.41.0"` por `alt="versão 2.42.0"`.
- **`README.md`, parágrafo do hook**: logo depois do parágrafo que termina em `A chave \`aviso-duplicata\` desliga.` (linha 215), em linha em branco própria:

  `` `aviso-orquestrador.cjs` (`PostToolBatch`, uma vez por lote de ferramentas, não por ferramenta) avisa sem barrar (exit 0 com `additionalContext`) quando a janela principal passa de 10 chamadas seguidas ao modelo sem despachar agente, com 120 mil tokens de contexto ou mais. Conta mensagens distintas da API (`message.id`), porque ferramentas paralelas numa mensagem releem o contexto uma vez só; despacho de `Agent` e pedido novo do usuário zeram a conta, e notificação de tarefa e lembrete do sistema não. Repete a cada 10 chamadas. Lê só o fim do transcript (até 4 MiB, de trás para frente) e, sem transcript, em subagente ou com qualquer erro, sai 0 calado. As chaves `orquestrador-chamadas` (padrão 10) e `orquestrador-contexto-tokens` (padrão 120000) ajustam os dois números, e `0` em qualquer uma desliga. ``
- **`README.md`, tabela das 17 regras**: na linha `| 10 | Agentes baratos, e a portaria registra | Só a regra 11 barra, ...` (linha 418), acrescente no começo da terceira coluna `Task de 3.000+ tokens ou 8+ chamadas (ler e buscar contam) vai para o agente da função; ` antes de `Só a regra 11 barra`.
- **`CHANGELOG.md`**: acima de `## 2.41.0 — 2026-12-21`, insira este texto, seguido de uma linha em branco:

```
## 2.42.0 — 2026-12-21

O orquestrador passa a despachar por número de chamadas, não só por tamanho. A 2.40.0 está reservada para o despachante único.

- **A regra 10 conta chamadas (D1, D11, D12).** Tarefa de umas 8 chamadas ou mais, inclusive de leitura e busca, vai para agente. O critério de 3.000 tokens continua. O núcleo injetado ficou 3 B menor (5918 B).
- **Um hook avisa quando a janela principal passa de 10 chamadas seguidas sem despachar, com contexto de 120 mil tokens ou mais (D2 a D7, D9).** Ele roda no evento `PostToolBatch`, um processo por chamada ao modelo, e só avisa. Repete a cada 10 chamadas; despacho de `Agent` e pedido novo zeram a conta.
- **Duas chaves de config (D8).** `orquestrador-chamadas` (padrão 10) e `orquestrador-contexto-tokens` (padrão 120000). `0` em qualquer uma desliga o aviso.
- **Relatório da medição (D14).** `docs/rainforest/relatorios/2026-12-21-orquestrador-vs-agentes.md`.
```
- **`docs/travas-mecanicas.md`**: (a) logo depois da linha da tabela que começa em `` | `aviso-duplicata.cjs` (`PostToolUse` ``, acrescente a linha de três colunas `` | `aviso-orquestrador.cjs` (`PostToolBatch`, não bloqueia) | nada: só avisa, por `additionalContext`, que a janela principal passou de 10 chamadas seguidas ao modelo sem despachar agente, com 120 mil tokens de contexto ou mais; repete a cada 10. Sai 0 sempre e nunca imprime `decision`; sem transcript, em subagente ou com erro, sai calado. Desligável por `orquestrador-chamadas` ou `orquestrador-contexto-tokens` em `0` | **o orquestrador**, só na janela principal (o payload de subagente traz `agent_id`). Não julga se a tarefa devia ter ido para agente, não vê subagente e não cobre harness sem o evento. `` (b) Na linha `| 10 | \`hooks/portaria.cjs\`, \`hooks/gate-agente-em-voo.cjs\`, \`scripts/testa-teto-skills.sh\` | |` acrescente `` `hooks/aviso-orquestrador.cjs`, `` depois de `` `hooks/gate-agente-em-voo.cjs`, ``.
