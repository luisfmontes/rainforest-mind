# Plano: a trava do orquestrador conta cada script do code mode como uma chamada

Design: `docs/rainforest/design/2026-12-23-trava-code-mode.md`

## O que não pode quebrar

- Os casos que já existem em `hooks/testa-sequencia-orquestrador.cjs`, `hooks/testa-gate-orquestrador.cjs` e `hooks/testa-aviso-orquestrador.cjs` passam sem edição: fora do code mode, nada muda.
- `Read`, `Grep`, `Glob`, `WebFetch`, `WebSearch`, `TodoWrite` e MCP continuam com zero hooks de `PreToolUse`, e `REPL` ganha um só (o despachante).
- O `gate-orquestrador` continua em primeiro em `hooks/despachante-gates.json`, com `prazoMs` 5000.
- O número de hooks em `hooks/hooks.json` não muda.
- `skills/rainforest-mind/references/regra-10.md` fica abaixo de 11500 B (hoje 10863 B). O núcleo em `skills/rainforest-mind/SKILL.md` não é tocado.

Modelo de ameaça e parada (D7): hábito, não adversário. Script que despacha agente e é recusado uma vez, script longo que conta como uma chamada e script só de leitura recusado uma vez são aceitos e não viram caso de teste. Pedido de julgar o conteúdo do script volta ao `brainstorm`.

Âncoras: a tarefa 2 muda o `matcher` do bloco do despachante em `hooks/hooks.json`. Depois dela, `node scripts/conferir-fluxo.cjs deriva --arquivo hooks/hooks.json` acusa como perdidas as âncoras do `2026-12-18-gates-matcher` e do `2026-12-20-despachante-unico` que citam esse texto. É esperado (seção Varredura do design); perda em qualquer outro design é defeito.

## Tarefas

### 1. A conta ignora o que o script grava [tipo: implementar]
atende: D1, D2, D5
arquivos: `hooks/lib/sequencia-orquestrador.cjs`, `hooks/aviso-orquestrador.cjs`, `hooks/testa-sequencia-orquestrador.cjs`, `hooks/testa-aviso-orquestrador.cjs`
depende de: nenhuma
busca:
- catalogo | listar --raiz hooks | nada que reconheça chamada do code mode; estendo medirSequencia de hooks/lib/sequencia-orquestrador.cjs:68
- doc | https://code.claude.com/docs/en/code-mode | as chamadas do script têm tool_use_id com repl_ ou toolu_cc_; o REPL tem id comum
desfecho: estender
mutacao:
  arquivo: `hooks/lib/sequencia-orquestrador.cjs`
  de: `!ehChamadaInterna(b.id)`
  para: `true`
  bateria: `node hooks/testa-sequencia-orquestrador.cjs`
  fixture: `testa-sequencia-orquestrador.cjs, caso "code mode: id interno sem isVirtual não conta"`
prova: `node -e "process.exit(require('./hooks/lib/sequencia-orquestrador.cjs').ehChamadaInterna ? 0 : 1)"`
pronto quando: com um transcrito no formato que o code mode grava, `medirSequencia` conta só as mensagens do modelo (`REPL`, `Poll` e chamadas diretas) e nenhuma do script — provado por `node hooks/testa-sequencia-orquestrador.cjs` e `node hooks/testa-aviso-orquestrador.cjs`, os dois imprimindo zero falhas e saindo 0.

O executor para nas duas baterias. Só a janela principal, na integração, roda a lib antiga (`git show origin/main:hooks/lib/sequencia-orquestrador.cjs`) e a nova sobre um transcrito real de sessão com code mode, que mora na máquina e não entra no repositório: a conta nova tem de ser igual ao número de `message.id` distintos com `tool_use` de id `toolu_` no mesmo trecho.

Forma:

- **`hooks/lib/sequencia-orquestrador.cjs`**. Logo depois da linha `const MARCA_RECUSA = 'trava do orquestrador:';`, acrescente:

