# Plano: Rodada 22 — `cd` em pipeline, em segundo plano e com barra no fim (#746)

Design: docs/rainforest/design/2026-12-01-zerar-issues-22.md

## O que não pode quebrar

- Todo caso existente de `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-staging-total.sh`, `hooks/testa-gate-worktree.sh` e `hooks/testa-bloqueio-fluxo.cjs` mantém o exit esperado. Nenhum caso é apagado nem reescrito.
- `segmentosComAspas` devolve a mesma lista de segmentos: o separador de cada um vai numa propriedade não enumerável (`fins`), e quem compara a lista não vê diferença.
- `cd X; ...`, `cd X && ...` e `cd X || ...` continuam movendo com certeza.
- No PowerShell, o pipeline continua movendo.

## Forma da peça

Em `hooks/lib/cwd-efetivo.cjs`:

1. `segmentosComAspas` empurra em `fins` o separador que fechou cada segmento: `"|"` para `|` e `|&`, `"&"` para o `&` simples, `"e"` para `&&` e `||`, `";"` para o resto (`;`, quebra de linha, parêntese, chave e fim da linha). No fim, `Object.defineProperty(segmentos, "fins", { value: fins, enumerable: false })`.
2. `trechosIsolados(fins, n, ehPowerShell)` marca, por segmento, `pipe` (só bash: `|` antes ou depois), `abreLista` e `fechaLista` (o `&` fecha a lista E/OU que começou depois da última fronteira que não é `"e"` nem `"|"`).
3. `isoladorDeTrechos(segmentos, estado, ehPowerShell, dialetoConhecido = true)` devolve `{ antes(k), depois(k) }`. O `antes` guarda `atual` e `pilhaPushd` no começo da lista e antes de cada elemento de pipeline. O `depois` devolve o estado guardado no fim deles. Sem o dialeto, um elemento de pipeline que moveu o estado marca `incerto`. Exportado.
4. `cwdPorSegmento(comando, cwdInicial, ehPowerShellDado)`: `dialetoConhecido = typeof ehPowerShellDado === "boolean"`. O corpo do laço antigo vira `cwdDeUmSegmento(seg, estado, ehPowerShell)`, chamado entre `iso.antes(k)` e `iso.depois(k)`.
5. `destinoComBarraNoFim(destino, semAspas, ehPowerShell)`: no bash, um destino sem aspas que termina em `\` marca `incerto`, nos ramos de `pushd` e de `cd`.
6. `brancoDoBash` testa o segmento cru cortado em `inicioDoComentarioCru`.

Em `hooks/gate-worktree.cjs`, os laços de `alvosBash` (`isoGit`) e `alvosBashEscrita` (`isoEscrita`) passam a usar `for (let k ...)` com `iso.antes(k)` e `try { <corpo de antes> } finally { iso.depois(k); }`. O `try` existe porque o corpo usa `continue`.

## Tarefas

### 1. Separadores e trechos isolados na lib [tipo: implementar]
atende: D1
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: nenhuma
busca:
- repo | grep -n "segmentos.push\|function cwdPorSegmento\|function resolverMovedor" hooks/lib/cwd-efetivo.cjs | pontos de fronteira e o laço que decide o cwd
- catalogo | pulado: nenhuma peça registra o separador entre segmentos; `SEPARADORES` só corta
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: itens 1 a 4 da "Forma da peça".
- `hooks/testa-cwd-efetivo.sh`: o bloco `== #746 ==` com os casos 746a a 746d (formas medidas no bash real em 2026-12-01, as duas leituras, PowerShell e chamador sem dialeto).
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `        fins.push("&");`
  para: `        fins.push(";");`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(746a) cd em pipeline ou em segundo plano: o segmento seguinte fica no cwd de antes, nas duas leituras"
prova-na-base: verde — caso novo. no `main` `0944793a`, `cwdPorSegmento("cd M & x")` dá `x` em `M` com `incerto:false` (medido com `analisar.cjs` nesta rodada, 13 formas).
pronto quando: `bash hooks/testa-cwd-efetivo.sh` imprime `ok` em 746a, 746b, 746c e 746d e a linha final `== resultado: <n> ok, 0 falha(s) ==`.

