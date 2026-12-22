# Plano: Despachante único dos gates do PreToolUse (#811 P1)

Design: docs/rainforest/design/2026-12-20-despachante-unico.md

## Emenda de 2026-12-22 (D10)
A `main` andou da 2.39.0 à 2.43.0 e trouxe o `hooks/gate-orquestrador.cjs` no `PreToolUse`. Os números abaixo valem no lugar dos do texto das tarefas:
- tabela com 17 gates, `{"arquivo": "hooks/gate-orquestrador.cjs", "matcher": "Bash|PowerShell", "prazoMs": 5000}` em primeiro; `prazoMs` da entrada vale para aquele gate, limitado ao `prazoMs` da chamada;
- 17 linhas `cobertura` e 17 gates em `EXAMINA`;
- 74 peças, 30 guia, 41 sensor e 3 dado; a linha do caso 1 é "conta as 74 pecas";
- Bash de 15 processos para 1; versão 2.44.0;
- casos novos em `hooks/testa-despachante.cjs`: a trava recusa, libera com 9 chamadas, barra junto de outro gate e não repete a recusa na chamada seguinte ("uma vez: a chamada seguinte passa"); `prazoMs` da entrada vale.

## Emenda de 2026-12-22 (D11)
A revisão mostrou que gate parado numa chamada síncrona não respeitava o prazo no modo worker. Os itens abaixo valem no lugar dos do texto da tarefa 1:
- o `BOOT` ganha, antes do `Module._load`, a troca de `spawnSync`, `execFileSync` e `execSync` do `child_process`: cada uma recebe `timeout` igual ao que falta para `workerData.fim` e `killSignal: 'SIGKILL'`, a não ser que o `timeout` do próprio gate seja menor;
- `workerData` leva também `fim`, que é o instante da criação do worker mais `prazoMs` mais 200 ms;
- casos novos em `hooks/testa-despachante.cjs`, pelo CLI: "prazo: gate preso em <chamada> nao segura a recusa do outro", para as três chamadas e para `spawnSync` com `timeout` maior, nos dois modos; "prazo: chamada sincrona que termina devolve a saida de sempre, e o timeout menor dela vale"; e, pelo `rodarGates`, "prazo: prazoMs da entrada nao alarga o da chamada".