```
// Ids das chamadas que um script do code mode faz (https://code.claude.com/docs/en/code-mode).
// O script é uma chamada ao modelo, quantas ferramentas ele use.
const PREFIXOS_INTERNOS = ['repl_', 'toolu_cc_'];

function ehChamadaInterna(id) {
  return typeof id === 'string' && PREFIXOS_INTERNOS.some((p) => id.startsWith(p));
}
```

  No fim de `trataLinha`, troque a linha `if (blocosDe(reg).some((b) => b && b.type === 'tool_use')) {` por estas duas (o `isVirtual` pega a linha de erro do script, de id `repl-error-`):

```
    // Linha gravada pelo script do code mode: não releu o contexto, não é chamada ao modelo.
    if (reg.isVirtual !== true && blocosDe(reg).some((b) => b && b.type === 'tool_use' && !ehChamadaInterna(b.id))) {
```

  A linha acima dela, `if (despachaAgente(reg)) { vistas.delete(id); return true; }`, não muda: `Agent` do script zera. `ehRecusa` não muda. Exporte `{ MARCA_RECUSA, ehChamadaInterna, ehRecusa, medirSequencia }`. No comentário da linha 3, acrescente ao fim ` e 2026-12-23-trava-code-mode.md (D1, D2, D4)`, antes do ponto final.

- **`hooks/testa-sequencia-orquestrador.cjs`**. Acrescente `ehChamadaInterna` ao `require` do módulo. Antes do comentário `// Controle com dado real: procura`, insira:

```
// Linha que o script do code mode grava: formato copiado de um transcrito real, com conteúdo trocado.
const USO_ZERADO = { output_tokens_details: null, input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
function interna(nome, id = `repl_${novoId()}`, virtual = true) {
  const uuid = novoId();
  return {
    type: 'assistant',
    isSidechain: false,
    uuid,
    ...(virtual ? { isVirtual: true } : {}),
    message: { id: uuid, model: '<synthetic>', role: 'assistant', content: [toolUse(nome, id)], usage: USO_ZERADO },
  };
}
const resultadoInterno = (id, conteudo = 'ok', erro = false) => ({
  type: 'user',
  isSidechain: false,
  isVirtual: true,
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: conteudo, ...(erro ? { is_error: true } : {}) }] },
});
// Um script: a mensagem do modelo com REPL e n chamadas gravadas por ele.
function script(n) {
  const linhas = [assist(novoId(), toolUse('REPL', `toolu_${novoId()}`))];
  for (let i = 0; i < n; i++) {
    const id = `repl_${novoId()}`;
    linhas.push(interna('Bash', id), resultadoInterno(id));
  }
  linhas.push(resultado());
  return linhas;
}

checa('ehChamadaInterna só reconhece os dois prefixos do code mode', () => {
  for (const id of ['repl_1', 'toolu_cc_1']) assert(ehChamadaInterna(id) === true, `${id} devia ser interna`);
  for (const id of ['toolu_01', 'repl-error-1', 'x_repl_1', '', undefined, null, 5]) assert(ehChamadaInterna(id) === false, `${id} não devia ser interna`);
});

checa('code mode: script com 40 chamadas conta uma', () => {
  const r = medirSequencia(transcrito([humano(), ...lote(9), ...script(40)]));
  assert(r.chamadas === 10, `chamadas: ${r.chamadas}`);
  assert(r.uso === U, `o uso zerado do script apagou o contexto: ${r.uso}`);
});

checa('code mode: id interno sem isVirtual não conta', () => {
  for (const id of ['repl_a', 'toolu_cc_a']) {
    const r = medirSequencia(transcrito([humano(), ...lote(3), interna('Bash', id, false), resultadoInterno(id)]));
    assert(r.chamadas === 3, `${id}: ${r.chamadas}`);
  }
});

checa('code mode: linha de erro do script (repl-error-) não conta', () => {
  const r = medirSequencia(transcrito([humano(), ...lote(3), interna('REPL', 'repl-error-1'), resultadoInterno('repl-error-1', 'Error', true)]));
  assert(r.chamadas === 3, `chamadas: ${r.chamadas}`);
});

checa('code mode: Agent despachado pelo script zera', () => {
  const linhas = [humano(), ...lote(5), assist(novoId(), toolUse('REPL')), interna('Read'), interna('Agent'), interna('Read'), resultado(), ...lote(2)];
  const r = medirSequencia(transcrito(linhas));
  assert(r.chamadas === 2, `chamadas: ${r.chamadas}`);
});

checa('code mode: recusa gravada pelo script é reconhecida', () => {
  const r = medirSequencia(transcrito([humano(), ...lote(5), interna('Bash', 'repl_r'), resultadoInterno('repl_r', TEXTO_RECUSA, true), ...lote(5)]));
  assert(r.recusou === true, `recusou: ${r.recusou}`);
  assert(r.chamadas === 10, `chamadas: ${r.chamadas}`);
});

checa('code mode: mensagem só com Poll conta, e REPL com Poll na mesma mensagem conta uma', () => {
  const juntas = novoId();
  const linhas = [humano(), ...lote(3), assist(novoId(), toolUse('Poll')), resultado(), assist(juntas, toolUse('REPL')), assist(juntas, toolUse('Poll')), resultado()];
  const r = medirSequencia(transcrito(linhas));
  assert(r.chamadas === 5, `chamadas: ${r.chamadas}`);
});
```