### 2. Staging julga o git add onde o shell está [tipo: teste]
atende: D1, D4
arquivos: `hooks/testa-gate-staging-total.sh`
depende de: 1
O que fazer:
- Bloco `== #746 ==` com 746-st1 a 746-st5: do principal, `cd <wt> & git add -A`, `cd <wt> && true & git add -A` e `cd <wt> | cat; git add -A` saem 2; do worktree, `cd <principal> | cat; git add -A` sai 0; no PowerShell, `cd <principal> | Out-Null; git add -A` sai 2.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `    iso.depois(k);`
  para: ``
  bateria: `bash hooks/testa-gate-staging-total.sh`
  fixture: testa-gate-staging-total.sh, caso "746-st1: do principal, cd <worktree> & git add -A barra"
  timeout: 900000
prova-na-base: verde — caso novo. é o caso da #746: no `main` `0944793a`, `cd <worktree> & git add -A` do principal sai 0.
pronto quando: `bash hooks/testa-gate-staging-total.sh` imprime `ok` em 746-st1 a 746-st5 e a linha final `== resultado: <n> ok, 0 falha(s) ==`.

### 3. gate-worktree: as camadas de git e de escrita usam o isolamento [tipo: implementar]
atende: D1, D4
arquivos: `hooks/gate-worktree.cjs`, `hooks/testa-gate-worktree.sh`
depende de: 1, 5
busca:
- repo | grep -n "resolverMovedor(" hooks/gate-worktree.cjs | os três laços próprios; o da linha da rede fica de fora (D4)
- catalogo | pulado: usa o `isoladorDeTrechos` da tarefa 1
desfecho: estender
O que fazer:
- `hooks/gate-worktree.cjs`: o parágrafo do `gate-worktree` na "Forma da peça".
- `hooks/testa-gate-worktree.sh`: bloco `== #746 ==` com 746-wt1 a 746-wt7.
mutacao:
  arquivo: `hooks/gate-worktree.cjs`
  de: `      isoGit.depois(k);`
  para: ``
  bateria: `bash hooks/testa-gate-worktree.sh`
  fixture: testa-gate-worktree.sh, caso "746-wt1: subagente no principal, cd <worktree> & git commit barra (o commit roda no principal)"
  timeout: 1800000
prova-na-base: verde — caso novo. sonda de 2026-12-01 com o gate da `origin/main` extraído por `git archive`: `cd <wt> & git commit -m x` com o subagente no principal sai 0.
pronto quando: `bash hooks/testa-gate-worktree.sh` imprime `ok` em 746-wt1 a 746-wt7 e a linha final `== resultado: <n> ok, 0 falha(s) ==`.

### 4. Destino com barra no fim fica incerto [tipo: implementar]
atende: D2
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 1, 2
busca:
- repo | grep -n "const destino = " hooks/lib/cwd-efetivo.cjs | os ramos de `pushd` e de `cd` que resolvem o destino
- catalogo | pulado: função de uma linha, sem par no repositório
desfecho: construir
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: item 5 da "Forma da peça".
- `hooks/testa-cwd-efetivo.sh`: caso 746e.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `    if (destinoComBarraNoFim(destino, cd[3], ehPowerShell || estado.daFerramentaPowerShell === true)) estado.incerto = true;`
  para: ``
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(746e) destino com barra no fim, no bash, fica incerto; no PowerShell move"
prova-na-base: verde — caso novo. no `main` `0944793a`, `cd M\ ` seguido de quebra de linha dá o segmento seguinte em `M` com `incerto:false`.
pronto quando: `bash hooks/testa-cwd-efetivo.sh` imprime `ok` em 746e e `0 falha(s)` na linha final.

