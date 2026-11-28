# Plano: Rodada 20 — `cd` e `pushd` com opção no `cwd-efetivo` (#743)

Design: docs/rainforest/design/2026-11-28-zerar-issues-20.md

## O que não pode quebrar

- Todo caso existente de `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-worktree.sh`, `hooks/testa-gate-staging-total.sh`, `hooks/testa-gate-mensagem-commit.sh`, `hooks/testa-gate-fechar-issue.sh`, `hooks/testa-gate-subagente-sem-gh.cjs` e `hooks/testa-gate-publicacao-destino.sh` mantém o exit esperado. Nenhum caso é apagado.
- A propriedade D4 da rodada 18 (seção "D4: propriedade" de `hooks/testa-gate-staging-total.sh`) segue com `violacoes 0`: o gerador dela não tem `cd` nem `pushd`.
- Movedor sem opção (`cd M`, `pushd M`, `Set-Location -Path M`, `cd M #c`) dá o mesmo mapa de hoje: as seis regex de movedor não mudam.
- `cd -P` sem destino segue com destino `-P` e incerto, como hoje.

## Forma da peça (vale para as tarefas 1 a 3)

Em `hooks/lib/cwd-efetivo.cjs`, uma função nova `semOpcoesDoMovedor(seg, ehPowerShell)` que devolve `{ seg, incerto }`:
- Só age quando a primeira palavra de `seg` é `cd`, `pushd`, `Set-Location`, `sl`, `chdir` ou `Push-Location` (as quatro últimas sem diferenciar caixa), seguida de uma ou mais palavras que começam com `-` e, depois delas, de mais texto (o destino). Sem isso, devolve `{ seg, incerto: false }` sem mexer.
- Tira as palavras de opção e devolve o segmento como `<nome> <resto>`. `--` encerra as opções e sai junto.
- Regras de cada palavra de opção (fora o `--`):
  - nome PowerShell (`Set-Location`, `sl`, `chdir`, `Push-Location`) ou `ehPowerShell` verdadeiro: a palavra `-<n>` ou `-<n>:<valor>` vale quando `ehParametroDeCaminho(n.toLowerCase())`; com `:<valor>`, o valor passa a ser o destino;
  - bash, `cd`: vale quando casa `OPCAO_CD_BASH`;
  - bash, `pushd`: nenhuma vale (só o `--`);
  - palavra que não vale: sai do segmento do mesmo jeito, e `incerto` fica verdadeiro.
- As duas constantes ficam no módulo, cada uma em uma linha: `const OPCAO_CD_BASH = /^-[LPe]+$/;` e `const ehParametroDeCaminho = (n) => (n.length >= 1 && "literalpath".startsWith(n)) || (n.length >= 3 && "path".startsWith(n));`.
- Em `resolverMovedor`, a linha `const segMovedor = normalizado.seg;` vira duas: `const op = semOpcoesDoMovedor(normalizado.seg, ehPowerShell);` e `const segMovedor = op.seg;`. Logo depois da linha `if (contemSubshellOuGrupo(segSemComentario)) estado.incerto = true;` entra `if (op.incerto) estado.incerto = true;`.
- Nenhum caso de teste afirma sobre o texto do fonte: só sobre o mapa de `cwdPorSegmento` e o exit dos gates.

## Tarefas

