# Plano: Rodada 20 — `cd` e `pushd` com opção no `cwd-efetivo` (#743)

Design: docs/rainforest/design/2026-11-28-zerar-issues-20.md

## O que não pode quebrar

- Todo caso existente de `hooks/testa-cwd-efetivo.sh`, `hooks/testa-gate-worktree.sh`, `hooks/testa-gate-staging-total.sh`, `hooks/testa-gate-mensagem-commit.sh`, `hooks/testa-gate-fechar-issue.sh`, `hooks/testa-gate-subagente-sem-gh.cjs` e `hooks/testa-gate-publicacao-destino.sh` mantém o exit esperado. Nenhum caso é apagado.
- A propriedade D4 da rodada 18 (seção "D4: propriedade" de `hooks/testa-gate-staging-total.sh`) segue com `violacoes 0`: o gerador dela não tem `cd` nem `pushd`.
- Movedor sem opção (`cd M`, `pushd M`, `Set-Location -Path M`, `cd M #c`) dá o mesmo mapa de hoje: as seis regex de movedor não mudam.
- `cd -P` e `cd -P --` sem destino seguem como hoje (o segmento volta intacto da função nova).

## Forma da peça (a tarefa 1 escreve a peça inteira; as tarefas 2 e 3 só acrescentam teste)

Em `hooks/lib/cwd-efetivo.cjs`, uma função nova `semOpcoesDoMovedor(seg, ehPowerShell)` que devolve `{ seg, incerto }`:

1. **Nome.** Casa o início de `seg` com `^(\s*)(cd|pushd|Set-Location|sl|chdir|Push-Location)(\s+)`. `Set-Location`, `sl`, `chdir` e `Push-Location` sem diferenciar caixa sempre; `cd` e `pushd` sem diferenciar caixa só com `ehPowerShell` verdadeiro. Sem casar, devolve `{ seg, incerto: false }`.
2. **Palavras de opção.** Do texto depois do nome, tira palavras separadas por espaço em branco, uma de cada vez, enquanto a próxima palavra começar com `-`. Só essas palavras iniciais são separadas; o resto do texto fica como está (aspas, espaços e comentário dentro dele não são tocados). `--` encerra: sai junto e nada depois dele é lido como opção.
3. **Dialeto da opção.** Regras PowerShell quando o nome é `Set-Location`, `sl`, `chdir` ou `Push-Location`, ou quando `ehPowerShell` é verdadeiro; regras bash nos outros casos (`cd`/`pushd` com `ehPowerShell` falso).
4. **Cada palavra de opção (fora o `--`):**
   - PowerShell: a palavra é `-<n>` ou `-<n>:<valor>`, dividida na **primeira** `:` depois do `-`. Vale quando `ehParametroDeCaminho(n.toLowerCase())`. Com `:<valor>` não vazio, o valor (cru, com as aspas que tiver) passa a ser o destino e encerra as opções.
   - bash, `cd`: vale quando casa `OPCAO_CD_BASH`.
   - bash, `pushd`: nenhuma vale.
   - palavra que não vale: sai do segmento do mesmo jeito, e `incerto` fica verdadeiro.
5. **Destino.** O destino é o valor de `-<n>:<valor>`, se houve; senão, o resto do texto depois das opções. **Sem destino (resto vazio), devolve o `seg` original intacto e `incerto: false`** — vale para `cd -P`, `cd -P --` e `pushd --`.
6. **Saída.** `{ seg: <espaços iniciais> + <nome> + " " + <destino>, incerto }`.
7. **Constantes**, cada uma numa linha só, no nível do módulo: `const OPCAO_CD_BASH = /^-[LPe]+$/;` e `const ehParametroDeCaminho = (n) => (n.length >= 1 && "literalpath".startsWith(n)) || (n.length >= 3 && "path".startsWith(n));`.
8. **Chamada.** Em `resolverMovedor`, a linha `const segMovedor = normalizado.seg;` vira duas: `const op = semOpcoesDoMovedor(normalizado.seg, ehPowerShell);` e `const segMovedor = op.seg;`. Logo depois da linha `if (contemSubshellOuGrupo(segSemComentario)) estado.incerto = true;` entra a linha `  if (op.incerto) estado.incerto = true;` (dois espaços de recuo).