### 5. NBSP no comentário não desliga a retirada de opção [tipo: implementar]
atende: D3
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 4
busca:
- repo | grep -n "brancoDoBash\|function inicioDoComentarioCru" hooks/lib/cwd-efetivo.cjs | o teste e a função que acha o comentário no cru
- catalogo | pulado: reusa `inicioDoComentarioCru`
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: item 6 da "Forma da peça".
- `hooks/testa-cwd-efetivo.sh`: caso 746f.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `    BRANCO_QUE_O_BASH_NAO_CONTA.test(iComentarioCru >= 0 ? segCru.slice(0, iComentarioCru) : segCru);`
  para: `    BRANCO_QUE_O_BASH_NAO_CONTA.test(segCru);`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(746f) NBSP dentro do comentario nao desliga a retirada de opcao"
prova-na-base: verde — caso novo. comentário da #746: `cd -P M # c<NBSP>` dá o cwd de antes com certeza na base.
pronto quando: `bash hooks/testa-cwd-efetivo.sh` imprime `ok` em 746f e `0 falha(s)` na linha final.

### 6. Comentário da recência em testa-bloqueio-fluxo [tipo: docs]
atende: D5
arquivos: `hooks/testa-bloqueio-fluxo.cjs`
depende de: nenhuma
O que fazer:
- O comentário acima de "protheus: gates.json recente de outra branch nao abre o fluxo desta" troca "vale o mtime < 24 h" pela recência pelo git da rodada 21.
mutacao: n/a
  motivo: só troca o texto de um comentário, sem comportamento a inverter
prova: `node hooks/testa-bloqueio-fluxo.cjs`
pronto quando: `grep -n "mtime < 24 h" hooks/testa-bloqueio-fluxo.cjs` não imprime nada, e `node hooks/testa-bloqueio-fluxo.cjs` termina com `falhou: 0`.