- **`hooks/aviso-orquestrador.cjs`**, só o cabeçalho (emenda da revisão 1): depois da frase que diz o que se conta, acrescente que a chamada gravada por script do code mode fica fora, e o script conta uma vez.
- **`hooks/testa-aviso-orquestrador.cjs`**. Logo depois do caso `chamadas paralelas na mesma mensagem contam uma`, insira:

```
checa('code mode: as chamadas de dentro do script não entram na conta do aviso', () => {
  const script = () => {
    const linhas = [assist(novoId(), toolUse('REPL'), U)];
    for (let i = 0; i < 6; i++) {
      const linha = assist(novoId(), { type: 'tool_use', id: `repl_${novoId()}`, name: 'Bash', input: {} }, U, { isVirtual: true });
      linha.message.usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }; // como no transcrito real
      linhas.push(linha);
    }
    return [...linhas, resultado()];
  };
  const scripts = (n) => {
    const linhas = [humanoAb];
    for (let i = 0; i < n; i++) linhas.push(...script());
    return linhas;
  };
  // 6 chamadas por script: contando as de dentro, 3 scripts dariam 21 (avisaria) e 11 dariam 77 (calaria).
  nada(roda(payloadDe(transcrito(scripts(3)), {}, 'REPL')));
  nada(roda(payloadDe(transcrito(scripts(10)), {}, 'REPL')));
  aviso(roda(payloadDe(transcrito(scripts(11)), {}, 'REPL')), 'aviso: 11 chamadas seguidas');
});
```

### 2. A trava examina o script inteiro e não o que ele chama [tipo: implementar]
atende: D3, D4, D6, D7
arquivos: `hooks/gate-orquestrador.cjs`, `hooks/hooks.json`, `hooks/despachante-gates.json`, `hooks/testa-gate-orquestrador.cjs`, `hooks/testa-gates-matcher.cjs`, `hooks/testa-despachante.cjs`
depende de: 1
busca:
- catalogo | listar --raiz hooks | reaproveito ehChamadaInterna de hooks/lib/sequencia-orquestrador.cjs, criada na tarefa 1
- doc | https://code.claude.com/docs/en/code-mode | PreToolUse casa REPL e lê o JavaScript em tool_input.code; chamada do script chega pelo nome comum da ferramenta
desfecho: estender
mutacao:
  arquivo: `hooks/gate-orquestrador.cjs`
  de: `if (ehChamadaInterna(payload.tool_use_id)) process.exit(0);`
  para: `if (false) process.exit(0);`
  bateria: `node hooks/testa-gate-orquestrador.cjs`
  fixture: `testa-gate-orquestrador.cjs, caso "code mode: comando de dentro do script passa com a sequência cheia"`
