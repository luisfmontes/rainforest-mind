# Plano: Despachante único dos gates do PreToolUse (#811 P1)

Design: docs/rainforest/design/2026-12-20-despachante-unico.md

## O que não pode quebrar
- O veredito de cada um dos 16 gates (exit e stderr) é o mesmo rodando como processo e rodando pelo despachante.
- Nenhum gate dos 16 é editado: `git diff --stat origin/main -- hooks/gate-*.cjs hooks/ferramentas-consulta.cjs hooks/aviso-fluxo.cjs` sai vazio no fim do fluxo.
- O bloco `Task|Agent` do PreToolUse (`portaria`, `gate-teto-despachos`, `memoria-assunto-agente`) e os outros eventos do `hooks/hooks.json` ficam byte a byte como estão.
- `Read`, `Grep`, `Glob`, `WebFetch`, `WebSearch`, `TodoWrite` e `mcp__x__y` continuam subindo 0 processos do plugin.
- O conjunto de peças do `scripts/conferir-categoria.cjs` e o de sensores do `scripts/estado.cjs` (`pecasSensor`) não perdem nenhum dos 16 gates.
- `node scripts/conferir-caixas.cjs --base origin/main` sem achado novo.
- Timeout do harness: o padrão de hook `command` é 600 s, e estourar não bloqueia o PreToolUse; exit diferente de 0 e 2 também não bloqueia (https://code.claude.com/docs/en/hooks, seções "Timeouts" e "Exit code output", lido em 2026-12-20).

## Modelo de ameaça e parada (D5)
O despachante protege contra ele próprio mudar o veredito de algum gate. Fica fora: defeito de um gate, gate que libera o que devia barrar, e o bloco `Task|Agent`. Achado de revisão sobre vetor que só existe dentro de um gate é registro, não conserto deste fluxo.

## Tarefas

### 1. Despachante e tabela dos gates [tipo: implementar]
atende: D1, D3, D4, D5, D6, D7
arquivos: `hooks/despachante.cjs`, `hooks/despachante-gates.json`
depende de: nenhuma
busca:
- repo | rg -l "worker_threads|despachante" hooks scripts | só scripts/testa-conselho.sh usa worker_threads, e para outra coisa; nada reaproveitável
- catalogo | listar --raiz hooks | nada equivalente: os gates leem o próprio stdin e saem por process.exit, não há executor de gates
- ideias | gates-como-modulo-gate-a-gate | é a opção B descartada pela D1, plantada em 2026-12-20
- doc | https://nodejs.org/api/worker_threads.html | process.exit() no worker encerra só a thread e o código chega no evento exit; opção stderr: true expõe worker.stderr como stream
desfecho: construir

Forma do que se escreve:
- `hooks/despachante-gates.json`: um array, na ordem em que os gates aparecem hoje no `hooks/hooks.json`, de objetos `{"arquivo": "hooks/<nome>.cjs", "matcher": "<matcher de hoje>"}`. São os 16 gates da D2, cada um com o `matcher` exato do bloco em que está hoje: `gate-worktree` `Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit`; `gate-staging-total`, `gate-verificador-staged`, `gate-mensagem-commit`, `gate-fechar-issue` `Bash|PowerShell`; `gate-git-verificacao` `Bash`; `gate-publicacao-destino` `Bash|PowerShell|Write|Edit|MultiEdit`; `gate-repo-alheio` `Write|Edit|MultiEdit|NotebookEdit`; `ferramentas-consulta`, `gate-busca-raiz`, `gate-bateria-sem-timeout`, `gate-subagente-sem-gh`, `gate-issue-no-pr` `Bash`; `gate-subagente-sem-instalar`, `gate-matar-por-nome` `Bash|PowerShell`; `aviso-fluxo` `Write|Edit|MultiEdit|NotebookEdit`.
- `hooks/despachante.cjs`: linha 2 `// @categoria: guia`. Exporta `rodarGates(entrada, tabela, opcoes)`, que devolve `Promise<{ codigo, stderr }>` (stderr como `Buffer`), e `PRAZO_GATE_MS = 590000`. O bloco CLI fica sob `if (require.main === module)`: lê o stdin inteiro como texto, faz `JSON.parse` só para pegar `tool_name` (payload ilegível: sai 0 sem rodar nada, como os gates fazem hoje), lê a tabela de `path.join(__dirname, 'despachante-gates.json')`, escolhe o modo (`'processo'` se `process.env.RAINFOREST_DESPACHANTE_OFF === '1'`, senão `'worker'`), escreve o `stderr` devolvido em `process.stderr` e sai com o `codigo`.
- `rodarGates` filtra a tabela por `new RegExp('^(?:' + matcher + ')$').test(tool_name)`, resolve cada `arquivo` contra a raiz do plugin (`path.resolve(__dirname, '..')`) e roda todos os gates filtrados **ao mesmo tempo**. `opcoes`: `{ modo: 'worker'|'processo', prazoMs }`, com `prazoMs` padrão `PRAZO_GATE_MS`.
  - Modo `worker`: um `new Worker(codigoDeBoot, { eval: true, workerData: { entrada, arquivo }, stderr: true, stdout: true })` por gate. O código de boot troca `fs.readFileSync` para devolver `entrada` quando o alvo é `0` (string se veio encoding, `Buffer` se não), cria um `Module` para o arquivo, põe ele em `Module._cache` e em `process.mainModule`, e chama `m.load(arquivo)`, para que o `require.main === module` do gate valha. O stderr do worker é juntado como `Buffer`. O código do gate é o do evento `exit`; o evento `error` (exceção não tratada) vira código 1 com a mensagem no stderr do gate.
  - Modo `processo`: `spawn(process.execPath, [arquivo], { windowsHide: true })`, com a `entrada` escrita no stdin e o stderr juntado como `Buffer`.
  - Prazo: gate que não terminou em `prazoMs` é encerrado (`worker.terminate()` ou `kill()`) e conta como código 1 com stderr `despachante: <nome> estourou o prazo de <n> ms`.
- Composição (D4, D5), depois que todos terminaram, com `resultados` na ordem da tabela:
  - `const barraram = resultados.filter((r) => r.codigo === 2);` — exatamente esta linha, ponto único da decisão de bloqueio.
  - `const falharam = resultados.filter((r) => r.codigo !== 0 && r.codigo !== 2);` — exatamente esta linha.
  - Algum barrou: `codigo` 2, `stderr` = concatenação dos stderr de `barraram`, na ordem da tabela, sem separador além do que cada gate já escreve.
  - Nenhum barrou e algum falhou: `codigo` 1, `stderr` = stderr de todos os gates na ordem + uma linha `despachante: falhou sem barrar: <nome>[, <nome>]` (nome = basename sem `.cjs`).
  - Nenhum barrou nem falhou: `codigo` 0, `stderr` = concatenação dos stderr de todos, na ordem.
- Nenhum caso de teste pode afirmar sobre o texto do fonte do despachante.

mutacao:
  arquivo: `hooks/despachante.cjs`
  de: `const barraram = resultados.filter((r) => r.codigo === 2);`
  para: `const barraram = resultados.filter((r) => r.codigo === 3);`
  bateria: `node hooks/testa-despachante.cjs`
  fixture: testa-despachante.cjs, caso "equivalencia: pkill node barra pelo gate-matar-por-nome"
prova: `node hooks/testa-despachante.cjs`
pronto quando: com o payload que o harness manda num PreToolUse de `Bash` com `pkill node` no stdin de `node hooks/despachante.cjs`, a saída é exit 2 e o stderr contém `BLOQUEADO pelo gate matar-por-nome`; com `git status`, exit 0 — provado por `node -e "process.stdout.write(JSON.stringify({session_id:'s',hook_event_name:'PreToolUse',tool_name:'Bash',cwd:process.cwd(),tool_input:{command:'pkill node'},permission_mode:'default',transcript_path:''}))" | node hooks/despachante.cjs; echo "exit $?"` devolvendo a mensagem do gate e `exit 2`, e o mesmo com `git status` devolvendo `exit 0`. Contornos cobertos pela tarefa 2: gate que barra no worker e o despachante libera; gate que lança exceção; gate preso além do prazo; payload ilegível. Legítimos vizinhos: `git status` libera; `ferramentas-consulta` sai 0 com aviso no stderr e o despachante devolve 0 com o aviso.

### 2. Bateria de equivalência do despachante [tipo: teste]
atende: D8, D4, D5, D7
arquivos: `hooks/testa-despachante.cjs`
depende de: 1
busca:
- repo | rg -l "spawnSync\(process.execPath" hooks/testa-gate-*.cjs | as baterias .cjs dos gates rodam o gate como processo com payload no stdin; os casos saem delas e das .sh correspondentes
- catalogo | listar --raiz hooks | reaproveito caminhoExecutavel de hooks/lib/resolver-executavel.cjs para achar git ao montar repositório de teste
desfecho: compor

O que a bateria faz, sem ler o fonte do despachante:
1. **Corpus de equivalência.** Para cada um dos 16 gates, ao menos um payload tirado da bateria do próprio gate (`hooks/testa-gate-<nome>.*`, `hooks/testa-ferramentas-consulta.sh`, `hooks/testa-aviso-fluxo.cjs`) em que o gate rodado como processo sai 2, e ao menos um em que sai 0. Exceção: `ferramentas-consulta` nunca sai 2; para ele, um payload em que sai 0 com stderr não vazio. Repositórios e pastas que os casos exigem são montados em `fs.mkdtempSync(path.join(os.tmpdir(), 'rfm-despachante-'))`, com `RFM_ROOT` apontando para dentro do temporário e `RAINFOREST_GATE_OFF` apagado do ambiente.
2. **Referência independente.** Para cada payload, a bateria roda cada gate cujo `matcher` (lido do `hooks/despachante-gates.json`, como `^(?:<matcher>)$`) casa o `tool_name`, como processo separado, e monta o esperado com a regra do design escrita na própria bateria: algum 2, esperado 2 com os stderr dos que saíram 2 na ordem da tabela; nenhum 2 e algum diferente de 0, esperado 1; senão 0 com todos os stderr na ordem.
3. **Comparação.** `node hooks/despachante.cjs` com o payload no stdin, nos dois modos (sem a variável e com `RAINFOREST_DESPACHANTE_OFF=1`), tem de devolver o exit esperado e o stderr esperado, byte a byte (`Buffer.compare`), exceto a linha `despachante: falhou sem barrar:` no caso 1.
4. **Cobertura.** A bateria conta, a partir do exit real dos processos, quais gates tiveram caso que barra e caso que libera, e reprova se algum dos 15 que barram ficou sem caso de exit 2, ou se algum dos 16 ficou sem caso de exit 0.
5. **Falha e prazo**, chamando `rodarGates` com uma tabela de gates de teste escritos no temporário: um que faz `throw new Error('quebrei')` (resultado: código 1, stderr com `falhou sem barrar: <nome>`); um que fica em `setInterval` (com `prazoMs: 2000`: código 1, stderr com `estourou o prazo`, e a chamada volta em menos de 10 s); um que sai 2 junto de um que lança (código 2: falha não esconde bloqueio).
6. **Payload ilegível**: `não é json` no stdin do CLI sai 0.

Placar final `== resultado: <ok> ok, <falhas> falha(s) ==` e `process.exitCode = falhas === 0 ? 0 : 1`. Toda execução com `windowsHide: true`.

mutacao:
  arquivo: `hooks/despachante.cjs`
  de: `const falharam = resultados.filter((r) => r.codigo !== 0 && r.codigo !== 2);`
  para: `const falharam = resultados.filter((r) => r.codigo !== 0 && r.codigo !== 2 && r.codigo !== 1);`
  bateria: `node hooks/testa-despachante.cjs`
  fixture: testa-despachante.cjs, caso "falha: gate que lanca excecao sai 1 com o nome"
prova: `node hooks/testa-despachante.cjs`
pronto quando: com os payloads reais tirados das baterias dos 16 gates, `node hooks/testa-despachante.cjs` imprime a tabela de cobertura com 15 gates com caso de exit 2 e 16 com caso de exit 0, e o placar sem falha — provado por `node hooks/testa-despachante.cjs; echo "exit $?"` devolvendo `0 falha(s)` e `exit 0`, e pela mutação da tarefa 1 (`r.codigo === 3`) aplicada devolvendo `exit 1` com a linha do caso do `pkill node` em FALHA.

### 3. Registro do despachante no hooks.json [tipo: configurar]
atende: D2, D3, D6
arquivos: `hooks/hooks.json`
depende de: 1
- Tira do `PreToolUse` as entradas dos 16 gates da D2 e os blocos que ficarem vazios.
- Põe, como primeiro bloco do `PreToolUse`, `{"matcher": "Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit", "hooks": [{"type": "command", "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/despachante.cjs\"", "timeout": 600}]}`.
- Os dois blocos `Task|Agent` ficam como estão, na ordem de hoje, e nada fora do `PreToolUse` muda.

mutacao:
  arquivo: `hooks/hooks.json`
  de: `"matcher": "Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit",`
  para: `"matcher": "Bash|PowerShell|Write|Edit|MultiEdit",`
  bateria: `node hooks/testa-gates-matcher.cjs`
  fixture: testa-gates-matcher.cjs, direção "gate-worktree casa NotebookEdit"
pronto quando: com o `hooks/hooks.json` que o harness carrega, o `PreToolUse` de `Bash` sobe um só hook do plugin e o de `Task` sobe os mesmos 3 de hoje — provado por `node -e "const p=require('./hooks/hooks.json').hooks.PreToolUse;for(const f of ['Bash','Write','Task','Read']){const n=p.filter(b=>b.matcher===undefined||new RegExp('^(?:'+b.matcher+')$').test(f)).flatMap(b=>b.hooks).length;console.log(f,n)}"` devolvendo `Bash 1`, `Write 1`, `Task 3`, `Read 0`, e por `git diff origin/main -- hooks/hooks.json` mostrando só linhas do `PreToolUse` fora dos blocos `Task|Agent`.

### 4. Baterias que leem o registro dos gates [tipo: teste]
atende: D8, D3
arquivos: `hooks/testa-gates-matcher.cjs`, `hooks/testa-config.sh`, `hooks/testa-gate-issue-no-pr.cjs`, `hooks/testa-titulo-sessao-registro.sh`
depende de: 1, 3
- `hooks/testa-gates-matcher.cjs`: os tetos passam a `Bash: 1, PowerShell: 1, Write: 1, Edit: 1, MultiEdit: 1, NotebookEdit: 1, Task: 3, Agent: 3` e os de leitura seguem 0. A direção (`EXAMINA`) passa a exigir, para cada gate e cada ferramenta que ele examina, as duas coisas: o gate está no `hooks/despachante-gates.json` com `matcher` que casa a ferramenta, **e** o bloco do `despachante.cjs` no `hooks.json` casa a ferramenta. `EXAMINA` ganha os outros oito gates com os conjuntos da tabela da tarefa 1. A parte "segurança do corte" fica como está.
- `hooks/testa-config.sh`: o caso do `ferramentas-consulta` passa a conferir que ele está na tabela com `matcher` `Bash`; o caso "nenhum gate do PreToolUse sem matcher" fica.
- `hooks/testa-gate-issue-no-pr.cjs`: o caso R passa a conferir que o gate está na tabela com `matcher` `Bash` e que o bloco do despachante casa `Bash`.
- `hooks/testa-titulo-sessao-registro.sh`: a contagem esperada do `PreToolUse` passa ao número real depois da tarefa 3 (despachante + 3 do `Task|Agent` = 4), com um comentário datado no padrão dos que já estão lá.
- Nenhuma dessas baterias lê o fonte do despachante.

mutacao:
  arquivo: `hooks/despachante-gates.json`
  de: `"arquivo": "hooks/gate-repo-alheio.cjs", "matcher": "Write|Edit|MultiEdit|NotebookEdit"`
  para: `"arquivo": "hooks/gate-repo-alheio.cjs", "matcher": "Write|Edit|MultiEdit"`
  bateria: `node hooks/testa-gates-matcher.cjs`
  fixture: testa-gates-matcher.cjs, direção "gate-repo-alheio casa NotebookEdit"
prova-na-base: verde — as quatro baterias já existem e passam na base; o que muda é o número e o lugar que elas conferem, que só existem depois das tarefas 1 e 3
pronto quando: com o `hooks/hooks.json` e o `hooks/despachante-gates.json` reais, as quatro baterias passam e a direção cobre os 16 gates — provado por `node hooks/testa-gates-matcher.cjs; echo "exit $?"` devolvendo `ok   teto Bash: 1` e `exit 0`, `bash hooks/testa-config.sh`, `node hooks/testa-gate-issue-no-pr.cjs` e `bash hooks/testa-titulo-sessao-registro.sh` saindo 0, e pela mutação acima devolvendo `FALHA gate-repo-alheio casa NotebookEdit`.

### 5. Peças e sensores leem a tabela do despachante [tipo: implementar]
atende: D3
arquivos: `scripts/conferir-categoria.cjs`, `scripts/testa-conferir-categoria.sh`
depende de: 1, 3
busca:
- catalogo | listar --raiz scripts | estendo hooksDoManifesto de scripts/conferir-categoria.cjs:81
desfecho: estender
- `scripts/conferir-categoria.cjs`: função nova `gatesDoDespachante(raiz)`, que lê `hooks/despachante-gates.json` da raiz (arquivo ausente: devolve `[]`, como uma sandbox sem ele) e devolve os `arquivo` das entradas. Dentro de `hooksDoManifesto`, antes do `return`, exatamente a linha `for (const g of gatesDoDespachante(raiz)) achados.add(g);`. Exportar `gatesDoDespachante` junto das outras. O `pecasSensor` do `scripts/estado.cjs` passa a ver os gates sem mudança nele, porque chama `hooksDoManifesto`.
- `scripts/testa-conferir-categoria.sh`: `montar_copia` copia também `hooks/despachante-gates.json`; a contagem do caso 1 passa de 71 para o número real depois da mudança (71 + o `despachante.cjs` = 72) e a distribuição para a real (guia 29, sensor 40, dado 3), com comentário datado.

mutacao:
  arquivo: `scripts/conferir-categoria.cjs`
  de: `for (const g of gatesDoDespachante(raiz)) achados.add(g);`
  para: `void gatesDoDespachante;`
  bateria: `bash scripts/testa-conferir-categoria.sh`
  fixture: testa-conferir-categoria.sh, caso "1. repositorio real na base", linha "conta as 72 pecas"
prova-na-base: verde — na base o hooks.json ainda registra os 16 gates, então o conjunto de peças já está completo; a perda só existe depois da tarefa 3
pronto quando: com o repositório real depois da tarefa 3, o conferidor varre 72 peças e `hooks/gate-worktree.cjs` está entre os sensores ou guias que ele lista — provado por `node scripts/conferir-categoria.cjs --json` mostrando `hooks/gate-worktree.cjs` e `hooks/despachante.cjs` no conjunto e `Total` 72, e por `bash scripts/testa-conferir-categoria.sh; echo "exit $?"` devolvendo `exit 0`.

### 6. README, CHANGELOG e versão [tipo: docs]
atende: D9, D7
arquivos: `README.md`, `README.en.md`, `CHANGELOG.md`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`
depende de: 1, 2, 3, 4, 5
- Versão 2.39.0 → 2.40.0 nos dois `plugin.json` e no selo dos dois READMEs.
- CHANGELOG: entrada 2.40.0 com o número medido (Bash de 14 processos para 1; CPU do node igual, ~1,8 s, e a ideia `gates-como-modulo-gate-a-gate`), a variável `RAINFOREST_DESPACHANTE_OFF=1` e `Refs #811` / fecha a P1.
- README (pt e en): onde a tabela de gates diz como os gates são registrados, dizer que os 16 gates de shell e escrita rodam pelo `hooks/despachante.cjs`, a lista deles mora em `hooks/despachante-gates.json`, e `RAINFOREST_DESPACHANTE_OFF=1` volta a um processo por gate.
mutacao: n/a
  motivo: texto e número de versão, sem comportamento a inverter; a coerência se confere contra o design e o conferir-versao
pronto quando: com a árvore final, a versão bate nos quatro lugares e o texto cita os mesmos números do design (14 → 1, CPU igual) e o nome exato da variável da D7 — provado por `node scripts/conferir-versao.cjs; echo "exit $?"` devolvendo `exit 0`, e por `grep -n "RAINFOREST_DESPACHANTE_OFF" README.md README.en.md CHANGELOG.md hooks/despachante.cjs` achando a mesma grafia nos quatro.