### 7. Versão PATCH [tipo: docs]
atende: D6
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `CHANGELOG.md`, `README.md`
depende de: 1, 2, 3, 4, 5, 6
O que fazer:
- Sobe uma casa PATCH a partir da versão da `main` na hora (2.18.1 se o PR #751 já tiver mergeado, senão 2.18.0), nos dois `plugin.json` e no selo do README. A entrada do CHANGELOG diz, do ponto de vista de quem usa, que os gates param de ler `cd` em pipeline, em segundo plano ou com barra no fim como se movesse o shell.
mutacao: n/a
  motivo: troca de número de versão e texto de changelog, sem comportamento a inverter
prova: `node scripts/conferir-versao.cjs`
pronto quando: `node scripts/conferir-versao.cjs` sai 0, e `grep '"version"' .claude-plugin/plugin.json .codex-plugin/plugin.json` mostra a mesma versão nos dois.

### 8. `>|` não é pipeline (revisor, volta 1) [tipo: implementar]
atende: D1
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-staging-total.sh`
depende de: 7
busca:
- repo | grep -n 'c === .|. ? "|" : ";"' hooks/lib/cwd-efetivo.cjs | a classificação do separador
- catalogo | pulado: uma condição a mais na classificação da tarefa 1
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: `|` depois de `>` não é pipeline. Emenda da tarefa 14: o `|` fica no segmento em vez de fechá-lo com `";"`.
- `hooks/testa-cwd-efetivo.sh`: caso 746g (as duas primeiras afirmações). `hooks/testa-gate-staging-total.sh`: 746-st6.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `} else if (leEscape && c === '|' && cmd[i - 1] === '>' && !escapados.has(i - 1)) {`
  para: `} else if (false) {`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(746g) revisor, volta 1: >| nao e pipeline, & depois de grupo separa, cwd com barra normal, ferramentaPowerShell"
prova-na-base: verde — caso novo. Na base `c4bff912` não havia isolamento, e `>|` movia; o defeito é da tarefa 1.
pronto quando: `bash hooks/testa-cwd-efetivo.sh` imprime `ok` em 746g, e `bash hooks/testa-gate-staging-total.sh` imprime `ok` em 746-st6, as duas com `0 falha(s)`.

### 9. Pipeline do PowerShell move na leitura antiga do staging (revisor, volta 1) [tipo: implementar]
atende: D1, D4
arquivos: `hooks/gate-staging-total.cjs`, `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-gate-staging-total.sh`
depende de: 8
busca:
- repo | grep -n "cwdPorSegmento(" hooks/gate-staging-total.cjs | a única chamada
- catalogo | pulado: opção nova de uma função existente
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: `cwdPorSegmento(comando, cwdInicial, ehPowerShellDado, opcoes = {})`; com `opcoes.ferramentaPowerShell`, o pipeline não isola.
- `hooks/gate-staging-total.cjs`: passa `{ ferramentaPowerShell: ev.tool_name === "PowerShell" }`.
- `hooks/testa-gate-staging-total.sh`: 746-st8.
mutacao:
  arquivo: `hooks/gate-staging-total.cjs`
  de: `cwdDoEvento, ehPowerShell, { ferramentaPowerShell: ev.tool_name === "PowerShell" }`
  para: `cwdDoEvento, ehPowerShell, {}`
  bateria: `bash hooks/testa-gate-staging-total.sh`
  fixture: testa-gate-staging-total.sh, caso "746-st8: do principal, Push-Location <worktree> | Out-Null; git add -A passa (PowerShell, as duas leituras)"
  timeout: 900000
prova-na-base: verde — caso novo. Na base `c4bff912` o caso sai 0; o falso positivo é da tarefa 1.
pronto quando: `bash hooks/testa-gate-staging-total.sh` imprime `ok` em 746-st8 e `0 falha(s)` na linha final.

### 10. `&` depois de grupo fecha o grupo (revisor, volta 1, preexistente) [tipo: implementar]
atende: D1
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-staging-total.sh`
depende de: 9
busca:
- repo | grep -n "atual.trim() !== ''" hooks/lib/cwd-efetivo.cjs | a guarda do `&` simples (R18)
- catalogo | pulado: função de uma linha (`fechaGrupo`)
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: o `&` com o segmento vazio separa quando o último segmento é `)` ou `}`, e marca esse segmento com `"&"`. A comparação do pipeline passa por `path.resolve`.
- `hooks/testa-cwd-efetivo.sh`: 746g (grupo, call operator e barra normal). `hooks/testa-gate-staging-total.sh`: 746-st7.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `(atual.trim() !== '' || (!doPowerShell && fechaGrupo(segmentos, cmd, fimDoGrupo, i)))`
  para: `atual.trim() !== ''`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(746g) revisor, volta 1: >| nao e pipeline, & depois de grupo separa, cwd com barra normal, ferramentaPowerShell"
prova-na-base: verde — caso novo. Na base `c4bff912`, `{ true; } & git add -A` do principal sai 0 no staging.
pronto quando: `bash hooks/testa-cwd-efetivo.sh` imprime `ok` em 746g, e `bash hooks/testa-gate-staging-total.sh` imprime `ok` em 746-st7, as duas com `0 falha(s)`.

### 11. O `&` só fecha o grupo colado a ele (revisor, volta 2) [tipo: implementar]
atende: D1
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-staging-total.sh`, `hooks/testa-gate-worktree.sh`
depende de: 10
busca:
- repo | grep -n "function fechaGrupo\|fimDoGrupo" hooks/lib/cwd-efetivo.cjs | a guarda da tarefa 10
- catalogo | pulado: um parâmetro a mais na função da tarefa 10
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: o segmentador guarda a posição do último `)` ou `}` (`fimDoGrupo`); `fechaGrupo` só vale quando entre ele e o `&` há apenas espaço ou tab.
- `hooks/testa-cwd-efetivo.sh`: 746h (call operator). `hooks/testa-gate-staging-total.sh`: 746-st9. `hooks/testa-gate-worktree.sh`: 746-wt8.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `  return fimDoGrupo >= 0 && /^[ \t]*$/.test(cmd.slice(fimDoGrupo + 1, i));`
  para: `  return true;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(746h) revisor, volta 2: call operator depois de grupo, barra no fim no PowerShell, \>| e >& arquivo"