Nenhum caso de teste afirma sobre o texto do fonte: só sobre o mapa de `cwdPorSegmento` e o exit dos gates.

**Convenção dos testes em `hooks/testa-cwd-efetivo.sh`** (as tarefas 1 a 3): `<W>` é `testDir` e `<M>` é `testA`, que já existem no arquivo. Use os helpers `mapa(cmd, ps)` e `igual(a, b, msg)` definidos no bloco do caso (736x) (linhas 724-725), copiando-os para o bloco novo se ficarem fora do escopo. O comando se monta como no (736x): ``mapa(`cd -P '${testA}'\nx`)``, com o destino entre aspas simples, e se compara com ``mapa(`cd '${testA}'\nx`)`` no mesmo dialeto. Leitura antiga: `comLeituraAntiga(() => mapa(...))`, como no (736x).

## Tarefas

### 1. Função `semOpcoesDoMovedor` e opção de `cd`/`pushd` no bash seguida com certeza [tipo: implementar]
atende: D1, D2
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: nenhuma
busca:
- repo | grep -n "const segMovedor = normalizado.seg" hooks/lib/cwd-efetivo.cjs | ponto único em que o segmento normalizado chega às seis regex; a função nova entra antes dele
- repo | grep -n "^const \(CD\|PUSHD\|SET_LOCATION\|PUSH_LOCATION\) =" hooks/lib/cwd-efetivo.cjs | as regex aceitam só `--` (e só no `CD`); ficam intactas, a opção sai antes
- catalogo | pulado: `semPrefixoSintaticoDeBuiltin` e `semRedirecionamentos` tiram o que vem ANTES do nome; nenhuma peça tira o que vem depois dele
desfecho: construir
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: a peça inteira da "Forma da peça" (itens 1 a 8), incluindo as regras PowerShell e a linha `if (op.incerto) ...`.
- `hooks/testa-cwd-efetivo.sh`: caso "(743a) cd e pushd com opcao aceita pelo bash dao o mapa de sem opcao, nas duas leituras". Com `ps` falso, para cada forma `cd -P`, `cd -L`, `cd -e`, `cd -LP`, `cd -Pe`, `cd -P -L` e `cd -P --`, ``igual(mapa(`<forma> '${testA}'\nx`), mapa(`cd '${testA}'\nx`), "<forma>")``; e ``igual(mapa(`pushd -- '${testA}'\nx`), mapa(`pushd '${testA}'\nx`), "pushd --")``. O mesmo dentro de `comLeituraAntiga`. Mais um `eq(mapa(`cd -P '${testA}'\nx`)[1][0], testA, "o x roda em A")`.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `const OPCAO_CD_BASH = /^-[LPe]+$/;`
  para: `const OPCAO_CD_BASH = /^$/;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743a) cd e pushd com opcao aceita pelo bash dao o mapa de sem opcao, nas duas leituras"
prova-na-base: verde — caso novo; no `main` `41165e1e`, `cwdPorSegmento("cd -P <M>\ntouch f", <W>, false)` dá ao `touch` o cwd `<W>` sem incerto (sonda `sonda-cwd.cjs` de 2026-11-28, tabela do design)
pronto quando: com o comando `cd -P <M>` + quebra + `touch f` que um subagente manda pela ferramenta Bash, o mapa de cwd do `touch` é `<M>` sem incerto, igual ao de `cd <M>` — provado por `bash hooks/testa-cwd-efetivo.sh` imprimindo `ok` no caso (743a) e terminando com 0 falhas.

### 2. Casos: opção que o shell não segue igual vira movedor incerto [tipo: teste]
atende: D2
arquivos: `hooks/testa-cwd-efetivo.sh`, `hooks/lib/cwd-efetivo.cjs`
depende de: 1
O que fazer:
- Só acrescenta teste e roda a mutação. Se o caso falhar, a correção vai na função da tarefa 1, nesta mesma tarefa, sem mudar a "Forma da peça".
- `hooks/testa-cwd-efetivo.sh`: caso "(743b) opcao que o shell nao segue igual da o destino com incerto". Com `ps` falso: `cd -@`, `cd -x`, `pushd -n`, `pushd -P`. Com `ps` verdadeiro: `cd -P`, `cd -Pa`, `cd -e`, `Set-Location -PassThru`. Para cada forma, ``eq(mapa(`<forma> '${testA}'\nx`, <ps>)[1][1], true, "<forma>")`` (o segundo segmento é incerto).
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `  if (op.incerto) estado.incerto = true;`
  para: `  if (false) estado.incerto = true;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743b) opcao que o shell nao segue igual da o destino com incerto"