## O que não pode quebrar
- O veredito de cada um dos 16 gates (exit e stderr) é o mesmo rodando como processo e rodando pelo despachante.
- Nenhum gate dos 16 é editado: `git diff --stat origin/main -- hooks/gate-*.cjs hooks/ferramentas-consulta.cjs hooks/aviso-fluxo.cjs` sai vazio no fim do fluxo.
- O bloco `Task|Agent` do PreToolUse (`portaria`, `gate-teto-despachos`, `memoria-assunto-agente`) e os outros eventos do `hooks/hooks.json` ficam como estão.
- `Read`, `Grep`, `Glob`, `WebFetch`, `WebSearch`, `TodoWrite` e `mcp__x__y` continuam subindo 0 processos do plugin.
- O conjunto de peças do `scripts/conferir-categoria.cjs` e o de sensores do `scripts/estado.cjs` (`pecasSensor`) não perdem nenhum dos 16 gates.
- `node scripts/conferir-caixas.cjs --base origin/main` sem achado novo.
- Timeout do harness: o padrão de hook `command` é 600 s, e estourar não bloqueia o PreToolUse; exit diferente de 0 e 2 também não bloqueia (https://code.claude.com/docs/en/hooks, seções "Timeouts" e "Exit code output", lido em 2026-12-20).

## Modelo de ameaça e parada (D5)
O despachante protege contra ele próprio mudar o veredito de algum gate. Fica fora: defeito de um gate, gate que libera o que devia barrar, e o bloco `Task|Agent`. Achado de revisão sobre vetor que só existe dentro de um gate é registro, não conserto deste fluxo.

## Tarefas

### 1. Despachante, tabela dos gates e bateria de equivalência [tipo: implementar]
atende: D1, D3, D4, D5, D6, D7, D8, D10, D11
arquivos: `hooks/despachante.cjs`, `hooks/despachante-gates.json`, `hooks/testa-despachante.cjs`
depende de: nenhuma
busca:
- repo | rg -l "worker_threads|despachante" hooks scripts | só scripts/testa-conselho.sh usa worker_threads, e para outra coisa; nada reaproveitável
- catalogo | listar --raiz hooks | nada equivalente: os gates leem o próprio stdin e saem por process.exit, não há executor de gates
- ideias | gates-como-modulo-gate-a-gate | é a opção B descartada pela D1, plantada em 2026-12-20
- doc | https://nodejs.org/api/worker_threads.html | process.exit() no worker encerra só a thread e o código chega no evento exit; com stderr: true o worker.stderr é um stream legível no pai
desfecho: construir

**`hooks/despachante-gates.json`** — um array JSON com **um objeto por linha**, cada um escrito exatamente como `{"arquivo": "hooks/<nome>.cjs", "matcher": "<matcher>"}` (um espaço depois de cada `:` e de cada `,`), na ordem em que os gates aparecem hoje no `hooks/hooks.json`:

```
[
  {"arquivo": "hooks/gate-worktree.cjs", "matcher": "Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit"},
  {"arquivo": "hooks/gate-staging-total.cjs", "matcher": "Bash|PowerShell"},
  {"arquivo": "hooks/gate-verificador-staged.cjs", "matcher": "Bash|PowerShell"},
  {"arquivo": "hooks/gate-mensagem-commit.cjs", "matcher": "Bash|PowerShell"},
  {"arquivo": "hooks/gate-fechar-issue.cjs", "matcher": "Bash|PowerShell"},
  {"arquivo": "hooks/gate-git-verificacao.cjs", "matcher": "Bash"},
  {"arquivo": "hooks/gate-publicacao-destino.cjs", "matcher": "Bash|PowerShell|Write|Edit|MultiEdit"},
  {"arquivo": "hooks/gate-repo-alheio.cjs", "matcher": "Write|Edit|MultiEdit|NotebookEdit"},
  {"arquivo": "hooks/ferramentas-consulta.cjs", "matcher": "Bash"},
  {"arquivo": "hooks/gate-busca-raiz.cjs", "matcher": "Bash"},
  {"arquivo": "hooks/gate-bateria-sem-timeout.cjs", "matcher": "Bash"},
  {"arquivo": "hooks/gate-subagente-sem-gh.cjs", "matcher": "Bash"},
  {"arquivo": "hooks/gate-issue-no-pr.cjs", "matcher": "Bash"},
  {"arquivo": "hooks/gate-subagente-sem-instalar.cjs", "matcher": "Bash|PowerShell"},
  {"arquivo": "hooks/gate-matar-por-nome.cjs", "matcher": "Bash|PowerShell"},
  {"arquivo": "hooks/aviso-fluxo.cjs", "matcher": "Write|Edit|MultiEdit|NotebookEdit"}
]
```

**`hooks/despachante.cjs`** — linha 2 `// @categoria: guia`. Exporta `rodarGates(entrada, tabela, opcoes)` e `PRAZO_GATE_MS = 590000`.
- `entrada` é a **string** do stdin. `rodarGates` faz o `JSON.parse`; se falhar, ou se `tool_name` não for string, devolve `{ codigo: 0, stderr: Buffer.alloc(0) }` sem rodar nada (é o que os gates fazem hoje com payload ilegível).
- `tabela` é o array do JSON acima; `arquivo` relativo é resolvido contra `path.resolve(__dirname, '..')`, absoluto fica como está (a bateria passa gates de teste por caminho absoluto).
- `opcoes`: `{ modo: 'worker' | 'processo', prazoMs }`, com padrão `modo: 'worker'` e `prazoMs: PRAZO_GATE_MS`.
- Filtra a tabela por `new RegExp('^(?:' + matcher + ')$').test(tool_name)` e roda todos os filtrados **ao mesmo tempo** (`Promise.all`), cada um devolvendo `{ nome, codigo, stderr }`, com `nome` = basename sem `.cjs` e `stderr` um `Buffer`.
- **Modo `worker`**: `new Worker(BOOT, { eval: true, workerData: { entrada, arquivo }, stderr: true, stdout: true })`, com `BOOT` exatamente este código:

  ```js
  const fs = require('fs');
  const Module = require('module');
  const { workerData } = require('worker_threads');
  const ler = fs.readFileSync;
  fs.readFileSync = function (alvo, ...resto) {
    if (alvo === 0) return resto[0] ? workerData.entrada : Buffer.from(workerData.entrada);
    return ler.call(this, alvo, ...resto);
  };
  const escrever = fs.writeSync;
  fs.writeSync = function (fd, dados, ...resto) {
    if (fd === 2) { process.stderr.write(dados); return Buffer.byteLength(dados); }
    return escrever.call(this, fd, dados, ...resto);
  };
  Module._load(workerData.arquivo, null, true);
  ```

  A troca do `fs.writeSync` existe porque `hooks/aviso-fluxo.cjs:129` escreve a recusa com `fs.writeSync(2, ...)`, que no worker iria direto ao fd 2 do processo, fora da captura. O `Module._load(..., true)` faz `require.main === module` valer dentro do gate. O pai junta `worker.stderr` (evento `data`) num array de `Buffer`, descarta `worker.stdout` (`resume()`), e só resolve o gate depois de ter os **dois**: o evento `exit` (o código) e o `end` do `worker.stderr`. O evento `error` (exceção não tratada no gate) acrescenta `String(err && err.stack || err) + '\n'` ao stderr e força código 1. Uma variável `resolvido` garante uma resolução só.
- **Modo `processo`**: `spawn(process.execPath, [arquivo], { windowsHide: true })`; `filho.stdin.on('error', () => {})` (EPIPE de gate que sai sem ler) e `filho.stdin.end(entrada)`; stderr juntado como `Buffer`; resolve no `close` com o código.
- **Prazo**: um `setTimeout(prazoMs)` por gate; ao disparar, `worker.terminate()` ou `filho.kill()`, e o gate resolve com código 1 e stderr `despachante: <nome> estourou o prazo de <prazoMs> ms\n`. O timer é limpo quando o gate termina antes.
- **Composição** (D4, D5), depois do `Promise.all`, com `resultados` na ordem da tabela:
  - `const barraram = resultados.filter((r) => r.codigo === 2);` — exatamente esta linha, ponto único da decisão de bloqueio.
  - `const falharam = resultados.filter((r) => r.codigo !== 0 && r.codigo !== 2);` — exatamente esta linha.
  - `barraram.length > 0`: `codigo` 2, `stderr` = `Buffer.concat` dos stderr de `barraram`.
  - senão, `falharam.length > 0`: `codigo` 1, `stderr` = `Buffer.concat` dos stderr de todos + `despachante: falhou sem barrar: <nome>[, <nome>]\n`.
  - senão: `codigo` 0, `stderr` = `Buffer.concat` dos stderr de todos.
- **CLI**, sob `if (require.main === module)`: lê o stdin com `fs.readFileSync(0, 'utf8')` (erro: string vazia), lê a tabela de `path.join(__dirname, 'despachante-gates.json')`, modo `'processo'` se `process.env.RAINFOREST_DESPACHANTE_OFF === '1'`, senão `'worker'`; escreve o `stderr` com `process.stderr.write` e, no callback dessa escrita, `process.exit(codigo)`.

**`hooks/testa-despachante.cjs`** — não lê o fonte do despachante. Monta tudo em `fs.mkdtempSync(path.join(os.tmpdir(), 'rfm-despachante-'))`, com `RFM_ROOT` dentro dele e `RAINFOREST_GATE_OFF` e `RAINFOREST_DESPACHANTE_OFF` apagados do ambiente base; todo `spawn` com `windowsHide: true`. Seções, com estes títulos de caso (os das mutações são citados abaixo):
1. **Corpus.** Um array `CASOS` de `{ titulo, payload }`. Para cada um dos 16 gates, ao menos um caso em que o gate, rodado sozinho como processo, sai 2 e ao menos um em que sai 0; para `ferramentas-consulta`, que nunca sai 2, um caso em que sai 0 com stderr não vazio. Os payloads são copiados das baterias de cada gate (`hooks/testa-gate-<nome>.*`, `hooks/testa-ferramentas-consulta.sh`, `hooks/testa-aviso-fluxo.cjs`), montando no temporário o repositório ou worktree que o caso de origem monta; cada caso leva no título o arquivo de origem. Obrigatórios: `equivalencia: pkill node barra pelo gate-matar-por-nome` (Bash, `pkill node`); `equivalencia: git status libera`; `equivalencia: aviso-fluxo barra junto de gate-worktree` (um Write que os dois barram, para provar a ordem e a captura do `fs.writeSync(2)`).
2. **Referência independente.** Para cada caso, a bateria lê `hooks/despachante-gates.json`, roda **em paralelo** como processo cada gate cujo `matcher` casa o `tool_name` (lido como `^(?:<matcher>)$`), e monta o esperado com a regra da composição acima escrita na própria bateria, sem importar o despachante.
3. **Comparação.** `node hooks/despachante.cjs` com o payload no stdin, nos dois modos (ambiente base, e ambiente base + `RAINFOREST_DESPACHANTE_OFF=1`), tem de devolver o exit esperado e o stderr esperado byte a byte (`Buffer.compare(...) === 0`). Caso de título `<titulo> [worker]` e `<titulo> [processo]`.
4. **Cobertura.** Imprime uma linha por gate, `cobertura <nome>: barra=<n> libera=<n>`, contando pelo exit real dos processos da seção 2, e reprova (`cobertura completa`) se algum dos 15 gates que barram ficou com `barra=0` ou se algum dos 16 ficou com `libera=0`.
5. **Falha e prazo**, chamando `rodarGates` com tabela de gates de teste escritos no temporário (caminho absoluto, `matcher` `Bash`):
   - `falha: gate que lanca excecao sai 1 com o nome` — um gate com `throw new Error('quebrei')`: código 1, stderr contém `falhou sem barrar: <nome>`.
   - `prazo: gate preso sai 1 em menos de 10 s` — um gate com `setInterval(() => {}, 1000)`, `prazoMs: 2000`: código 1, stderr contém `estourou o prazo`, e a chamada volta em menos de 10 s.
   - `falha nao esconde bloqueio` — um gate que sai 2 e um que lança: código 2.
   - Os três nos dois modos.
6. `payload ilegivel sai 0` — `não é json` no stdin do CLI sai 0 com stderr vazio.

Placar final `== resultado: <ok> ok, <falhas> falha(s) ==` e `process.exitCode = falhas === 0 ? 0 : 1`. Duração esperada: 1 a 3 min no Windows; rodar com `timeout: 300000`.

mutacao:
  arquivo: `hooks/despachante.cjs`
  de: `const barraram = resultados.filter((r) => r.codigo === 2);`
  para: `const barraram = resultados.filter((r) => r.codigo === 3);`
  bateria: `node hooks/testa-despachante.cjs`
  fixture: testa-despachante.cjs, caso "equivalencia: pkill node barra pelo gate-matar-por-nome [worker]"
prova: `node hooks/testa-despachante.cjs`
pronto quando: com o payload que o harness manda num PreToolUse de `Bash` com `pkill node` no stdin de `node hooks/despachante.cjs`, a saída é exit 2 com stderr contendo `BLOQUEADO pelo gate matar-por-nome`; com `git status`, exit 0 — provado por `node -e "process.stdout.write(JSON.stringify({session_id:'s',hook_event_name:'PreToolUse',tool_name:'Bash',cwd:process.cwd(),tool_input:{command:'pkill node'},permission_mode:'default',transcript_path:''}))" | node hooks/despachante.cjs; echo "exit $?"` devolvendo a mensagem do gate e `exit 2`, o mesmo com `git status` devolvendo `exit 0`, e por `node hooks/testa-despachante.cjs; echo "exit $?"` devolvendo as 16 linhas `cobertura`, `0 falha(s)` e `exit 0`. Contornos: gate que barra e o despachante libera (seções 1–3), gate que lança (5), gate preso (5), falha escondendo bloqueio (5), payload ilegível (6), recusa escrita por `fs.writeSync(2)` (caso do `aviso-fluxo`). Legítimos vizinhos: `git status` libera; `ferramentas-consulta` sai 0 com aviso e o despachante devolve 0 com o aviso.

### 2. Registro no hooks.json e baterias que leem o registro [tipo: configurar]
atende: D2, D3, D6, D8, D10
arquivos: `hooks/hooks.json`, `hooks/testa-gates-matcher.cjs`, `hooks/testa-config.sh`, `hooks/testa-gate-issue-no-pr.cjs`, `hooks/testa-titulo-sessao-registro.sh`
depende de: 1
As quatro baterias quebram assim que o `hooks.json` muda, por isso vão na mesma tarefa.
- `hooks/hooks.json`: tira do `PreToolUse` as entradas dos 16 gates da tabela e os blocos que ficarem vazios. Põe como **primeiro** bloco do `PreToolUse`:
  `{"matcher": "Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit", "hooks": [{"type": "command", "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/despachante.cjs\"", "timeout": 600}]}`, formatado no mesmo estilo de indentação do arquivo, com a linha `"matcher": "Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit",` sozinha. Os blocos `Task|Agent` ficam na ordem de hoje; nada fora do `PreToolUse` muda.
- `hooks/testa-gates-matcher.cjs`:
  - `TETOS` passa a `Read: 0, Grep: 0, Glob: 0, WebFetch: 0, WebSearch: 0, TodoWrite: 0, mcp__x__y: 0, Bash: 1, PowerShell: 1, Write: 1, Edit: 1, MultiEdit: 1, NotebookEdit: 1, Task: 3, Agent: 3`.
  - `EXAMINA` ganha os oito gates que faltam, com os conjuntos da tabela da tarefa 1 (`ferramentas-consulta.cjs`, `gate-busca-raiz.cjs`, `gate-bateria-sem-timeout.cjs`, `gate-subagente-sem-gh.cjs`, `gate-issue-no-pr.cjs`: `['Bash']`; `gate-subagente-sem-instalar.cjs`, `gate-matar-por-nome.cjs`: `SHELL`; `aviso-fluxo.cjs`: `ESCRITA`).
  - A direção passa a exigir, para cada gate e ferramenta de `EXAMINA`, as duas coisas: o gate está em `hooks/despachante-gates.json` com `matcher` que casa a ferramenta, **e** o bloco do `PreToolUse` cujo `command` inclui `despachante.cjs` casa a ferramenta. O nome do caso continua `${gate sem .cjs} casa ${f}`.
  - A seção "segurança do corte" não muda de código; ela itera `EXAMINA`, então passa a cobrir os oito novos sozinha.
- `hooks/testa-config.sh`: o caso do `ferramentas-consulta` passa a conferir, lendo `hooks/despachante-gates.json`, que ele tem `matcher` `Bash` (mensagem `ok   ferramentas-consulta esta na tabela do despachante com matcher Bash`); o caso "nenhum gate do PreToolUse sem matcher" fica.
- `hooks/testa-gate-issue-no-pr.cjs`: o caso R passa a conferir que o gate está em `hooks/despachante-gates.json` com `matcher` `Bash` e que o bloco do despachante no `hooks.json` casa `Bash`.
- `hooks/testa-titulo-sessao-registro.sh`: a contagem esperada do `PreToolUse` passa a 4 (despachante + 3 do `Task|Agent`), com comentário datado de 2026-12-20 no padrão dos que já estão lá.
- Nenhuma dessas baterias lê o fonte do despachante.

mutacao:
  arquivo: `hooks/hooks.json`
  de: `"matcher": "Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit",`
  para: `"matcher": "Bash|PowerShell|Write|Edit|MultiEdit",`
  bateria: `node hooks/testa-gates-matcher.cjs`
  fixture: testa-gates-matcher.cjs, direção "gate-worktree casa NotebookEdit"
pronto quando: com o `hooks/hooks.json` que o harness carrega, o `PreToolUse` de `Bash` sobe um só hook do plugin, o de `Task` os mesmos 3, e os outros eventos e os blocos `Task|Agent` são os de `origin/main` — provado por `node -e "const p=require('./hooks/hooks.json').hooks.PreToolUse;for(const f of ['Bash','Write','Task','Read']){const n=p.filter(b=>b.matcher===undefined||new RegExp('^(?:'+b.matcher+')$').test(f)).flatMap(b=>b.hooks).length;console.log(f,n)}"` devolvendo `Bash 1`, `Write 1`, `Task 3`, `Read 0`; por `node -e "const a=JSON.parse(require('child_process').execFileSync('git',['show','origin/main:hooks/hooks.json'],{encoding:'utf8'})).hooks,b=require('./hooks/hooks.json').hooks;const t=h=>JSON.stringify(h.PreToolUse.filter(x=>x.matcher==='Task|Agent'));const o=h=>JSON.stringify(Object.keys(h).filter(k=>k!=='PreToolUse').map(k=>h[k]));console.log(t(a)===t(b)&&o(a)===o(b)?'iguais':'DIFEREM')"` devolvendo `iguais`; e por `node hooks/testa-gates-matcher.cjs`, `bash hooks/testa-config.sh`, `node hooks/testa-gate-issue-no-pr.cjs` e `bash hooks/testa-titulo-sessao-registro.sh` saindo 0, com `ok   teto Bash: 1` e as 16 direções `casa`.

### 3. Peças e sensores leem a tabela do despachante [tipo: implementar]
atende: D3, D10
arquivos: `scripts/conferir-categoria.cjs`, `scripts/testa-conferir-categoria.sh`
depende de: 1, 2
busca:
- catalogo | listar --raiz scripts | estendo hooksDoManifesto de scripts/conferir-categoria.cjs:81
desfecho: estender
- `scripts/conferir-categoria.cjs`: função nova `gatesDoDespachante(raiz)`, logo depois de `hooksDoManifesto`, que lê `path.join(raiz, 'hooks', 'despachante-gates.json')` (arquivo ausente ou JSON inválido: devolve `[]`) e devolve os `arquivo` das entradas. Dentro de `hooksDoManifesto`, imediatamente antes do `return`, exatamente a linha `for (const g of gatesDoDespachante(raiz)) achados.add(g);`. Exportar `gatesDoDespachante` no `module.exports` junto das outras. O `pecasSensor` do `scripts/estado.cjs` não muda: ele chama `hooksDoManifesto`.
- `scripts/testa-conferir-categoria.sh`: `montar_copia` copia também `hooks/despachante-gates.json`; no caso 1, o título (`71 pecas, distribuicao 28/40/3`), a linha `conta as 71 pecas`/`Total de peças varridas: 71` e a distribuição esperada passam a 72 peças e 29/40/3, com comentário datado de 2026-12-20 (entrou `hooks/despachante.cjs`, guia; os 16 gates passam a vir da tabela).

mutacao:
  arquivo: `scripts/conferir-categoria.cjs`
  de: `for (const g of gatesDoDespachante(raiz)) achados.add(g);`
  para: `void gatesDoDespachante;`
  bateria: `bash scripts/testa-conferir-categoria.sh`
  fixture: testa-conferir-categoria.sh, caso "1. repositorio real na base", linha "conta as 74 pecas"
prova-na-base: verde — na base o hooks.json ainda registra os 16 gates, então o conjunto de peças já está completo; a perda só existe depois da tarefa 2
pronto quando: com o repositório real depois da tarefa 2, o conferidor varre 72 peças, entre elas `hooks/gate-worktree.cjs` e `hooks/despachante.cjs` — provado por `node scripts/conferir-categoria.cjs` imprimindo `Total de peças varridas: 72` e exit 0, por `node -e "console.log(require('./scripts/conferir-categoria.cjs').hooksDoManifesto('.').filter(p=>/gate-worktree|despachante/.test(p)).join(' '))"` devolvendo `hooks/despachante.cjs hooks/gate-worktree.cjs`, e por `bash scripts/testa-conferir-categoria.sh; echo "exit $?"` devolvendo `exit 0`.

### 4. README, CHANGELOG e versão [tipo: docs]
atende: D9, D7, D10
arquivos: `README.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
depende de: 1, 2, 3
- Versão 2.39.0 → 2.40.0 nos dois `plugin.json` e no selo do `README.md` (linha 7). O `README.en.md` é um snapshot congelado em 2.5.2 (aviso na linha 12) e fica fora.
- `README.md`: um parágrafo imediatamente antes da linha `| Hook (\`PreToolUse\`, exit 2) | Barra |`, dizendo que os 16 gates de shell e escrita da tabela rodam por um processo só, `hooks/despachante.cjs`, um `worker_thread` por gate; que a lista e o `matcher` de cada um moram em `hooks/despachante-gates.json`; que um gate que quebra ou estoura o prazo não barra e é nomeado; e que `RAINFOREST_DESPACHANTE_OFF=1` volta a um processo por gate.
- `CHANGELOG.md`: entrada 2.40.0 no topo, no formato das anteriores, com o número medido (Bash de 14 processos do plugin para 1; CPU do node igual, ~1,8 s, e a ideia `gates-como-modulo-gate-a-gate`), a variável `RAINFOREST_DESPACHANTE_OFF=1` e `#811` (P1).
mutacao: n/a
  motivo: texto e número de versão, sem comportamento a inverter; a coerência se confere contra o design e o conferir-versao
pronto quando: com a árvore final, a versão bate nos três lugares e o texto cita os mesmos números do design (14 → 1, CPU igual) e a grafia exata da variável da D7 — provado por `node scripts/conferir-versao.cjs; echo "exit $?"` devolvendo `exit 0`, e por `grep -c "RAINFOREST_DESPACHANTE_OFF" README.md CHANGELOG.md hooks/despachante.cjs` devolvendo ao menos 1 em cada.