### 1. Opção de `cd`/`pushd` no bash seguida com certeza [tipo: implementar]
atende: D1
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: nenhuma
busca:
- repo | grep -n "const segMovedor = normalizado.seg" hooks/lib/cwd-efetivo.cjs | ponto único em que o segmento normalizado chega às seis regex; a função nova entra antes dele
- repo | grep -n "^const \(CD\|PUSHD\|SET_LOCATION\|PUSH_LOCATION\) =" hooks/lib/cwd-efetivo.cjs | as regex aceitam só `--` (e só no `CD`); ficam intactas, a opção sai antes
- catalogo | pulado: `semPrefixoSintaticoDeBuiltin` e `semRedirecionamentos` tiram o que vem ANTES do nome; nenhuma peça tira o que vem depois dele
desfecho: construir
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: `semOpcoesDoMovedor`, `OPCAO_CD_BASH` e `ehParametroDeCaminho` na forma acima; a chamada em `resolverMovedor`.
- `hooks/testa-cwd-efetivo.sh`: caso "(743a) cd e pushd com opcao aceita pelo bash dao o mapa de sem opcao, nas duas leituras". Para cada forma `cd -P`, `cd -L`, `cd -e`, `cd -LP`, `cd -Pe`, `cd -P -L`, `cd -P --` e `pushd --`, `cwdPorSegmento("<forma> <M>\ntouch f", <W>, false)` dá ao segundo segmento o mesmo `cwd` e `incerto` de `cd <M>` (ou `pushd <M>`), com `<M>` e `<W>` diretórios que existem; também na leitura antiga (`comLeituraAntiga`, como no caso 736x).
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `const OPCAO_CD_BASH = /^-[LPe]+$/;`
  para: `const OPCAO_CD_BASH = /^$/;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743a) cd e pushd com opcao aceita pelo bash dao o mapa de sem opcao, nas duas leituras"
prova-na-base: verde — caso novo; no `main` `41165e1e`, `cwdPorSegmento("cd -P <M>\ntouch f", <W>, false)` dá ao `touch` o cwd `<W>` sem incerto (sonda `sonda-cwd.cjs` de 2026-11-28, tabela do design)
pronto quando: com o comando `cd -P <M>` + quebra + `touch f` que um subagente manda pela ferramenta Bash, o mapa de cwd do `touch` é `<M>` sem incerto, igual ao de `cd <M>` — provado por `bash hooks/testa-cwd-efetivo.sh` imprimindo `ok` no caso (743a) e terminando com 0 falhas.

### 2. Opção que o shell não segue igual vira movedor incerto [tipo: implementar]
atende: D2
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 1
busca:
- repo | grep -n "if (!fs.existsSync(alvo)) estado.incerto = true;" hooks/lib/cwd-efetivo.cjs | precedente: destino resolvido e incerto quando não dá para ter certeza; a opção duvidosa segue o mesmo padrão
- catalogo | pulado: uma linha sobre o `op.incerto` da tarefa 1
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: a linha `if (op.incerto) estado.incerto = true;` da forma acima, se a tarefa 1 não a trouxe.
- `hooks/testa-cwd-efetivo.sh`: caso "(743b) opcao que o shell nao segue igual da o destino com incerto". Bash (`ehPowerShell` falso): `cd -@ <M>`, `cd -x <M>`, `pushd -n <M>`, `pushd -P <M>`. PowerShell (`ehPowerShell` verdadeiro): `cd -P <M>`, `cd -Pa <M>`, `cd -e <M>`, `Set-Location -PassThru <M>`. Em todas, o segundo segmento de `"<forma>\ntouch f"` tem `incerto: true`; nenhuma dá `<W>` com `incerto: false`.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `  if (op.incerto) estado.incerto = true;`
  para: `  if (false) estado.incerto = true;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743b) opcao que o shell nao segue igual da o destino com incerto"
prova-na-base: verde — caso novo; no `main` `41165e1e`, `cd -@ <M>`, `pushd -n <M>` e `cd -Pa <M>` dão ao `touch` o cwd `<W>` sem incerto (sonda `sonda-cwd.cjs` de 2026-11-28)
pronto quando: com `pushd -n <M>` + quebra + `touch f` (o shell empilha sem mover) e `cd -P <M>` pela ferramenta PowerShell (o PowerShell recusa o parâmetro ambíguo), o mapa do `touch` sai incerto, nunca `<W>` com certeza — provado por `bash hooks/testa-cwd-efetivo.sh` imprimindo `ok` no caso (743b) e terminando com 0 falhas.