prova-na-base: verde — caso novo; no `main` `41165e1e`, `cd -@ <M>`, `pushd -n <M>` e `cd -Pa <M>` dão ao `touch` o cwd `<W>` sem incerto (sonda `sonda-cwd.cjs` de 2026-11-28)
pronto quando: com `pushd -n <M>` + quebra + `touch f` (o shell empilha sem mover) e `cd -P <M>` pela ferramenta PowerShell (o PowerShell recusa o parâmetro ambíguo), o mapa do `touch` sai incerto, nunca `<W>` com certeza — provado por `bash hooks/testa-cwd-efetivo.sh` imprimindo `ok` no caso (743b) e terminando com 0 falhas.

### 3. Casos: parâmetro de caminho do PowerShell abreviado e `--` [tipo: teste]
atende: D1
arquivos: `hooks/testa-cwd-efetivo.sh`, `hooks/lib/cwd-efetivo.cjs`
depende de: 2
O que fazer:
- Só acrescenta teste e roda a mutação. Se o caso falhar, a correção vai na função da tarefa 1, nesta mesma tarefa.
- `hooks/testa-cwd-efetivo.sh`: caso "(743c) PowerShell: prefixo de -LiteralPath ou -Path e -- movem como sem opcao". Com `ps` verdadeiro, para cada forma `cd -L`, `cd -Li`, `cd -LiteralPath`, `cd -Pat`, `cd -Path`, `cd --`, `Set-Location -L`: ``igual(mapa(`<forma> '${testA}'\nx`, true), mapa(`cd '${testA}'\nx`, true), "<forma>")``. Também ``igual(mapa(`cd -L:'${testA}'\nx`, true), mapa(`cd '${testA}'\nx`, true), "-L:valor")`` e, para `pushd -- ` e `Push-Location -Li `, a comparação com ``mapa(`pushd '${testA}'\nx`, true)``.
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
- repo | grep -n "^bp()" hooks/testa-gate-worktree.sh | `bp "<cmd>" "<cwd>"` monta payload de subagente pela ferramenta PowerShell; `b "<cmd>" "<cwd>"` (linha 537) pela ferramenta Bash; reuso dos dois
desfecho: estender
O que fazer:
- `hooks/testa-gate-worktree.sh`: seção nova `echo "== #743: cd/pushd com opcao =="`, logo antes do bloco final que imprime o placar (depois da definição de `bp`, para os dois helpers existirem). `$R` é o principal e `$WT` o worktree. Casos, todos com cwd `$WT`:
  - `gate "743-wt1: subagente, cd -P <principal> && touch f barra" 2 "$(b "cd -P $R && touch f" "$WT")"`;
  - 743-wt2: `cd -L -- $R && touch f`, esperado 2;
  - 743-wt3: `pushd -- $R && touch f`, esperado 2;
  - 743-wt4: `cd -@ $R && git commit -m x` (incerto), esperado 2. Emenda da integração: a primeira versão usava `touch f` e saiu 0, porque o `gate-worktree` só barra cwd incerto em `git` e CLI que escreve; escrita genérica depois de `cd` incerto passa desde antes (`cd $V && touch f` sai 0 no `main`);
  - 743-wt5 (controle): `cd -P $WT && touch f`, esperado 0;
  - 743-wt6: `gate "743-wt6: ..." 2 "$(bp "cd -L $R; New-Item f" "$WT")"`.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `  const op = semOpcoesDoMovedor(normalizado.seg, ehPowerShell);`
  para: `  const op = { seg: normalizado.seg, incerto: false };`
  bateria: `bash hooks/testa-gate-worktree.sh`
  fixture: testa-gate-worktree.sh, caso "743-wt1"
  timeout: `1800000`