prova-na-base: verde — caso novo. Na base `c4bff912`, `if ($true) { 1 }; & $g add -A` do principal sai 2 no staging; a regressão é da tarefa 10.
pronto quando: `bash hooks/testa-cwd-efetivo.sh` imprime `ok` em 746h e `bash hooks/testa-gate-staging-total.sh` imprime `ok` em 746-st9, as duas com `0 falha(s)`.

### 12. Barra no fim não escapa na leitura antiga vinda do PowerShell (revisor, volta 2) [tipo: implementar]
atende: D2
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/gate-staging-total.cjs`, `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-staging-total.sh`
depende de: 11
busca:
- repo | grep -n "destinoComBarraNoFim(destino" hooks/lib/cwd-efetivo.cjs | os dois ramos da D2
- catalogo | pulado: a opção da tarefa 9, renomeada
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: a opção da tarefa 9 passa a se chamar `ferramentaPowerShell` e vai para o estado (`daFerramentaPowerShell`); os dois ramos da D2 a respeitam.
- `hooks/gate-staging-total.cjs`: passa `{ ferramentaPowerShell: ev.tool_name === "PowerShell" }`.
- `hooks/testa-cwd-efetivo.sh`: 746h (barra no fim na leitura antiga). `hooks/testa-gate-staging-total.sh`: 746-st10.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `destinoComBarraNoFim(destino, cd[3], ehPowerShell || estado.daFerramentaPowerShell === true)`
  para: `destinoComBarraNoFim(destino, cd[3], ehPowerShell)`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(746h) revisor, volta 2: call operator depois de grupo, barra no fim no PowerShell, \>| e >& arquivo"
prova-na-base: verde — caso novo. Na base `c4bff912`, `cd <wt>\; git add -A` na ferramenta PowerShell do principal sai 0; o falso positivo é da tarefa 4.
pronto quando: `bash hooks/testa-cwd-efetivo.sh` imprime `ok` em 746h e `bash hooks/testa-gate-staging-total.sh` imprime `ok` em 746-st10, as duas com `0 falha(s)`.

### 13. `\>|` é pipeline e `>& arquivo` é redirecionamento (revisor, volta 2) [tipo: implementar]
atende: D1
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-staging-total.sh`
depende de: 12
busca:
- repo | grep -n "function semRedirecionamentos" hooks/lib/cwd-efetivo.cjs | o leitor de redirecionamento que não conhecia `>& palavra`
- catalogo | pulado: ajuste de uma regex e de uma condição existentes
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: o `|` depois de `\>` (escapado) é pipeline; `semRedirecionamentos` aceita `>&` sem número e consome a palavra seguinte como destino (preexistente na base).
- `hooks/testa-cwd-efetivo.sh`: 746h (`\>|` e `>& f`, medidos no bash real). `hooks/testa-gate-staging-total.sh`: 746-st11.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `(?:&(?:\d+|-)?)?/.exec(seg.slice(i));`
  para: `(?:&(?:\d+|-))?/.exec(seg.slice(i));`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(746h) revisor, volta 2: call operator depois de grupo, barra no fim no PowerShell, \>| e >& arquivo"
prova-na-base: verde — caso novo. Na base `c4bff912`, do worktree, `cd <principal> >& /dev/null; git add -A` sai 0 no staging.
pronto quando: `bash hooks/testa-cwd-efetivo.sh` imprime `ok` em 746h e `bash hooks/testa-gate-staging-total.sh` imprime `ok` em 746-st11, as duas com `0 falha(s)`.