### 3. Parâmetro de caminho do PowerShell abreviado e `--` [tipo: implementar]
atende: D1, D2
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 2
busca:
- repo | grep -n "const SET_LOCATION =" hooks/lib/cwd-efetivo.cjs | aceita `-Path`/`-LiteralPath` por extenso; abreviação e `--` não casam, e o `cd -LiteralPath` (alias) também não
- catalogo | pulado: a regra mora em `ehParametroDeCaminho`, da forma da tarefa 1
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: confirmar que `semOpcoesDoMovedor` aplica `ehParametroDeCaminho` com `ehPowerShell` verdadeiro e nos nomes PowerShell, inclusive `-<n>:<valor>`.
- `hooks/testa-cwd-efetivo.sh`: caso "(743c) PowerShell: prefixo de -LiteralPath ou -Path e -- movem como sem opcao". Com `ehPowerShell` verdadeiro: `cd -L <M>`, `cd -Li <M>`, `cd -LiteralPath <M>`, `cd -Pat <M>`, `cd -Path <M>`, `cd -- <M>`, `cd -L:<M>`, `pushd -- <M>`, `Set-Location -L <M>`, `Push-Location -Li <M>` dão o mapa de `cd <M>` (ou `pushd <M>`), sem incerto.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `const ehParametroDeCaminho = (n) => (n.length >= 1 && "literalpath".startsWith(n)) || (n.length >= 3 && "path".startsWith(n));`
  para: `const ehParametroDeCaminho = (n) => false;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743c) PowerShell: prefixo de -LiteralPath ou -Path e -- movem como sem opcao"
prova-na-base: verde — caso novo; no `main` `41165e1e`, com `ehPowerShell` verdadeiro, `cd -L <M>` e `cd -Pat <M>` dão ao `touch` o cwd `<W>` sem incerto, e o PowerShell 5.1 real move para `<M>` nos dois (`medir.ps1`, 2026-11-28)
pronto quando: com `cd -L <M>` + quebra + `New-Item f` mandado pela ferramenta PowerShell (o PowerShell lê `-L` como `-LiteralPath` e move), o mapa do `New-Item` é `<M>` sem incerto — provado por `bash hooks/testa-cwd-efetivo.sh` imprimindo `ok` no caso (743c) e terminando com 0 falhas.

### 4. Gate de worktree barra a escrita depois de `cd -P <principal>` [tipo: implementar]
atende: D1, D2
arquivos: `hooks/testa-gate-worktree.sh`
depende de: 3
busca:
- repo | grep -n 'gate "subagente roda git stash no principal' hooks/testa-gate-worktree.sh | helper `gate` + `pj agent_id ...` com `$R` (principal) e `$WT` (worktree); reuso
desfecho: estender
O que fazer:
- `hooks/testa-gate-worktree.sh`, seção "#743: cd/pushd com opcao": subagente com cwd `$WT`, ferramenta Bash: `cd -P $R && touch f` (743-wt1), `cd -L -- $R && touch f` (743-wt2) e `pushd -- $R && touch f` (743-wt3) saem 2; `cd -@ $R && touch f` (743-wt4, incerto) sai 2; controle `cd -P $WT && touch f` com cwd `$WT` (743-wt5) sai 0. Ferramenta PowerShell, cwd `$WT`: `cd -L $R; New-Item f` (743-wt6) sai 2.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `  const op = semOpcoesDoMovedor(normalizado.seg, ehPowerShell);`
  para: `  const op = { seg: normalizado.seg, incerto: false };`
  bateria: `bash hooks/testa-gate-worktree.sh`
  fixture: testa-gate-worktree.sh, caso "743-wt1"
  timeout: `1200000`
prova-na-base: verde — caso novo; evidência da #743 (lib na base `b76d80f8`) e sonda de 2026-11-28 no `main` `41165e1e`: o mapa de `cd -P <principal>\ntouch f` a partir do worktree dá o worktree sem incerto, que o gate julga como escrita no worktree
pronto quando: com o payload `PreToolUse` que o harness manda para um subagente (`agent_id` presente, cwd no worktree) e o comando `cd -P <principal> && touch f`, o `gate-worktree` sai 2 — provado por `bash hooks/testa-gate-worktree.sh` imprimindo `ok` em 743-wt1 a 743-wt6 e terminando com 0 falhas.

### 5. Gate de staging segue `cd -P`, e o tempo da bateria medido [tipo: implementar]
atende: D1, D3
arquivos: `hooks/testa-gate-staging-total.sh`
depende de: 3
busca:
- repo | grep -n "736-cd1" hooks/testa-gate-staging-total.sh | helper `bml` (payload multilinha) com `$R` e o worktree linkado; reuso
desfecho: estender
O que fazer:
- `hooks/testa-gate-staging-total.sh`, seção "#743": do worktree, `cd -P $R && git add -A` (743-st1) e `pushd -- $R && git add -A` (743-st2) saem 2; do principal, `cd -P <worktree> && git add -A` (743-st3) sai 0, como `cd <worktree> && git add -A` (mão dupla da D1); pela ferramenta PowerShell, do worktree, `cd -L $R; git add -A` (743-st4) sai 2.
- D3: medir o tempo de `bash hooks/testa-gate-staging-total.sh` inteiro, sem mutação e com a mutação abaixo aplicada à mão numa cópia descartável, e colar os dois números (segundos) no relatório. A integração grava os dois no estado (`executar`, campo `tempo_staging`).
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `  const op = semOpcoesDoMovedor(normalizado.seg, ehPowerShell);`
  para: `  const op = { seg: normalizado.seg, incerto: false };`
  bateria: `bash hooks/testa-gate-staging-total.sh`
  fixture: testa-gate-staging-total.sh, caso "743-st1"
  timeout: `1200000`
prova-na-base: verde — caso novo; no `main` `41165e1e` o mapa de `cd -P <principal>` a partir do worktree dá o worktree sem incerto, e o staging julga o `git add -A` no worktree (mesma sonda da tarefa 1)
pronto quando: com o payload `PreToolUse` da ferramenta Bash, cwd no worktree, e o comando `cd -P <principal> && git add -A`, o `gate-staging-total` sai 2 — provado por `bash hooks/testa-gate-staging-total.sh` imprimindo `ok` em 743-st1 a 743-st4, a linha `propriedade: ... violacoes 0` e 0 falhas.

### 6. Versão 2.17.6 [tipo: docs]
atende: D4
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `CHANGELOG.md`, `README.md`
depende de: 4, 5
O que fazer:
- Versão 2.17.6 nos dois `plugin.json` e no selo do `README.md`.
- Entrada 2.17.6 no `CHANGELOG.md`: os gates seguem `cd -P`, `cd -L`, `cd -e`, `pushd --` e, no PowerShell, `-L`/`-Li`/`-Pat` abreviados e `--` (mão dupla: do principal, `cd -P <worktree> && git add -A` passa a passar); opção que o shell não segue igual deixa o diretório incerto; limite conhecido dos gates sem dialeto pela ferramenta PowerShell (`cd -P B`).
mutacao: n/a
  motivo: troca de número de versão e texto de changelog, sem comportamento a inverter
prova: `grep -q '"version": "2.17.6"' .claude-plugin/plugin.json`
pronto quando: com os manifestos que o cache lê para instalar, provado por `grep -c '"version": "2.17.6"' .claude-plugin/plugin.json .codex-plugin/plugin.json` imprimindo 1 em cada, e `grep -c '^## 2.17.6' CHANGELOG.md` imprimindo 1.