prova-na-base: verde — caso novo; evidência da #743 (lib na base `b76d80f8`) e sonda de 2026-11-28 no `main` `41165e1e`: o mapa de `cd -P <principal>\ntouch f` a partir do worktree dá o worktree sem incerto, que o gate julga como escrita no worktree
pronto quando: com o payload `PreToolUse` que o harness manda para um subagente (`agent_id` presente, cwd no worktree) e o comando `cd -P <principal> && touch f`, o `gate-worktree` sai 2 — provado por `bash hooks/testa-gate-worktree.sh` imprimindo `  ok   743-wt1` a `  ok   743-wt6` (cada linha terminando em `(exit N)` com o N esperado) e terminando com 0 falhas.

### 5. Gate de staging segue `cd -P` [tipo: implementar]
atende: D1, D3
arquivos: `hooks/testa-gate-staging-total.sh`
depende de: 3
busca:
- repo | grep -n "736-cd1\|^bml()\|^pml()" hooks/testa-gate-staging-total.sh | `bml "<cmd>" "<cwd>"` (ferramenta Bash) e `pml` (PowerShell), com `$R` principal e `$WT` worktree; reuso
desfecho: estender
O que fazer:
- `hooks/testa-gate-staging-total.sh`: seção `echo "== #743: cd/pushd com opcao =="` logo depois do último caso `736-cd`:
  - `gate "743-st1: do worktree, cd -P <principal> && git add -A barra" 2 "$(bml "cd -P $R && git add -A" "$WT")"`;
  - 743-st2: `pushd -- $R && git add -A`, cwd `$WT`, esperado 2;
  - 743-st3: `cd -P $WT && git add -A`, cwd `$R`, esperado 0 (mão dupla da D1: o shell está no worktree);
  - 743-st4: `pml "cd -L $R; git add -A" "$WT"`, esperado 2.
- O tempo da bateria (D3) a integração mede; a tarefa não mede.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `  const op = semOpcoesDoMovedor(normalizado.seg, ehPowerShell);`
  para: `  const op = { seg: normalizado.seg, incerto: false };`
  bateria: `bash hooks/testa-gate-staging-total.sh`
  fixture: testa-gate-staging-total.sh, caso "743-st1"
  timeout: `1200000`
prova-na-base: verde — caso novo; no `main` `41165e1e` o mapa de `cd -P <principal>` a partir do worktree dá o worktree sem incerto, e o staging julga o `git add -A` no worktree (mesma sonda da tarefa 1)
pronto quando: com o payload `PreToolUse` da ferramenta Bash, cwd no worktree, e o comando `cd -P <principal> && git add -A`, o `gate-staging-total` sai 2 — provado por `bash hooks/testa-gate-staging-total.sh` imprimindo `  ok   743-st1` a `  ok   743-st4`, a linha `propriedade: ... violacoes 0` e 0 falhas. D3: a integração roda `time bash hooks/testa-gate-staging-total.sh` (sem mutação) e cronometra a catraca da tarefa 5 (com mutação), e grava os dois em segundos inteiros no `--json` do `marcar executar` como `"tempo_staging":{"sem_mutacao_s":N,"com_mutacao_s":M,"teto_s":1200}`.

### 6. Versão 2.17.6 [tipo: docs]
atende: D4
arquivos: `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `CHANGELOG.md`, `README.md`
depende de: 4, 5
O que fazer:
- `"version": "2.17.6"` nos dois `plugin.json`. No `README.md`, linha 7, os dois pontos do selo: `vers%C3%A3o-2.17.5-` → `vers%C3%A3o-2.17.6-` e `alt="versão 2.17.5"` → `alt="versão 2.17.6"`.
- Entrada `## 2.17.6 — 2026-11-28` no topo das versões do `CHANGELOG.md`: os gates seguem `cd -P`, `cd -L`, `cd -e`, `pushd --` e, no PowerShell, `-L`/`-Li`/`-Pat` abreviados e `--` (mão dupla: do principal, `cd -P <worktree> && git add -A` passa a passar); opção que o shell não segue igual deixa o diretório incerto; limite conhecido: os gates que não recebem o dialeto (fechar Issue, `gh` em subagente) leem `cd -P B` pela ferramenta PowerShell como bash.
mutacao: n/a
  motivo: troca de número de versão e texto de changelog, sem comportamento a inverter