prova: `node -e "process.exit(require('./hooks/despachante-gates.json')[0].matcher.includes('REPL') ? 0 : 1)"`
pronto quando: com o payload de `PreToolUse` de `REPL` (`tool_input.code`, id `toolu_`) e dez mensagens do modelo antes com 126 mil tokens, o despachante sai 2 com `trava do orquestrador:`; com o payload de `Bash` de id `repl_` ou `toolu_cc_` no mesmo transcrito, sai 0 calado; contorno aceito: script que faz tudo sozinho conta uma; vizinhos legítimos: a repetição do script depois da recusa passa, e `Read` segue fora — provado por `node hooks/testa-gate-orquestrador.cjs`, `node hooks/testa-gates-matcher.cjs` e `node hooks/testa-despachante.cjs`, os três imprimindo zero falhas e saindo 0.

Forma:

- **`hooks/gate-orquestrador.cjs`**. No `require` da lib, acrescente `ehChamadaInterna`. Troque a linha do `tool_name` por `if (payload.tool_name !== 'Bash' && payload.tool_name !== 'PowerShell' && payload.tool_name !== 'REPL') process.exit(0);`. Logo depois da linha que confere `tool_use_id`, `transcript_path` e `cwd`, acrescente:

```
  // Recusa no meio do script do code mode o derruba com parte do trabalho feita, e só vai para o
  // transcrito quando ele termina: até lá a trava recusaria de novo. Quem é barrado é o REPL inteiro.
  if (ehChamadaInterna(payload.tool_use_id)) process.exit(0);
```

  No cabeçalho: `PreToolUse (Bash, PowerShell) — recusa UMA vez a próxima chamada de terminal` vira `PreToolUse (Bash, PowerShell, REPL) — recusa UMA vez a próxima chamada de terminal ou script do code mode`; `Nega: a chamada de Bash/PowerShell que passaria` vira `Nega: a chamada de Bash/PowerShell/REPL que passaria`; no parágrafo final, `ferramenta que não é Bash/PowerShell` vira `ferramenta que não é Bash/PowerShell/REPL, chamada feita de dentro do script do code mode`; as duas linhas que começam em ` * Não protege contra:` e ` * Glob não passam por este gate).` viram as três abaixo; e a linha `Design:` ganha ` e 2026-12-23-trava-code-mode.md`. Quebre as linhas perto de 105 colunas.

```
 * Não protege contra: despacho trivial, repetição sem pensar, sequência só de leitura fora do code
 * mode (Read, Grep e Glob não passam por este gate) e script longo do code mode, que conta como uma
 * chamada.
```

- **`hooks/despachante-gates.json`**: na entrada do `gate-orquestrador`, `"matcher": "Bash|PowerShell|REPL"`. Só ela.
- **`hooks/hooks.json`**: no bloco do `despachante.cjs`, `"matcher": "Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit|REPL"`. Só ele.

- **`hooks/testa-gate-orquestrador.cjs`**. Antes do comentário `// Controle com dado real: os 3 transcritos`, insira:

```
// Code mode: o modelo chama REPL, e o script grava as chamadas dele com isVirtual e uso zerado.
const interna = (nome, id) => {
  const uuid = novoId();
  return {
    type: 'assistant', isSidechain: false, isVirtual: true, uuid,
    message: { id: uuid, model: '<synthetic>', role: 'assistant', content: [toolUse(nome, id)], usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } },
  };
};
const doRepl = (arq, extra = {}) => payloadDe(arq, { tool_input: { code: 'await Bash({ command: "ls" })' }, ...extra }, 'REPL');

checa('code mode: o script é recusado inteiro na décima primeira chamada, e repetido passa', () => {
  const recusada = recusa(roda(doRepl(transcrito([humano(), ...lote(10, 126000)]))), ...RECUSA_PADRAO);
  const linhas = [
    humano(),
    ...lote(10, 126000),
    assist(novoId(), toolUse('REPL', 'toolu_recusado'), 126000),
    linhaRecusa('toolu_recusado', recusada),
    assist(novoId(), toolUse('REPL', 'toolu_nova'), 126000),
  ];
  nada(roda(doRepl(transcrito(linhas), { tool_use_id: 'toolu_nova' })));
});

checa('code mode: comando de dentro do script passa com a sequência cheia', () => {
  const cheio = transcrito([humano(), ...lote(10, 126000)]);
  recusa(roda(payloadDe(cheio)), '10 chamadas seguidas'); // controle: o mesmo transcrito barra o comando direto
  for (const id of ['repl_1', 'toolu_cc_1']) nada(roda(payloadDe(cheio, { tool_use_id: id })));
  nada(roda(payloadDe(cheio, { tool_use_id: 'repl_2' }, 'PowerShell')));
});

checa('code mode: três scripts de 20 chamadas não enchem a conta', () => {
  const linhas = [humano()];
  for (let s = 0; s < 3; s++) {
    linhas.push(assist(novoId(), toolUse('REPL'), 126000));
    for (let i = 0; i < 20; i++) linhas.push(interna('Bash', `repl_${novoId()}`));
    linhas.push(resultado());
  }
  nada(roda(payloadDe(transcrito(linhas))));
  nada(roda(doRepl(transcrito(linhas))));
});
```

- **`hooks/testa-gates-matcher.cjs`**. Em `TETOS`, acrescente `REPL: 1,` depois de `NotebookEdit: 1,`. Em `EXAMINA`, `'gate-orquestrador.cjs': [...SHELL, 'REPL'],`. Logo depois do laço que confere `casa`, acrescente:

```
// O script do code mode só passa pela trava: o comando de dentro dele chega aos outros gates pelo nome comum.
const examinamRepl = REGISTRO.filter((g) => casaMatcher(g.matcher, 'REPL')).map((g) => g.arquivo);
checa('REPL só passa pelo gate-orquestrador', examinamRepl.join() === 'hooks/gate-orquestrador.cjs', examinamRepl.join(', '));
```

  E, no cabeçalho, uma linha depois da de 2026-12-22: `// 2026-12-23 (trava-code-mode, D3): REPL em 1, só pelo gate-orquestrador.cjs.`

- **`hooks/testa-despachante.cjs`**. Logo depois do caso `equivalencia: gate-orquestrador com 9 chamadas libera`, acrescente:

```
c('equivalencia: gate-orquestrador recusa o script do code mode', 'testa-gate-orquestrador.cjs',
  { ...daTrava('REPL', '', transcrito('dez-repl', linhasOrquestrador())), tool_input: { code: 'await Bash({ command: "git status" })' } }, ['gate-orquestrador']);
c('equivalencia: gate-orquestrador libera o comando de dentro do script', 'testa-gate-orquestrador.cjs',
  { ...daTrava('Bash', 'git status', transcrito('dez-interna', linhasOrquestrador())), tool_use_id: 'repl_1' }, []);
```

### 3. Documentação da trava no code mode [tipo: docs]
atende: D1, D3, D4, D7
arquivos: `README.md`, `docs/travas-mecanicas.md`, `skills/rainforest-mind/references/regra-10.md`
depende de: nenhuma
mutacao: n/a
  motivo: documentação, sem comportamento a inverter
pronto quando: com o texto lido ao lado do design, quem usa code mode entende que cada script conta uma vez, que a recusa cai no script inteiro e que o comando de dentro dele não é barrado pela trava, e nenhum trecho diz que a trava só vê `Bash` e `PowerShell` — provado por `node scripts/conferir-indice-referencias.cjs` saindo 0 e `wc -c skills/rainforest-mind/references/regra-10.md` abaixo de 11500.

`hooks/lib/config.cjs` e `skills/setup/SKILL.md` descrevem a chave `orquestrador-trava` em uma linha ("recusa uma vez o comando de terminal"). Ficam como estão: a frase segue verdadeira, e quem usa code mode acha o detalhe nos três arquivos daqui.

Forma (as crases do texto entram como estão):