### 14. O `|` de `>|` fica no segmento, e o escape se conta (revisão de segurança do commit 123a5dfb) [tipo: implementar]
atende: D1
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-staging-total.sh`, `hooks/testa-gate-worktree.sh`
depende de: 13
busca:
- repo | grep -n "escapados\|function semRedirecionamentos" hooks/lib/cwd-efetivo.cjs | o segmentador e o leitor de redirecionamento das tarefas 8 e 13
- catalogo | pulado: um ramo no segmentador, um Set e uma alternativa na regex existentes
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: o segmentador guarda as posições escapadas (`escapados`). O `|` depois de `>` não escapado fica no segmento, e a classificação volta a `c === '|' ? "|" : ";"`. `semRedirecionamentos` aceita `>|` e consome a palavra seguinte como arquivo.
- `hooks/testa-cwd-efetivo.sh`: 746i (medido no bash real). `hooks/testa-gate-staging-total.sh`: 746-st12 e 746-st13. `hooks/testa-gate-worktree.sh`: 746-wt9 e 746-wt10.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `&& !escapados.has(i - 1)) {`
  para: `&& true) {`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(746i) revisao de seguranca: o | de >| nao separa, e a palavra seguinte e o arquivo"
prova-na-base: verde — caso novo. Na base `c4bff912` não havia isolamento. No HEAD `123a5dfb`, do principal, `echo a >| cd <wt>; git add -A` sai 0 no staging.
pronto quando: `bash hooks/testa-cwd-efetivo.sh` imprime `ok` em 746i, `bash hooks/testa-gate-staging-total.sh` imprime `ok` em 746-st12 e 746-st13, e `bash hooks/testa-gate-worktree.sh` imprime `ok` em 746-wt9 e 746-wt10, as três com `0 falha(s)`.

### 15. A leitura antiga continua cortando em `>|` (propriedade D4 da bateria do staging) [tipo: implementar]
atende: D4
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-gate-staging-total.sh`
depende de: 14
busca:
- repo | grep -n "propriedade base barra" hooks/testa-gate-staging-total.sh | a invariante "o que a base e9d2b14e barra, o head barra"
- catalogo | pulado: uma condição no ramo da tarefa 14
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: o ramo do `>|` da tarefa 14 só vale na leitura nova (`leEscape`). Na leitura antiga, o `|` de `>|` volta a cortar com `";"`, como em `123a5dfb`, e `>|git add echo -A` barra como na base.
- `hooks/testa-gate-staging-total.sh`: 746-st14.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `} else if (leEscape && c === '|' && cmd[i - 1] === '>'`
  para: `} else if (c === '|' && cmd[i - 1] === '>'`
  bateria: `bash hooks/testa-gate-staging-total.sh`
  fixture: testa-gate-staging-total.sh, caso "746-st14: >|git add echo -A barra (a leitura antiga corta em >|, como a base; D4)"
  timeout: 900000
prova-na-base: verde — caso novo. Na base `c4bff912` o caso sai 2; no commit `5cafc73f` (tarefa 14 sem o guard) sai 0, e a propriedade D4 reprovou.
pronto quando: `bash hooks/testa-gate-staging-total.sh` imprime `ok` em 746-st14 e em `D4: base barra => head barra`, e `0 falha(s)` na linha final.

### 16. No PowerShell o `&` depois de `}` é sempre o call operator (revisor, volta 3) [tipo: implementar]
atende: D1
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/gate-staging-total.cjs`, `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-staging-total.sh`, `hooks/testa-gate-worktree.sh`
depende de: 15
busca:
- repo | grep -n "fechaGrupo(segmentos" hooks/lib/cwd-efetivo.cjs | a guarda das tarefas 10 e 11
- catalogo | pulado: uma condição a mais na guarda existente e um parâmetro repassado
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: `segmentosComAspas` calcula `doPowerShell`, que vale com o dialeto PowerShell ou com `opcoes.ferramentaPowerShell`. Quando ele vale, o segmentador não consulta `fechaGrupo`. `cwdPorSegmento` repassa `ferramentaPowerShell` ao segmentador.
- `hooks/gate-staging-total.cjs`: `segmentos` aceita opções, e `main` passa `{ ferramentaPowerShell }` para o corte bater com o de `cwdPorSegmento`.
- `hooks/testa-cwd-efetivo.sh`: 746j. `hooks/testa-gate-staging-total.sh`: 746-st15 e 746-st16. `hooks/testa-gate-worktree.sh`: 746-wt11.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `(!doPowerShell && fechaGrupo(`
  para: `(true && fechaGrupo(`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(746j) revisor, volta 3: & depois de } no PowerShell e a pilha de pushd no isolador"
prova-na-base: verde — caso novo. Do principal, `if ($true) { 1 } & $g add -A` sai 2 no staging na base `c4bff912` e 0 no HEAD `9dc09016`.
pronto quando: as três baterias abaixo imprimem `ok` nos casos novos e terminam com `0 falha(s)`:
- `bash hooks/testa-cwd-efetivo.sh`: 746j;
- `bash hooks/testa-gate-staging-total.sh`: 746-st15 e 746-st16;
- `bash hooks/testa-gate-worktree.sh`: 746-wt11.

### 17. O `gate-fechar-issue` passa a ferramenta à lib (revisor, volta 3) [tipo: implementar]
atende: D1, D2
arquivos: `hooks/gate-fechar-issue.cjs`, `hooks/testa-gate-fechar-issue.sh`, `hooks/testa-gate-staging-total.sh`
depende de: 16
busca:
- repo | grep -n "cwdPorSegmento(comando, cwdDoEvento" hooks/gate-fechar-issue.cjs | a chamada sem dialeto
- catalogo | pulado: a mesma opção que o staging já passa (tarefa 12)
desfecho: estender
O que fazer:
- `hooks/gate-fechar-issue.cjs`: na ferramenta PowerShell, `main` chama `cwdPorSegmento(comando, cwdDoEvento, false, { ferramentaPowerShell: true })`. No Bash, a chamada segue sem dialeto, e o `cd` de pipeline fica incerto: com `shopt -s lastpipe`, o último elemento move de verdade (revisão de segurança do commit `0d0e8f2b`). A leitura continua sendo a antiga (`comLeituraAntiga`), a mesma do segmentador próprio do gate.
- `hooks/testa-gate-fechar-issue.sh`:
  - 746-fi1 e 746-fi2: no PowerShell, `Set-Location B | Out-Null` e `Push-Location B | Out-Null` leem o corpo de B;
  - 746-fi3 e 746-fi4: no Bash, `cd B | cat` e `shopt -s lastpipe; echo | cd B` deixam o cwd incerto e barram.
- `hooks/testa-gate-staging-total.sh`: 746-st17, em que `(cd <worktree>) & git add -A` do principal no PowerShell barra. O `cd` em grupo fica incerto, e no pwsh 7 o `&` põe o grupo em segundo plano.
mutacao:
  arquivo: `hooks/gate-fechar-issue.cjs`
  de: `cwdPorSegmento(comando, cwdDoEvento, false, { ferramentaPowerShell: true })`
  para: `cwdPorSegmento(comando, cwdDoEvento)`
  bateria: `bash hooks/testa-gate-fechar-issue.sh`
  fixture: testa-gate-fechar-issue.sh, caso "746-fi1"
  timeout: 1200000
prova-na-base: verde — caso novo. No PowerShell, com o corpo inocente no principal, `Set-Location <principal> | Out-Null` seguido da criação de PR com `--body-file corpo.txt` relativo sai 0 na base `c4bff912` e 2 no HEAD `9dc09016` (cwd incerto).
pronto quando: `bash hooks/testa-gate-fechar-issue.sh` imprime `ok` em 746-fi1 a 746-fi4 e `bash hooks/testa-gate-staging-total.sh` imprime `ok` em 746-st17, as duas com `0 falha(s)` na linha final.

### 18. A pilha de `pushd` se desfaz por diário, não por cópia (revisor, volta 3) [tipo: implementar]
atende: D1
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 17
busca:
- repo | grep -n "pilhaPushd" hooks/lib/cwd-efetivo.cjs hooks/gate-worktree.cjs | os dois pontos que mexem na pilha e o isolador
- catalogo | pulado: troca da cópia pelo diário dentro do isolador existente
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`:
  - o `resolverMovedor` registra no `estado.diarioPilha`, quando o diário existe, cada push (como `null`) e cada pop (como o valor tirado);
  - o `isoladorDeTrechos` cria o diário, guarda só a marca e desfaz o que veio depois dela;
  - `moveu` vale quando o diário passou da marca ou quando o cwd mudou. O `path.resolve` só roda se o texto do cwd for diferente.
- `hooks/testa-cwd-efetivo.sh`: 746j, que confere que o push e o pop feitos dentro do pipeline se desfazem no cwd e na pilha.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `      if (estado.diarioPilha) estado.diarioPilha.push(estado.atual);`
  para: `      ;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(746j) revisor, volta 3: & depois de } no PowerShell e a pilha de pushd no isolador"
prova-na-base: verde — caso novo. A base `c4bff912` não tinha isolador. No HEAD `9dc09016`, 6.000 `pushd` seguidos de 6.000 pipes levam 83 s; na base, 1,9 s.
pronto quando: `bash hooks/testa-cwd-efetivo.sh` imprime `ok` em 746j e `0 falha(s)`.

### 19. Revisor e tester sem janela e sem carga em paralelo [tipo: docs]
atende: D7
arquivos: `agents/revisor.md`, `agents/tester.md`, `CHANGELOG.md`
depende de: 18
O que fazer:
- `agents/revisor.md`: item (e4) depois do (e3). Harness próprio passa `windowsHide: true` em todo `spawnSync`, `execFileSync`, `spawn` e `exec`, e bateria longa ou lote de casos roda um por vez, citando o incidente de 2026-12-01.
- `agents/tester.md`: o mesmo parágrafo, depois do de pasta pessoal desviada.
- `CHANGELOG.md`: um item na 2.18.2.
mutacao: n/a
  motivo: texto de instrução de agente, sem comportamento de código a inverter
prova: `grep -n "windowsHide: true" agents/revisor.md agents/tester.md`
pronto quando: `grep -c "windowsHide: true" agents/revisor.md agents/tester.md` imprime 1 nos dois. `bash scripts/testa-agentes-folha.sh`, `bash scripts/testa-agentes-effort.sh`, `bash scripts/testa-perfil.sh`, `bash scripts/testa-orcamento.sh` e `node hooks/testa-portaria-nucleo.cjs` terminam com exit 0.

### 20. Só a barra ímpar do fim deixa o destino incerto (revisor, 4ª volta) [tipo: implementar]
atende: D2
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-staging-total.sh`, `hooks/testa-gate-worktree.sh`
depende de: 19
busca:
- repo | grep -n "function destinoComBarraNoFim" hooks/lib/cwd-efetivo.cjs | o teste da D2
- catalogo | pulado: troca do `endsWith` pela contagem das barras do fim, na mesma função
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: `destinoComBarraNoFim` conta as barras do fim e só marca incerto quando a contagem é ímpar. Com número par, como em `cd M\\ `, a última barra é literal, o bash vai para `M\` e o destino resolve normalmente. Base `c4bff912`: do worktree, `cd <principal>\\ ; git add -A` sai 2; no HEAD `ff1703df`, sai 0.
- `hooks/testa-cwd-efetivo.sh`: 746e cobre a barra dupla (move) e a tripla (incerto). `hooks/testa-gate-staging-total.sh`: 746-st18, e o harness da propriedade D4 passa `windowsHide: true` no `spawnSync`. `hooks/testa-gate-worktree.sh`: 746-wt12.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `  return barras % 2 === 1;`
  para: `  return barras > 0;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(746e) destino com barra no fim, no bash, fica incerto; no PowerShell move"
prova-na-base: verde — caso novo. Do worktree, `cd <principal>\\ ; git add -A` sai 2 no staging na base `c4bff912` e 0 no HEAD `ff1703df`.
pronto quando: `bash hooks/testa-cwd-efetivo.sh` imprime `ok` em 746e, `bash hooks/testa-gate-staging-total.sh` imprime `ok` em 746-st18 e `bash hooks/testa-gate-worktree.sh` imprime `ok` em 746-wt12, as três com `0 falha(s)`.