prova: `grep -q '"version": "2.17.6"' .claude-plugin/plugin.json`
pronto quando: com os manifestos que o cache lê para instalar, provado por `grep -c '"version": "2.17.6"' .claude-plugin/plugin.json .codex-plugin/plugin.json` imprimindo 1 em cada, `grep -c '2.17.6' README.md` imprimindo 1 (a linha do selo) e `grep -c '^## 2.17.6 — 2026-11-28' CHANGELOG.md` imprimindo 1.

### 7. Comentário depois das opções não é destino (primeira volta do revisor do fluxo) [tipo: implementar]
atende: D2
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 3
busca:
- repo | grep -n "const destino = valorDoParametro" hooks/lib/cwd-efetivo.cjs | ponto em que o resto vira destino; o comentário sai antes dele
- catalogo | pulado: uma linha dentro de `semOpcoesDoMovedor`
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: em `semOpcoesDoMovedor`, sem `-<n>:<valor>` e com o resto começando por `#`, devolve o `seg` original intacto. `cd -P # c` volta a ser lido como na base (destino `-P`, incerto).
- `hooks/testa-cwd-efetivo.sh`: caso "(743d) comentario no lugar do destino e branco que o bash nao conta nao viram destino", parte do comentário: `cd -P # c`, `cd -L # c`, `cd -- # c`, `pushd -- # c` deixam o segmento seguinte incerto, nas duas leituras.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `  if (valorDoParametro === null && resto.startsWith("#")) return { seg, incerto: false };`
  para: `  if (false) return { seg, incerto: false };`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743d) comentario no lugar do destino e branco que o bash nao conta nao viram destino"
prova-na-base: verde — caso novo; no head `ca5e945e` da primeira volta, `cwdPorSegmento("cd -P # c\nx", W)` dá `W|W` sem incerto (base `41165e1e`: `W?|W?`), e do worktree `cd -P # c` + quebra + `git commit -m x` de subagente sai 0 no `gate-worktree` (base 2), medido pelo revisor do fluxo em 2026-11-28
pronto quando: com `cd -P # c` + quebra + `git commit -m x` mandado por um subagente com cwd no worktree, o mapa do `git commit` sai incerto e o `gate-worktree` barra, como na base — provado por `bash hooks/testa-cwd-efetivo.sh` imprimindo `ok` no caso (743d) e terminando com 0 falhas.

### 8. No bash, só espaço e tab separam a palavra de opção (primeira volta do revisor do fluxo) [tipo: implementar]
atende: D1
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 7
busca:
- repo | grep -n "(736w2)" hooks/testa-cwd-efetivo.sh | precedente da rodada 19: só espaço e tab contam como branco no bash; NBSP, FF e VT colam na palavra
- catalogo | pulado: troca das constantes de palavra e branco dentro de `semOpcoesDoMovedor`
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: `PALAVRA_BASH`/`BRANCO_BASH` (`[ \t]`) no dialeto bash e `PALAVRA_PS`/`BRANCO_PS` (`\s`) no PowerShell. `cd -P<NBSP>M` no bash vira uma opção inválida sem destino, e o segmento volta intacto, como na base.
- `hooks/testa-cwd-efetivo.sh`: no (743d), `cd -P` e `pushd --` seguidos de NBSP ou FF e do destino deixam o cwd em `testDir`; no PowerShell, `cd -L<NBSP>` move como `cd`.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `const PALAVRA_BASH = /^[^ \t]+/;`
  para: `const PALAVRA_BASH = /^\S+/;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743d) comentario no lugar do destino e branco que o bash nao conta nao viram destino"
prova-na-base: verde — caso novo; no head `ca5e945e`, do principal, `cd -P<NBSP><worktree>` + quebra + `git add -A` sai 0 no `gate-staging-total` (base `41165e1e`: 2), sonda `x6` do revisor do fluxo em 2026-11-28
pronto quando: com `cd -P<NBSP><worktree>` + quebra + `git add -A` mandado do checkout principal pela ferramenta Bash, o `gate-staging-total` barra, como na base (o bash falha no `cd` e fica no principal) — provado por `bash hooks/testa-cwd-efetivo.sh` imprimindo `ok` no caso (743d) e terminando com 0 falhas.

### 9. Travessão abre parâmetro no PowerShell (primeira volta do revisor do fluxo) [tipo: implementar]
atende: D1
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 8
busca:
- repo | grep -n "\[-–—―\]" hooks/gate-worktree.cjs | o gate de worktree já trata o travessão como prefixo de parâmetro do PowerShell; mesmo conjunto
- catalogo | pulado: uma constante dentro de `semOpcoesDoMovedor`
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: no dialeto PowerShell, palavra que começa com `–`, `—` ou `―` é lida como se começasse com `-` (`TRAVESSAO_PS`). Achado `[baixa]` preexistente da primeira volta; cabe no PR (regra 6).
- `hooks/testa-cwd-efetivo.sh`: no (743d), `cd –L <M>` no PowerShell move como `cd <M>`.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `const TRAVESSAO_PS = /^[–—―]/;`
  para: `const TRAVESSAO_PS = /^$/;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743d) comentario no lugar do destino e branco que o bash nao conta nao viram destino"