- **`README.md`**, linha da tabela que começa em `| `gate-orquestrador.cjs` |`: troque ``o comando `Bash`/`PowerShell` da janela principal depois`` por ``o comando `Bash`/`PowerShell`, ou o script do code mode (`REPL`), da janela principal depois``; e, depois de `Subagente não é barrado, e erro deixa passar.`, insira ` No code mode, o script conta como uma chamada e é barrado inteiro, antes de começar; o comando de dentro dele não é barrado por esta trava.`
- **`README.md`**, parágrafo que começa em `` `aviso-orquestrador.cjs` ``: depois de `releem o contexto uma vez só;`, insira ` pelo mesmo motivo, um script do code mode conta uma vez, quantas ferramentas ele chame;`.
- **`docs/travas-mecanicas.md`**, linha de `gate-orquestrador.cjs`: ``(`PreToolUse` em `Bash`/`PowerShell`)`` vira ``(`PreToolUse` em `Bash`/`PowerShell`/`REPL`)``; `o comando de terminal da janela principal depois` vira `o comando de terminal, ou o script do code mode, da janela principal depois`; depois de `zeram a conta.`, insira `` No code mode, o script (`REPL`) conta uma vez e é barrado inteiro; a chamada que ele faz (`tool_use_id` com `repl_` ou `toolu_cc_`) não conta e não é barrada, porque a recusa no meio derrubaria o script.``; na última coluna, `não vê sequência só de leitura e, com erro` vira `não vê sequência só de leitura fora do code mode, não lê o código do script (um script longo conta como uma chamada) e, com erro`.
- **`docs/travas-mecanicas.md`**, linha de `aviso-orquestrador.cjs`: depois de `repete a cada 10.`, insira ` Script do code mode conta uma vez.`
- **`regra-10.md`**, parágrafo `**Quando despachar — 8 chamadas.**`: ``(`PreToolUse` em `Bash` e `PowerShell`) recusa uma vez o comando`` vira ``(`PreToolUse` em `Bash`, `PowerShell` e `REPL`) recusa uma vez o comando``; e, depois de `quem decide é a janela.`, insira ` No code mode, o script conta como uma chamada e a recusa cai nele inteiro, nunca no comando de dentro.`

### 4. Versão e notas [tipo: docs]
atende: D8
arquivos: `CHANGELOG.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `README.md`
depende de: 1, 2, 3
mutacao: n/a
  motivo: número de versão e notas, sem comportamento a inverter
pronto quando: com a #846 já na `main` e esta branch em cima dela, a versão é o PATCH seguinte ao da `main` nos dois `plugin.json` e no selo do `README.md`, e a nota diz o que muda para quem usa code mode e que nada muda fora dele — provado por `node scripts/conferir-versao.cjs` e `bash scripts/testa-versao.sh`, os dois saindo 0 (o segundo confere o manifesto do Codex e o selo).

Forma: roda na janela principal, nunca em agente. Antes de editar, `gh issue view 846 --json state` tem de dizer `CLOSED` e `git log origin/main --oneline` tem de mostrar o commit que a fechou; sem isso, para e não edita nada. Depois, `git merge origin/main` nesta branch (nunca rebase, a branch já foi enviada) e as três baterias da trava de novo. Número lido de `git show origin/main:.claude-plugin/plugin.json`, mais um no PATCH. Nota no `CHANGELOG.md`, em seção nova logo acima da mais recente, com título `## <versão> — <data do dia>`:

```
A trava do orquestrador entende o code mode.

- **Cada script conta como uma chamada.** Antes, cada `Bash` ou `Read` de dentro do script contava como uma chamada ao modelo: a trava disparava cedo e recusava comandos no meio do script, várias vezes seguidas. Agora a conta é a de mensagens do modelo, e o aviso usa a mesma conta.
- **A recusa cai no script inteiro**, antes de ele começar, uma vez por sequência; repetir passa. Um script só de leitura também pode ser recusado uma vez.
- Fora do code mode, nada muda.
```