prova-na-base: verde — caso novo; no `main` `41165e1e` e no head `ca5e945e`, com `ehPowerShell` verdadeiro, `cd –L <M>` dá o cwd de antes sem incerto, e o PowerShell 5.1 real move (revisor do fluxo, 2026-11-28)
pronto quando: com `cd –L <M>` + quebra + `New-Item f` mandado pela ferramenta PowerShell, o mapa do `New-Item` é `<M>` sem incerto — provado por `bash hooks/testa-cwd-efetivo.sh` imprimindo `ok` no caso (743d) e terminando com 0 falhas.

### 10. Opção depois do `--` é argumento a mais (segunda volta do revisor do fluxo) [tipo: implementar]
atende: D2
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 9
busca:
- repo | grep -n 'if (palavra === "--")' hooks/lib/cwd-efetivo.cjs | o `--` encerra as opções; a palavra seguinte com `-` é argumento a mais
- catalogo | pulado: duas linhas dentro de `semOpcoesDoMovedor`
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: depois do `--`, se a palavra seguinte começa com `-`, devolve o `seg` original intacto (`cd -- -- M` e `cd -P -- -x M` são argumento a mais; o shell recusa e fica, e a base já dava o cwd de antes).
- `hooks/testa-cwd-efetivo.sh`: caso "(743e) argumento a mais, parametro repetido e nome colado por branco do bash nao movem com certeza", parte do `--`.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `        if (temOutra) return { seg, incerto: false };`
  para: `        if (false) return { seg, incerto: false };`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743e) argumento a mais, parametro repetido e nome colado por branco do bash nao movem com certeza"
prova-na-base: verde — caso novo; no head `7430ffda`, do principal, `cd -- -- <worktree>` + quebra + `git add -A` sai 0 no `gate-staging-total` (base 2), e o bash real sai rc 1 e fica (revisor do fluxo, segunda volta, 2026-11-28)
pronto quando: com `cd -- -- <worktree>` + quebra + `git add -A` mandado do checkout principal, o mapa do `git add` fica no principal e o staging barra, como na base — provado por `bash hooks/testa-cwd-efetivo.sh` imprimindo `ok` no caso (743e) e terminando com 0 falhas.

### 11. Parâmetro de caminho repetido no PowerShell é incerto (segunda volta do revisor do fluxo) [tipo: implementar]
atende: D2
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 10
busca:
- repo | grep -n "ehParametroDeCaminho(q\[1\]" hooks/lib/cwd-efetivo.cjs | aceitava qualquer quantidade; passa a contar
- catalogo | pulado: um contador dentro de `semOpcoesDoMovedor`
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: contar os parâmetros de caminho do PowerShell; o segundo (ou `--` depois de um) deixa o movedor incerto.
- `hooks/testa-cwd-efetivo.sh`: no (743e), `cd -L -L`, `cd -L -Pat`, `cd -Pat -L`, `cd -L -Li`, `cd -L --`, `Set-Location -L -L` e `Push-Location -L -L` nunca dão `<M>` com certeza.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `        if (caminhos > 1) incerto = true;`
  para: `        if (false) incerto = true;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743e) argumento a mais, parametro repetido e nome colado por branco do bash nao movem com certeza"
prova-na-base: verde — caso novo; no head `7430ffda`, do principal, `cd -L -L <worktree>; git add -A` pela ferramenta PowerShell sai 0 no `gate-staging-total` (base 2), e o PowerShell 5.1 real recusa e fica (revisor do fluxo, segunda volta)
pronto quando: com `cd -L -L <worktree>; git add -A` mandado do checkout principal pela ferramenta PowerShell, o mapa do `git add` não é o worktree com certeza — provado por `bash hooks/testa-cwd-efetivo.sh` imprimindo `ok` no caso (743e) e terminando com 0 falhas.

### 12. No bash, só espaço e tab separam o nome da opção (segunda volta do revisor do fluxo) [tipo: implementar]
atende: D1
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 11
busca:
- repo | grep -n "const NOME_COM_OPCAO" hooks/lib/cwd-efetivo.cjs | o `(\s+)` depois do nome aceitava NBSP no bash
- catalogo | pulado: uma linha dentro de `semOpcoesDoMovedor`
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: no bash, branco entre o nome e a opção que não seja só espaço e tab devolve o `seg` intacto (`cd<NBSP>-P M` é comando inexistente, rc 127).
- `hooks/testa-cwd-efetivo.sh`: no (743e), `cd` e `pushd` seguidos de NBSP, FF ou VT e da opção deixam o cwd em `testDir`.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `  if (!ehPs && !SO_ESPACO_TAB.test(m[3])) return { seg, incerto: false };`
  para: `  if (false) return { seg, incerto: false };`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743e) argumento a mais, parametro repetido e nome colado por branco do bash nao movem com certeza"
prova-na-base: verde — caso novo; no head `7430ffda`, do principal, `cd<NBSP>-P <worktree>` + quebra + `git add -A` sai 0 no `gate-staging-total` (base 2), revisor do fluxo, segunda volta
pronto quando: com `cd<NBSP>-P <worktree>` + quebra + `git add -A` mandado do checkout principal pela ferramenta Bash, o mapa do `git add` fica no principal, como na base — provado por `bash hooks/testa-cwd-efetivo.sh` imprimindo `ok` no caso (743e) e terminando com 0 falhas.

### 13. Uma palavra só depois do `--` é o destino, e fica incerto (revisão de segurança automática do commit ea10bfd0) [tipo: implementar]
atende: D2
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 12
busca:
- repo | grep -n "const seguinte = lerPalavra(resto);" hooks/lib/cwd-efetivo.cjs | o retorno antecipado da tarefa 10 valia também para destino único começando com `-`
- catalogo | pulado: ramo dentro de `semOpcoesDoMovedor`
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: depois do `--`, palavra que começa com `-` só devolve o `seg` intacto quando há outra palavra depois dela (argumento a mais); sozinha, ela é o destino (`cd -P -- -x` move para o diretório `-x`), e o movedor segue com ela e `incerto: true`.
- `hooks/testa-cwd-efetivo.sh`: no (743e), `cd -P -- -x`, `cd -P -- -x #c` e `pushd -- -x` deixam o segmento seguinte incerto, nas duas leituras.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `        return { seg: m[1] + nome + " " + resto, incerto: true };`
  para: `        return { seg, incerto: false };`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743e) argumento a mais, parametro repetido e nome colado por branco do bash nao movem com certeza"
prova-na-base: verde — caso novo; no head `ea10bfd0`, `cwdPorSegmento("cd -P -- -x\nx", W)` dá o cwd de antes sem incerto, e o bash move para `-x` (revisão de segurança automática do commit, 2026-11-28)
pronto quando: com `cd -P -- -x` + quebra + `x` mandado pela ferramenta Bash, o mapa do `x` sai incerto — provado por `bash hooks/testa-cwd-efetivo.sh` imprimindo `ok` no caso (743e) e terminando com 0 falhas.

### 14. Branco que o bash não conta em qualquer ponto deixa o segmento como a base o lia (terceira volta do revisor do fluxo) [tipo: implementar]
atende: D1
arquivos: `hooks/lib/cwd-efetivo.cjs`, `hooks/testa-cwd-efetivo.sh`
depende de: 13
busca:
- repo | grep -n "const segMovedor = " hooks/lib/cwd-efetivo.cjs | ponto em que o segmento sem opções chega às regex `\s` de antes da entrega
- catalogo | pulado: uma constante e uma escolha em `resolverMovedor`
desfecho: estender
O que fazer:
- `hooks/lib/cwd-efetivo.cjs`: no dialeto bash, se o segmento CRU (antes de prefixo, chave e redirecionamento) tem branco que não é espaço, tab ou quebra (`BRANCO_QUE_O_BASH_NAO_CONTA`), as regex de movedor recebem o segmento normalizado sem tirar as opções, como na base.
- `hooks/testa-cwd-efetivo.sh`: no (743e), NBSP, FF, U+2003 e CR antes do nome, entre prefixo e nome, entre opções, entre `--` e destino e depois do destino deixam o cwd em `testDir`, nas duas leituras.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `  const segMovedor = brancoDoBash ? normalizado.seg : op.seg;`
  para: `  const segMovedor = op.seg;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743e) argumento a mais, parametro repetido e nome colado por branco do bash nao movem com certeza"
prova-na-base: verde — caso novo; no head `7effd0c6`, do principal, `<NBSP>cd -P <worktree>` + quebra + `git add -A` sai 0 no `gate-staging-total` (base 2); 692 regressões em 1280 formas (`sweepcmp.cjs` da terceira volta do revisor do fluxo)
pronto quando: com `<NBSP>cd -P <worktree>` + quebra + `git add -A` mandado do checkout principal pela ferramenta Bash, o mapa do `git add` fica no principal, como na base — provado por `bash hooks/testa-cwd-efetivo.sh` imprimindo `ok` no caso (743e) e terminando com 0 falhas.

### 15. Os casos de branco do bash prendem o par [cwd, incerto] (verificar da rodada 20, sessão af88b3da) [tipo: teste]
atende: D1
arquivos: `hooks/testa-cwd-efetivo.sh`
depende de: 14
busca:
- repo | grep -n "const segMovedor = \|if (op.incerto)" hooks/lib/cwd-efetivo.cjs | depois da tarefa 14, com branco que o bash não conta, `op.seg` não é usado; o código das tarefas 8 e 12 só decide a marca `incerto`
- catalogo | pulado: só acrescenta asserção em casos existentes
desfecho: estender
O que fazer:
- `hooks/testa-cwd-efetivo.sh`: no (743d), `cd -P` e `pushd --` com NBSP/FF conferem o par `[testDir, false]` (não só o cwd), mais `cd -P$'<branco>'M` e `cd -P` + barra + branco + `M` (opção inválida no bash real: rc 2, pwd igual). No (743e), `cd`/`pushd` + branco + opção conferem o par, mais `pushd` + branco + `-n`.
- Motivo: o `verificar` da rodada 20 viu os mutantes das tarefas 8 e 12 sobreviverem. Sonda de 240 formas: cwd idêntico entre íntegro e mutantes, e a diferença só na marca `incerto`, que os casos não conferiam.
mutacao:
  arquivo: `hooks/lib/cwd-efetivo.cjs`
  de: `const PALAVRA_BASH = /^[^ \t]+/;`
  para: `const PALAVRA_BASH = /^\S+/;`
  bateria: `bash hooks/testa-cwd-efetivo.sh`
  fixture: testa-cwd-efetivo.sh, caso "(743d) comentario no lugar do destino e branco que o bash nao conta nao viram destino"
prova-na-base: verde — só teste; o código não muda
pronto quando: com o mutante da tarefa 8 e o da tarefa 12 aplicados, um de cada vez, `bash hooks/testa-cwd-efetivo.sh` sai com falha, e no íntegro imprime `ok` em (743d) e (743e) e termina com 0 falhas — provado por `node scripts/conferir-mutacao.cjs` com o bloco `mutacao:` das tarefas 8 e 12 saindo 0 (bateria vermelha).
