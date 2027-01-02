#!/bin/bash
# Bateria do gate-staging-total.cjs. Monta repo e worktree git de verdade e
# alimenta o hook com payloads reais de PreToolUse, conferindo o exit code.
# Uso: bash hooks/testa-gate-staging-total.sh
#
# O que esta bateria precisa provar, nesta ordem:
#   1. que BARRA o caso dos dois incidentes (exit 2) — inclusive vindo da
#      JANELA PRINCIPAL, que e o oposto do gate-worktree e o ponto todo daqui;
#   2. que a mensagem MOSTRA o arquivo que seria varrido — trava que so diz
#      "nao" vira trava desligada, entao a ajuda faz parte do mecanismo e
#      precisa ser observada funcionando, nao presumida;
#   3. que NAO barra staging por caminho, leitura, worktree, nem
#      `git commit -m "suporte a add -A"` — falso positivo aqui atrapalha o
#      o usuario em todos os repos, entao os casos que devem PASSAR sao a maioria.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GATE="$SRC/hooks/gate-staging-total.cjs"
# Caminho NATIVO, nao o /tmp/... do Git Bash: o Node no Windows nao resolve
# caminho MSYS, o git falha e o gate libera — a bateria passaria verde
# testando nada. Custou uma rodada inteira em 2026-08-09.
RAIZ_POSIX="$(mktemp -d)"
RAIZ="$(cygpath -m "$RAIZ_POSIX" 2>/dev/null || printf '%s' "$RAIZ_POSIX")"
trap 'rm -rf "$RAIZ_POSIX"' EXIT
echo "(caixa de areia: $RAIZ)"

# Issue #160: a bateria lia a config REAL de quem a roda — quem desligou um gate
# no escopo usuario pelo `/setup` via a suite vermelha sem pista da causa. A raiz
# de dados passa a ser uma pasta descartavel, como faz o `testa-orcamento.sh`
# (Issue #81). Caso que precisa de outra raiz sobrescreve por chamada.
export RFM_ROOT="$RAIZ/dados-neutros"; mkdir -p "$RFM_ROOT"

ok=0; falhou=0
# Caso que depende da contrabarra como separador de pasta so existe no Windows.
gate_win() { case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) gate "$@";; *) echo "  so-windows $1: a contrabarra so separa pasta no Windows";; esac; }
gate() { # nome, exit esperado, json
  local nome="$1" esp="$2" json="$3"
  # payload vazio = o helper que o monta falhou: nunca vira "ok" (#403)
  if [ -z "$json" ]; then falhou=$((falhou+1)); echo "  FALHA $nome: payload vazio"; return; fi
  local saida; saida=$(printf '%s' "$json" | node "$GATE" 2>&1); local got=$?
  if [ "$got" = "$esp" ]; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava $esp, veio $got"; echo "$saida" | sed 's/^/         /' | head -8; fi
}

R="$RAIZ/principal"
git init -q "$R"; git -C "$R" config user.email t@t; git -C "$R" config user.name t
git -C "$R" config commit.gpgsign false
echo v1 > "$R/a.txt"; git -C "$R" add a.txt; git -C "$R" commit -qm base
WT="$RAIZ/wt"; git -C "$R" worktree add -q -b trabalho "$WT" >/dev/null 2>&1
FORA="$RAIZ/sem-git"; mkdir -p "$FORA"
# Tarefa 2 (Rev3): um segundo repositorio de VERDADE (nao `git worktree add` —
# esse tem gitDir com "/worktrees/" e o gate o ignora de proposito, linha
# "so o dono escreve la"). Simula o worktree do fluxo: repo proprio, raiz
# diferente da do evento, para provar que a mensagem cita o caminho EFETIVO.
WT2="$RAIZ/wt-fluxo"; git init -q "$WT2"
git -C "$WT2" config user.email t@t; git -C "$WT2" config user.name t
git -C "$WT2" config commit.gpgsign false
echo v1 > "$WT2/a.txt"; git -C "$WT2" add a.txt; git -C "$WT2" commit -qm base
mkdir -p "$R/sub"  # Tarefa 2: criar subdir para teste de cd efetivo

# Todo payload sai de JSON.stringify, com os valores CRUS por argv (#403):
# montado por printf, aspas duplas ou barra invertida no valor quebravam o
# JSON, o gate saia 0 por payload invalido e o caso ficava verde sem ter sido
# olhado. pj <chave> <valor> ...: chave com ponto aninha (tool_input.command).
# MSYS_NO_PATHCONV: o Git Bash reescreveria valor com cara de caminho POSIX.
pj() { MSYS_NO_PATHCONV=1 node -e 'const a=process.argv.slice(1),o={};for(let i=0;i<a.length;i+=2){const k=a[i].split(".");let c=o;while(k.length>1){const s=k.shift();c=c[s]=c[s]||{}}c[k[0]]=a[i+1]}process.stdout.write(JSON.stringify(o))' "$@"; }
# payload da JANELA PRINCIPAL (sem agent_id) — o caso dos dois incidentes
b() { pj cwd "${2:-$R}" hook_event_name PreToolUse tool_name Bash tool_input.command "$1"; }
# payload de SUBAGENTE
ba() { pj agent_id ag-1 agent_type executor cwd "${2:-$R}" tool_name Bash tool_input.command "$1"; }
# payload da JANELA PRINCIPAL via ferramenta PowerShell (R3, rodada 9, lote 3)
p() { pj cwd "${2:-$R}" hook_event_name PreToolUse tool_name PowerShell tool_input.command "$1"; }
# payload com comando MULTILINHA (zerar-issues-4, #258): hoje igual a `b`/`p`,
# que ja escapam quebra de linha; os nomes ficam para os casos que os usam.
bml() { b "$@"; }
pml() { p "$@"; }

echo "== deve BARRAR (exit 2) — inclusive na janela principal =="
gate "JANELA PRINCIPAL: git add -A (incidente 1 e 2)" 2 "$(b 'git add -A')"
gate "JANELA PRINCIPAL: git add --all"                2 "$(b 'git add --all')"
gate "JANELA PRINCIPAL: git add ."                    2 "$(b 'git add .')"
gate "git add :/"                                     2 "$(b 'git add :/')"
gate "git add -- ."                                   2 "$(b 'git add -- .')"
gate "git add -u"                                     2 "$(b 'git add -u')"
gate "git commit -a"                                  2 "$(b 'git commit -a')"
gate "git commit -am (flag combinada)"                2 "$(b 'git commit -am mensagem')"
gate "git commit --all"                               2 "$(b 'git commit --all')"
gate "encadeado: cd x && git add -A"                  2 "$(b 'cd sub && git add -A')"
gate "ponto e vírgula no fim: git add -A;"             2 "$(b 'git add -A;')"
gate "ponto e vírgula no fim: git add .;"              2 "$(b 'git add .;')"
gate "ponto e vírgula no fim, dentro de bash -c"       2 "$(b 'bash -c "git add --all;"')"
gate "ponto e vírgula no fim, por caminho, passa"      0 "$(b 'git add a.txt;')"
gate "powershell -wd com aspas dentro do valor"         2 "$(b 'powershell -wd "x; git -c user.name='"'"'a b'"'"' add -A" -File a.ps1')"
gate "powershell -wd com comando no valor, e -File"    2 "$(b 'powershell -wd "x; git add -A;" -File a.ps1')"
gate "powershell -wd com comando no valor e aspa solta" 2 "$(b 'powershell -wd "x; git add -A" -Command "Write-Output it'"'"'s"')"
gate "powershell -wd com comentário aberto no valor"     2 "$(b 'powershell -wd "x;<#" -Command "git add -A # it'"'"'s"')"
gate "powershell -wd com & na pasta, e -File, passa"   0 "$(b 'powershell -wd "C:/R&D" -File a.ps1')"
gate "git -C <repo> add -A (cwd em outro lugar)"      2 "$(pj cwd "$FORA" tool_name Bash tool_input.command "git -C $R add -A")"
gate "SUBAGENTE: git add -A no principal"             2 "$(ba 'git add -A')"
gate "D2: cd <worktree> && git add -A (cwd no principal, WT limpo)" 0 "$(b 'cd '"$WT"' && git add -A' "$R")"

echo
echo "== a ajuda faz parte do mecanismo: a mensagem MOSTRA o que varreria? =="
# Envenena a caixa de areia com o caso real: arquivo de "outra sessao", nao rastreado.
mkdir -p "$R/relatorios"
echo "relatorio de outra janela" > "$R/relatorios/2026-08-09-de-outra-sessao.md"
# E um arquivo RASTREADO modificado, que sai como ' M a.txt' — duas colunas de
# status, espaco a esquerda. Precisa vir ANTES na ordem do git para ocupar a
# primeira linha: era exatamente essa linha que o .trim() mutilava, e a bateria
# passou verde sem ela porque so tinha '??' (sem espaco a esquerda) na caixa.
echo v2 >> "$R/a.txt"
msg=$(printf '%s' "$(b 'git add -A')" | node "$GATE" 2>&1)
for t in "relatorios/2026-08-09-de-outra-sessao.md" "git status --porcelain" "Adicione por caminho" "RAINFOREST_GATE_OFF"; do
  if printf '%s' "$msg" | grep -qF -- "$t"; then ok=$((ok+1)); echo "  ok   a mensagem mostra '$t'"
  else falhou=$((falhou+1)); echo "  FALHA a mensagem NAO mostra '$t'"; fi
done
# e o comando pronto tem que vir com o caminho citado, colavel
if printf '%s' "$msg" | grep -qF -- 'git add "a.txt" "relatorios/2026-08-09-de-outra-sessao.md"'; then
  ok=$((ok+1)); echo "  ok   a mensagem monta o 'git add' por caminho, colavel"
else falhou=$((falhou+1)); echo "  FALHA a mensagem nao monta o comando por caminho"
  printf '%s' "$msg" | grep -F 'git add "' | sed 's/^/         /'; fi
# regressao do ' M ': a PRIMEIRA linha nao pode perder a primeira letra
if printf '%s' "$msg" | grep -qF -- '".txt"'; then
  falhou=$((falhou+1)); echo "  FALHA primeira linha mutilada: caminho saiu como '.txt'"
else ok=$((ok+1)); echo "  ok   primeira linha do porcelain (' M a.txt') sai inteira"; fi

echo
echo "== deve PASSAR (exit 0) — falso positivo aqui atrapalha todo repo do usuario =="
gate "git add por caminho"                        0 "$(b 'git add relatorios/foo.md')"
gate "git add dois caminhos citados"              0 "$(b 'git add "a.txt" "b.txt"')"
gate "git add ./caminho/arquivo.md"               0 "$(b 'git add ./relatorios/foo.md')"
gate "git commit -m com 'add -A' no TEXTO"        0 "$(b 'git commit -m "suporte a add -A"')"
gate "git commit -m normal"                       0 "$(b 'git commit -m mensagem')"
gate "git commit --amend --no-edit"               0 "$(b 'git commit --amend --no-edit')"
gate "git status"                                 0 "$(b 'git status --porcelain')"
gate "git log"                                    0 "$(b 'git log --oneline -5')"
gate "git diff"                                   0 "$(b 'git diff --stat')"
gate "git stash push -u (nao e staging)"          0 "$(b 'git stash push -u')"
gate "ls -la"                                     0 "$(b 'ls -la')"
gate "git add -A DENTRO de worktree linkado"      0 "$(ba 'git add -A' "$WT")"
gate "git add -A fora de repo git"                0 "$(b 'git add -A' "$FORA")"
gate "ferramenta que nao e Bash (Write)"          0 "$(pj cwd "$R" tool_name Write tool_input.file_path "$R/x.txt")"
gate "payload vazio nunca trava"                  0 "{}"
gate "payload ilegivel nunca trava"               0 "isto nao e json"

echo
echo "== Tarefa 2 (Rev3): a mensagem de bloqueio cita o caminho EFETIVO lido, nao o cwd do evento =="
msg2=$(printf '%s' "$(b 'cd '"$WT2"' && git add -A' "$R")" | node "$GATE" 2>&1); rc2=$?
if [ "$rc2" = 2 ]; then ok=$((ok+1)); echo "  ok   cd <worktree-do-fluxo> && git add -A (cwd no principal) barra (exit 2)"
else falhou=$((falhou+1)); echo "  FALHA esperava exit 2, veio $rc2"; printf '%s' "$msg2" | sed 's/^/         /' | head -8; fi
# O caminho que o gate imprime vem do Node, que RESOLVE o caminho real e o
# imprime com barra normal; no runner do CI o TMP chega em forma curta 8.3
# (`RUNNER~1`) e a comparacao literal falhava so la (verde nesta maquina,
# vermelha no CI, 2026-09-04). Duas armadilhas, medidas no segundo run vermelho:
# `fs.realpathSync` NAO expande nome 8.3 (so o `.native` expande), e o
# resultado sai com contrabarra enquanto o gate imprime barra normal. Entao:
# resolver pelo `.native` e comparar os dois lados com barra e caixa
# normalizadas. O rigor fica — o stderr tem de citar o worktree efetivo —
# sem depender da forma que o sistema de arquivos escolheu para o caminho.
norm2() { printf '%s' "$1" | tr '\\' '/' | tr 'A-Z' 'a-z'; }
WT2_REAL=$(node -e 'const fs=require("fs");let p=process.argv[1];try{p=fs.realpathSync.native(p)}catch{try{p=fs.realpathSync(p)}catch{}}console.log(p)' "$WT2" 2>/dev/null || printf '%s' "$WT2")
if norm2 "$msg2" | grep -qF -- "$(norm2 "$WT2")" || norm2 "$msg2" | grep -qF -- "$(norm2 "$WT2_REAL")"; then
  ok=$((ok+1)); echo "  ok   stderr cita o caminho do worktree EFETIVO ($WT2_REAL)"
else
  falhou=$((falhou+1)); echo "  FALHA stderr NAO cita o caminho efetivo"
  printf '%s' "$msg2" | sed 's/^/         /' | head -8
fi
if printf '%s' "$msg2" | grep -qF -- "Repo: $R"; then
  falhou=$((falhou+1)); echo "  FALHA stderr cita o cwd do EVENTO ($R) como Repo, em vez do efetivo"
else
  ok=$((ok+1)); echo "  ok   stderr NAO cita o cwd do evento como Repo"
fi

echo
echo "== Tarefa 3 (Issue #261): -C explicito de um segmento ANTERIOR sobrevive ao segmento INCERTO seguinte =="
# Resíduo do segundo sintoma da #258: `git -C <outro-repo> add f2.txt; iex "$cmd"`
# tem o `-C` num segmento que sozinho nao bloqueia (`git add f2.txt` por caminho
# passa), e o bloqueio de verdade vem do segmento SEGUINTE, ilegivel (`iex
# "$cmd"`). Antes desta tarefa o `-C` do primeiro segmento era descartado
# (`dirC = null` no ramo `incerto`) e a mensagem citava o cwd do EVENTO — o
# repo ERRADO.
msg3=$(printf '%s' "$(p 'git -C "'"$WT2"'" add f2.txt; iex "$cmd"')" | node "$GATE" 2>&1); rc3=$?
if [ "$rc3" = 2 ]; then ok=$((ok+1)); echo "  ok   git -C <outro-repo> add f2.txt; iex \"\$cmd\" barra (exit 2)"
else falhou=$((falhou+1)); echo "  FALHA esperava exit 2, veio $rc3"; printf '%s' "$msg3" | sed 's/^/         /' | head -8; fi
if norm2 "$msg3" | grep -qF -- "$(norm2 "$WT2")" || norm2 "$msg3" | grep -qF -- "$(norm2 "$WT2_REAL")"; then
  ok=$((ok+1)); echo "  ok   stderr cita o repo do -C EXPLICITO ($WT2_REAL), nao o cwd do evento"
else
  falhou=$((falhou+1)); echo "  FALHA stderr NAO cita o repo do -C explicito"
  printf '%s' "$msg3" | sed 's/^/         /' | head -8
fi
if printf '%s' "$msg3" | grep -qF -- "Repo: $R"; then
  falhou=$((falhou+1)); echo "  FALHA stderr cita o cwd do EVENTO ($R) como Repo, em vez do -C explicito"
else
  ok=$((ok+1)); echo "  ok   stderr NAO cita o cwd do evento como Repo"
fi
if printf '%s' "$msg3" | grep -qF -- 'Segmento:' && printf '%s' "$msg3" | grep -qF -- 'iex "$cmd"'; then
  ok=$((ok+1)); echo "  ok   stderr nomeia o SEGMENTO que bloqueou (o iex ilegivel, nao o git -C add)"
else
  falhou=$((falhou+1)); echo "  FALHA stderr NAO nomeia o segmento que bloqueou"
  printf '%s' "$msg3" | sed 's/^/         /' | head -8
fi

echo
echo "== H1 (rodada 5): cwd do SEGMENTO onde o verbo aparece, nao o cwd final da linha =="
# Ate aqui o cwd efetivo era o da linha INTEIRA: `git add -A && cd <worktree>`
# fazia o `add` de verdade no principal, mas o cwd apos o `cd` caia no
# worktree, e o gate liberava lendo o lugar errado.
gate "git add -A && cd <worktree> no principal BARRA (H1)" 2 "$(b 'git add -A && cd '"$WT")"
gate "cd <worktree> && git add -A no principal PASSA (regressao)" 0 "$(b 'cd '"$WT"' && git add -A')"

echo
echo "== K1/K2 do auditor (rodada 6, lote 3, 2026-09-03): '&' simples e git por posicao =="
# K1: 'echo hi' rodava em background e o '&' nao separava segmento em lugar
# nenhum — o 'git add -A' ficava escondido no MESMO segmento opaco.
gate "echo hi & git add -A na JANELA PRINCIPAL BARRA (K1)" 2 "$(b 'echo hi & git add -A')"
# K2: '-C 3' e o CONTEXTO do grep, nada a ver com git — regressao a evitar e
# o segmento do grep virar 'incerto' ou mudar de cwd so por ter '-C' no texto,
# o que faria o 'git add -A' seguinte escapar da deteccao.
gate "grep -rn -C 3 \"gitignore\" . && git add -A na JANELA PRINCIPAL BARRA (K2)" 2 "$(b 'grep -rn -C 3 "gitignore" . && git add -A')"
gate "git add -A 2>&1 DENTRO de worktree PASSA (K1, 2>&1 nao e separador)" 0 "$(ba 'git add -A 2>&1' "$WT")"

echo
echo "== M1 (auditor, 5a revisao, 2026-09-03): git por POSICAO DE COMANDO, nao so PREFIXO_NEUTRO de token unico =="
# Antes disto o tokenizador so pulava o wrapper como token UNICO: parava na
# flag dele (`-C`, `-u`, o valor de `env FOO=1`) e nunca via o 'git' depois —
# o 'git add -A' passava sem checagem, o incidente de 2026-08-09 de novo.
gate "env -C . git add -A na JANELA PRINCIPAL BARRA (M1)"          2 "$(b 'env -C . git add -A')"
gate "sudo -u x git add -A na JANELA PRINCIPAL BARRA (M1)"         2 "$(b 'sudo -u x git add -A')"
gate "env FOO=1 git add -A na JANELA PRINCIPAL BARRA (M1)"         2 "$(b 'env FOO=1 git add -A')"
gate "nice -n 5 git add -A na JANELA PRINCIPAL BARRA (M1)"         2 "$(b 'nice -n 5 git add -A')"
# regressao do cwd efetivo: o -C do proprio env manda, e aponta pro worktree
# linkado (dono escreve la, gate libera) mesmo com cwd do evento no principal.
gate "env -C <worktree> git add -A com cwd no principal PASSA (M1, -C do env manda)" 0 "$(b 'env -C '"$WT"' git add -A')"
# 'git' ali e ARGUMENTO do grep (padrao de busca), nunca comando — nao e git.
gate "env -C . grep git . NAO e git (M1)"                          0 "$(b 'env -C . grep git .')"

echo
echo "== P1/P5 (rodada 8, lote 3, 2026-09-04): mais flags de env/sudo, e cd via wrapper =="
# P1: 'env -u'/'sudo -E' ainda paravam a busca na PROPRIA flag (so -C/--chdir
# e -u/-g/--user/--group de sudo eram conhecidas) — 'git add -A' escapava.
gate "env -u OneDrive git add -A na JANELA PRINCIPAL BARRA (P1)" 2 "$(b 'env -u OneDrive git add -A')"
gate "env -i git add -A na JANELA PRINCIPAL BARRA (P1)"          2 "$(b 'env -i git add -A')"
gate "sudo -E git add -A na JANELA PRINCIPAL BARRA (P1)"         2 "$(b 'sudo -E git add -A')"
# P5: '\cd' (escapa alias/funcao) nao casava com o CD ancorado no inicio do
# segmento — o cwd efetivo ficava preso no worktree, e o 'git add -A' que de
# verdade rodava no PRINCIPAL escapava do gate. `ba` leva o valor cru, entao o
# `\cd` chega intacto no JSON.
saidaP5=$(ba "\\cd $R && git add -A" "$WT" | node "$GATE" 2>&1); rcP5=$?
if [ "$rcP5" = 2 ]; then ok=$((ok+1)); echo "  ok   SUBAGENTE: \\cd <principal> && git add -A, do worktree BARRA (P5) (exit 2)"
else falhou=$((falhou+1)); echo "  FALHA \\cd <principal> && git add -A do worktree: esperava 2, veio $rcP5"; printf '%s' "$saidaP5" | sed 's/^/         /' | head -8; fi

echo
echo "== R1/R3 (rodada 9, lote 3, 2026-09-04): env --chdir por tokens, e ferramenta PowerShell =="
gate "SUBAGENTE do worktree: env -u OneDrive --chdir=<principal> git add -A BARRA (R1)" 2 "$(ba 'env -u OneDrive --chdir='"$R"' git add -A' "$WT")"
# #497: `env -S X` parte o X em argumentos e roda: e o mesmo `git add -A`.
gate "env -S 'git add -A' BARRA (#497)" 2 "$(b "env -S 'git add -A'")"
gate "env --split-string='git add -A' BARRA (#497)" 2 "$(b "env --split-string='git add -A'")"
gate "env -S 'echo x' passa (#497, controle)" 0 "$(b "env -S 'echo x'")"
gate "via PowerShell no principal: git add -A BARRA (R3)"                               2 "$(p 'git add -A')"
gate "via PowerShell: Set-Location <worktree>; git add -A com cwd no principal PASSA (R3)" 0 "$(p 'Set-Location '"$WT"'; git add -A')"
gate "via PowerShell: git status PASSA (R3)"                                            0 "$(p 'git status --porcelain')"

echo
echo "== S1 (8a revisao, rodada 10, lote 3, 2026-09-03): sintaxe de dois-pontos =="
gate "via PowerShell, do worktree: Set-Location -Path:<principal>; git add -A BARRA (S1)" 2 "$(p 'Set-Location -Path:'"$R"'; git add -A' "$WT")"

echo
echo "== T1/T2 (rodada 11, lote 3, 2026-09-04): timeout -s/-k, e wrapper de string (eval/-c/iex) =="
gate "JANELA PRINCIPAL: timeout -s TERM 30 git add -A BARRA (T1)"                 2 "$(b 'timeout -s TERM 30 git add -A')"
gate "via PowerShell, Invoke-Expression \"git add -A\" BARRA (T2)"                2 "$(p 'Invoke-Expression "git add -A"')"
gate "via PowerShell, iex \"git add -A\" BARRA (T2, alias curto)"                 2 "$(p 'iex "git add -A"')"
gate "via PowerShell, iex com valor ilegivel (variavel) BARRA (T2, incerto)"      2 "$(p 'iex "$cmd"')"
gate "via Bash, eval \"git add -A\" BARRA (T2)"                                   2 "$(b 'eval "git add -A"')"
gate "via Bash, bash -c \"git add -A\" BARRA (T2)"                                2 "$(b 'bash -c "git add -A"')"
gate "via PowerShell, Invoke-Expression \"git status\" PASSA (T2, nao e staging total)" 0 "$(p 'Invoke-Expression "git status"')"

echo
echo "== U1/U2 (rodada 12, lote 3, 2026-09-04): flags curtas coladas a -c (bash -xc, sh -ec) =="
gate "bash -xc \"git add -A\" BARRA (U1)"                                         2 "$(b 'bash -xc "git add -A"')"
gate "sh -ec \"git add -A\" BARRA (U1)"                                           2 "$(b 'sh -ec "git add -A"')"
gate "bash -x -c \"git add -A\" BARRA (U2, flags separadas)"                      2 "$(b 'bash -x -c "git add -A"')"
gate "bash -xc \"git status\" PASSA (U1, nao e staging total)"                    0 "$(b 'bash -xc "git status"')"

echo
echo "== P3 (auditor, 11a revisao, rodada 13, lote 3, 2026-09-04): wrapper de PREFIXO + wrapper de STRING compostos =="
gate "timeout 5 bash -c \"git add -A\" na JANELA PRINCIPAL BARRA (P3)"            2 "$(b 'timeout 5 bash -c "git add -A"')"
gate "env -C . bash -c \"git add -A\" na JANELA PRINCIPAL BARRA (P3)"             2 "$(b 'env -C . bash -c "git add -A"')"
gate "timeout 5 bash -c \"env FOO=1 git add -A\" na JANELA PRINCIPAL BARRA (P3, recursao)" 2 "$(b 'timeout 5 bash -c "env FOO=1 git add -A"')"
gate "timeout 5 bash -c \"git status\" PASSA (P3, nao e staging total)"           0 "$(b 'timeout 5 bash -c "git status"')"

echo
echo "== W1 (auditor, 12a revisao, rodada 14, lote 3, 2026-09-04): flags COM VALOR antes do -c (bash -o pipefail) =="
gate "bash -o pipefail -c \"git add -A\" BARRA (W1)"                              2 "$(b 'bash -o pipefail -c "git add -A"')"
gate "bash -eo pipefail -c \"git add -A\" BARRA (W1, bundle -e -o)"               2 "$(b 'bash -eo pipefail -c "git add -A"')"
gate "sh -o errexit -c \"git add -A\" BARRA (W1)"                                 2 "$(b 'sh -o errexit -c "git add -A"')"
gate "bash -o pipefail -c \"git status\" PASSA (W1, nao e staging total)"         0 "$(b 'bash -o pipefail -c "git status"')"
gate "bash --norc -c \"git add -A\" BARRA (W1, flag sem valor)"                   2 "$(b 'bash --norc -c "git add -A"')"

echo
echo "== R18 (auditor, 16a revisao, lote 3, 2026-09-04): source/./& viram ilegivel (arquivo opaco) =="
gate "via Bash, source x.sh BARRA (R18, arquivo opaco)"                    2 "$(b 'source x.sh')"
gate "via Bash, . x.sh BARRA (R18, arquivo opaco)"                         2 "$(b '. x.sh')"
# `& x.ps1` passou a PASSAR em 2026-09-22: o alvo literal do call operator e
# analisado como comando comum, igual `bash ./x.sh` (D17). O que o R18 queria
# barrar — alvo que nao se le — segue barrando na secao "call operator" abaixo.
gate "via PowerShell, & x.ps1 PASSA (alvo literal, igual bash ./x.sh)"      0 "$(p '& x.ps1')"
# contraprova: em Bash, '&' sozinho e SEPARADOR de comando (K1, rodada 6) —
# nao pode super-bloquear so porque agora '&' vira ilegivel em PowerShell.
gate "contraprova: via Bash, echo hi & git status PASSA (R18, & e separador)" 0 "$(b 'echo hi & git status')"

echo
echo "== rodada 19 (lote 3): &{...} colado ao scriptblock atravessa o gate =="
# `extrairPrimeiroToken` tokenizava por \S+ e nao tratava '{' como fronteira:
# o primeiro token de '&{git add -A}' saia '&{git' inteiro, que nunca batia
# com o 'exe === "&"' do R18 acima — o '&' colado ao '{' escapava da checagem
# de call operator, e 'git add -A' escondido no scriptblock passava batido.
gate "&{git add -A} BARRA (colado, sem espaco nenhum)"     2 "$(p '&{git add -A}')"
gate "&{ git add -A } BARRA (espaco so por dentro)"        2 "$(p '&{ git add -A }')"
gate "& {git add -A} BARRA (espaco so antes do '{', ja passava)" 2 "$(p '& {git add -A}')"

echo
echo "== call operator com alvo literal (2026-09-22): analisa o resto como comando comum =="
gate '& "C:\Program Files\nodejs\node.exe" --version PASSA (caminho citado)' 0 "$(p '& "C:\Program Files\nodejs\node.exe" --version')"
gate "& 'C:\\x\\node.exe' --version PASSA (aspas simples)"                    0 "$(p "& 'C:\\x\\node.exe' --version")"
gate '& node.exe -e "console.log($x)" PASSA (variavel no argumento, nao no alvo)' 0 "$(p '& node.exe -e "console.log($x)"')"
gate '& git add -A BARRA (pelo git, nao pelo &)'                              2 "$(p '& git add -A')"
gate '& "C:\Program Files\Git\cmd\git.exe" add -A BARRA (git por caminho)'   2 "$(p '& "C:\Program Files\Git\cmd\git.exe" add -A')"
gate '& $exe add -A BARRA (alvo variavel)'                                   2 "$(p '& $exe add -A')"
gate '& "$dir\git.exe" add -A BARRA (variavel dentro das aspas duplas)'      2 "$(p '& "$dir\git.exe" add -A')"
gate '& (Get-Command git) add -A BARRA (subexpressao)'                       2 "$(p '& (Get-Command git) add -A')"
echo "== variavel so no diretorio do alvo (2026-10-09): analisa pelo nome literal do arquivo =="
gate '& "$t\trocar.ps1" estado PASSA (variavel so no diretorio)'            0 "$(p '& "$t\trocar.ps1" estado')"
gate '& "${env:TEMP}\x.ps1" PASSA (variavel de ambiente no diretorio)'      0 "$(p '& "${env:TEMP}\x.ps1"')"
gate '& "$t\x.ps1"; git add -A BARRA (pelo git do segmento seguinte)'      2 "$(p '& "$t\x.ps1"; git add -A')"
gate '& "$dir\$exe" add -A BARRA (variavel no nome do arquivo)'            2 "$(p '& "$dir\$exe" add -A')"
gate '& "$t" estado BARRA (so variavel, sem nome literal)'                 2 "$(p '& "$t" estado')"
gate '& "$(gerar)\x.ps1" BARRA (substituicao no diretorio)'                2 "$(p '& "$(gerar)\x.ps1"')"
gate '& "$t\git.cmd" add -A BARRA (so .ps1 libera; revisao de seguranca)'   2 "$(p '& "$t\git.cmd" add -A')"
gate '& "$t\GIT.EXE" add -A BARRA (maiusculas)'                            2 "$(p '& "$t\GIT.EXE" add -A')"
gate '& "$t\git.exe " add -A BARRA (espaco no fim do nome)'                2 "$(p '& "$t\git.exe " add -A')"
gate '. x.ps1 BARRA (dot-source continua opaco)'                             2 "$(p '. x.ps1')"
# contraprovas de super-bloqueio: chave/parenteses DENTRO de aspas nao muda
# nada — a mensagem/argumento continua UMA palavra so, igual antes.
gate 'contraprova: git commit -m "fix {json} parse" PASSA' 0 "$(b 'git commit -m "fix {json} parse"')"
gate 'contraprova: git commit -m "a (b) c" PASSA'           0 "$(b 'git commit -m "a (b) c"')"

echo "== R20 (auditor, 18a revisao, lote 3, 2026-09-04): nome de comando CITADO na posicao de comando =="
# O `!tok.q` de `ehComando` valia tambem na posicao de comando: `"git" add -A`
# saia com exit 0 enquanto `git add -A` puro saia 2.
gate 'JANELA PRINCIPAL: "git" add -A BARRA (R20)'         2 "$(b '"git" add -A')"
gate 'JANELA PRINCIPAL: "git" commit -a -m x BARRA (R20)' 2 "$(b '"git" commit -a -m x')"
gate 'via PowerShell: & "git" add -A BARRA (R20)'         2 "$(p '& "git" add -A')"
# Contraprovas: o nome citado como ARGUMENTO (fora da posicao de comando)
# continua NAO virando comando — e por isso que o `!tok.q` existe.
gate 'contraprova R20: git commit -m "roda o git add depois" PASSA' 0 "$(b 'git commit -m "roda o git add depois"')"
gate 'contraprova R20: echo "gitignore" PASSA'                      0 "$(b 'echo "gitignore"')"

echo
echo "== R21 (rodada 15, lote 4, 2026-09-04): wrapper CITADO na posicao de comando =="
# `posicaoDeComando` usava `!tok.q` para pular wrappers, entao wrappers citados
# (tipo `"env" FOO=1 git add -A`) nunca eram reconhecidos — a posicao de comando
# ficava apontando para o "env" citado em vez de pulá-lo e continuar. Resultado:
# o `git add -A` que vinha depois escapava da deteccao.
gate 'JANELA PRINCIPAL: "env" FOO=1 git add -A BARRA (R21)'       2 "$(b '"env" FOO=1 git add -A')"
gate 'JANELA PRINCIPAL: "sudo" -u x git add -A BARRA (R21)'       2 "$(b '"sudo" -u x git add -A')"
# Contraprova: wrapper citado como ARGUMENTO (nao no inicio) continua saindo 0.
# Exemplo: `grep -rn "env FOO=1 git add" docs/` — "env" ali e padrao de busca,
# nunca comando de verdade.
gate 'contraprova R21: grep -rn "env FOO=1 git add" docs/ PASSA'  0 "$(b 'grep -rn "env FOO=1 git add" docs/')"

echo
echo "== 1.11 multihost: citacao preserva semantica de argumento e -- encerra opcoes =="
gate 'git add "-A" BARRA (opcao real citada)'                   2 "$(b 'git add "-A"')"
gate 'git "add" -A BARRA (subcomando real citado)'              2 "$(b 'git "add" -A')"
gate 'bash -c "git status; git add -A" BARRA (segundo comando)' 2 "$(b 'bash -c "git status; git add -A"')"
gate 'git add -- "-A" PASSA (pathspec depois de --)'           0 "$(b 'git add -- "-A"')"
gate 'git add -- "-u" PASSA (pathspec depois de --)'           0 "$(b 'git add -- "-u"')"
gate 'git commit -m "-a" PASSA (valor de -m)'                  0 "$(b 'git commit -m "-a"')"
gate 'git commit -m "--all" PASSA (valor de -m)'               0 "$(b 'git commit -m "--all"')"

echo
echo "== D1 (zerar-issues-4, #258): corpo de heredoc nao-interpretador e dado =="
# Estes casos usam `bml`, nao `b`: o comando tem QUEBRA DE LINHA, e quebra crua
# dentro de string JSON e caractere de controle. Com `b`, o payload nao parseia,
# o gate sai 0 sem avaliar nada, e o caso passa verde contra o gate defeituoso
# -- foi exatamente assim que a primeira tentativa desta tarefa ficou 113/113
# com a correcao anulada. `conferir-mutacao.cjs` pegou; a bateria nao.
gate "(a) cat <<'EOF' com prosa '(2 B). Ele sobe.' no corpo" 0 "$(bml "$(printf 'cat > /tmp/x.md <<%sEOF%s\nMedido (folga de 2 B). Ele sobe.\nEOF' "'" "'")")"
gate "(b) o mesmo, seguido de gh issue create" 0 "$(bml "$(printf 'cat > /tmp/x.md <<%sEOF%s\nMedido (folga de 2 B). Ele sobe.\nEOF\ngh issue create --body-file /tmp/x.md' "'" "'")")"
gate "(c) corpo citando staging em massa e dado, nao comando" 0 "$(bml "$(printf 'cat > /tmp/x.md <<%sEOF%s\ntexto explicando git add -A\nEOF' "'" "'")")"
gate "(d) corpo com crase, \$(...), \$VAR e pipe" 0 "$(bml "$(printf 'cat > /tmp/x.md <<%sEOF%s\n`x` $(echo y) $VAR a | b\nEOF' "'" "'")")"
gate "(e) bash <<'EOF' com staging em massa no corpo BARRA" 2 "$(bml "$(printf 'bash <<%sEOF%s\ngit add -A\nEOF' "'" "'")")"
gate "(f) staging em massa nu continua barrando" 2 "$(b 'git add -A')"
gate "(g) heredoc sem linha de fechamento nao trava o gate" 0 "$(bml "$(printf 'cat <<%sEOF%s\nconteudo incompleto\nls -la' "'" "'")")"

echo
echo "== a mascara de heredoc nao pode ABRIR o gate (auditoria do zerar-issues-4) =="
# Estes oito casos passavam no gate ANTES desta mascara existir e voltaram a
# passar depois da primeira versao dela -- `git add -A` atravessando por causa
# de um `<<` que nao era operador de heredoc, ou de um corpo que o bash expande.
# Medidos contra `git archive 14c471ed | hooks/gate-staging-total.cjs`: todos
# davam exit 2 na base. Falha aqui e regressao de seguranca, nao de estilo.

gate "<< dentro de aspas duplas nao inicia heredoc" 2 "$(bml "$(printf 'echo \"a << b\"\ngit add -A')")"
gate "<< dentro de aspas simples nao inicia heredoc" 2 "$(bml "$(printf 'echo %sa << b%s\ngit add -A' "'" "'")")"
gate "<< em comentario nao inicia heredoc" 2 "$(bml "$(printf '# ver << abaixo\ngit add -A')")"
# As duas de cima passavam so porque o delimitador ficava ABERTO. Com o
# delimitador CITADO e FECHADO em linha propria, a condicao 3 nao cobre mais:
# so a varredura de operador cobre. Medido em 2026-09-15 -- 14c471ed barrava,
# o HEAD do lote (com a varredura definida e nunca chamada) deixava passar.
gate "<< CITADO e FECHADO dentro de aspas nao inicia heredoc" 2 "$(bml "$(printf 'echo "x <<%sEOF%s"\ngit add -A\nEOF' "'" "'")")"
gate "<< CITADO e FECHADO em comentario nao inicia heredoc" 2 "$(bml "$(printf '# ver <<%sEOF%s abaixo\ngit add -A\nEOF' "'" "'")")"
gate "<< em aspas, com git commit -a depois" 2 "$(bml "$(printf 'echo \"x << y\"\ngit commit -am \"z\"')")"
gate "linha de fechamento FALSA nao valida o heredoc" 2 "$(bml "$(printf 'echo \"a << b\"\ngit add -A\nb\"')")"
# Heredoc ABERTO de varias linhas: sem a condicao `fechado`, o corpo inteiro
# seria mascarado ate o fim do comando. Medido em 2026-09-15 desligando so ela:
# exit 2 com a condicao, exit 0 sem ela.
gate "heredoc ABERTO de varias linhas nao mascara o resto" 2 "$(bml "$(printf 'cat <<%sEOF%s\ngit add -A' "'" "'")")"
gate "corpo de heredoc NAO citado expande e vira comando" 2 "$(bml "$(printf 'cat <<EOF\n$(git add -A)\nEOF')")"
gate "heredoc nu gravado em script e executado adiante" 2 "$(bml "$(printf 'cat <<EOF > x.sh\ngit add -A\nEOF\nbash x.sh')")"
gate "heredoc citado gravado em script e executado adiante" 2 "$(bml "$(printf 'cat <<%sEOF%s > x.sh\ngit add -A\nEOF\nbash x.sh' "'" "'")")"

# O redirecionamento pode vir ANTES do `<<`. A primeira versao lia a linha a
# partir do `<<` e nao via o `> x.sh` -- nono desvio da auditoria, medido em
# 2026-09-15: 14c471ed barrava (exit 2) e o HEAD do lote deixava passar.
gate "redirecionamento ANTES do << tambem e executado adiante" 2 "$(bml "$(printf 'cat > x.sh <<%sEOF%s\ngit add -A\nEOF\nbash x.sh' "'" "'")")"
gate "...e quando o script roda por ./x.sh" 2 "$(bml "$(printf 'cat > x.sh <<%sEOF%s\ngit add -A\nEOF\nchmod +x x.sh && ./x.sh' "'" "'")")"

# Contraponto: o arquivo CITADO adiante, e nao executado, continua sendo dado.
# E o caso (b) da Issue #258 -- gravar corpo de issue e passar por --body-file.
gate "arquivo so CITADO adiante (--body-file) continua dado" 0 "$(bml "$(printf 'cat > x.md <<%sEOF%s\nTexto que menciona git add -A ao explicar o cache.\nEOF\ngh issue create --body-file x.md' "'" "'")")"

# PowerShell nao tem heredoc nenhum, e o gate roda a mesma mascara nas duas
# ferramentas. Esta e a ferramenta primaria desta maquina (R3).
gate "PowerShell: << em aspas nao esconde git add -A" 2 "$(pml "$(printf 'Write-Host \"a << b\"\ngit add -A')")"
gate "PowerShell: << em comentario nao esconde git add -A" 2 "$(pml "$(printf '# compara a << b\ngit add -A')")"

echo
echo "== bypass por palavra reservada (#309): posicaoDeComando pulando do/then/else/elif/while/until/if/! =="
gate "for t in x; do bash -c \"git add -A\"; done BARRA (#309, do)"        2 "$(b 'for t in x; do bash -c "git add -A"; done')"
gate "if true; then bash -c \"git add -A\"; fi BARRA (#309, then)"        2 "$(b 'if true; then bash -c "git add -A"; fi')"
gate "while true; do bash -c \"git add -A\"; done BARRA (#309, while/do)" 2 "$(b 'while true; do bash -c "git add -A"; done')"
gate "! bash -c \"git add -A\" BARRA (#309, !)"                           2 "$(b '! bash -c "git add -A"')"
gate "{ bash -c \"git add -A\"; } BARRA (#309, controle: ja passava)"     2 "$(b '{ bash -c "git add -A"; }')"
gate "if true; then git status; fi PASSA (#309, regressao: nao staging total)" 0 "$(b 'if true; then git status; fi')"

echo
echo "== coproc (#309, revisao): mesmo bypass — coproc sem nome nao entrava em PALAVRAS_RESERVADAS =="
gate "coproc git add -A BARRA (coproc (#309, revisao))" 2 "$(b 'coproc git add -A')"

echo
echo '== (#309) bash "$t" como ultimo argumento: variavel citada com aspas DUPLAS =='
# Os tres primeiros casos "BARRA" batem mesmo com conteudo generico
# ("gh issue close 12"): este gate trata conteudo ILEGIVEL do wrapper como
# `{incerto:true}` — bloqueia por precaucao (pode esconder `git add -A`),
# independente do texto de dentro. So o ultimo caso ("for t in x; do bash -c
# ...; done") precisa de conteudo LEGIVEL que bata com `git add -A` de
# verdade — com "gh issue close 12" (legivel, sem variavel) ele passa exit 0
# aqui, porque staging-total so olha para `git add -A`/`commit -a` (medido).
gate 'bash "$t" PASSA (#309, caminho de script — nao mais ilegivel)'          0 "$(b 'bash "$t"')"
gate 'bash "${t}" PASSA (#309, chaves)'                                       0 "$(b 'bash "${t}"')"
gate 'bash "$t" 2>&1 PASSA (#309, redirecionamento nao conta)'                0 "$(b 'bash "$t" 2>&1')"
gate 'bash "$t" > log PASSA (#309, redirecionamento nao conta)'               0 "$(b 'bash "$t" > log')"
gate 'for t in $(grep -l x y.sh); do bash "$t"; done PASSA (#309, padrao real de bateria)' 0 "$(b 'for t in $(grep -l x y.sh); do bash "$t"; done')"
gate 'bash "$f" "gh issue close 12" BARRA (#309, mais argumento depois — incerto)' 2 "$(b 'bash "$f" "gh issue close 12"')"
gate 'bash $t BARRA (#309, sem aspas — incerto)'                              2 "$(b 'bash $t')"
gate 'bash "$t" x BARRA (#309, mais argumento depois — incerto)'              2 "$(b 'bash "$t" x')"
gate 'for t in x; do bash -c "git add -A"; done BARRA (#309, controle T1 adaptado: git add -A)' 2 "$(b 'for t in x; do bash -c "git add -A"; done')"

echo
echo '== variavel citada + resto literal de caminho (2026-09-22, hook do Warp) =='
gate 'bash "$P/on-stop.sh" PASSA (resto literal depois de separador)'           0 "$(b 'bash "$P/on-stop.sh"')"
gate 'bash "${P}/x.sh" 2>&1 PASSA (chaves + redirecionamento)'                   0 "$(b 'bash "${P}/x.sh" 2>&1')"
gate 'bash "$P/$Q" BARRA (segunda variavel no resto)'                             2 "$(b 'bash "$P/$Q"')"
gate 'bash "$P/$(id)" BARRA (substituicao no resto)'                              2 "$(b 'bash "$P/$(id)"')"
gate 'bash "$P/x.sh" y BARRA (mais argumento depois)'                             2 "$(b 'bash "$P/x.sh" y')"
gate 'bash "$1/x.sh" BARRA (posicional nao e identificador)'                      2 "$(b 'bash "$1/x.sh"')"
# `"$P"/x.sh` e a mesma palavra que `"$P/x.sh"` para o bash (sem split: a
# variavel esta citada e o resto e literal) — `textoAPartir` ja junta as duas.
gate 'bash "$P"/x.sh PASSA (mesma palavra que "$P/x.sh")'                         0 "$(b 'bash "$P"/x.sh')"
gate 'bash "$P"$Q BARRA (segunda variavel colada, fora das aspas)'                2 "$(b 'bash "$P"$Q')"

echo
echo "== pipe com stderr (|&) (#309, revisao 2) =="
# `|&` (achado 1): mesmo conserto de gate-fechar-issue.cjs, aqui via
# `segmentosComAspas` (hooks/lib/cwd-efetivo.cjs), que este gate usa para
# segmentar. Medido na revisao de 2026-09-22, antes do conserto: exit 0 —
# inclusive na origin/main.
gate "echo hi |& git add -A BARRA (pipe com stderr (|&) (#309, revisao 2))" 2 "$(b 'echo hi |& git add -A')"

echo
echo "== continuacao de linha dentro da string (#309, revisao 2) =="
# Achado 2: mesmo conserto de `desempacota()` em tokens-comando.cjs — a
# contrabarra+LF dentro de `bash -c "..."` colapsa antes de reprocessar.
# Medido na revisao de 2026-09-22, antes do conserto: exit 0 — inclusive na
# origin/main.
gate 'bash -c "git add \<LF>-A" BARRA (continuacao de linha dentro da string (#309, revisao 2))' 2 "$(bml "$(printf 'bash -c "git add \\\n-A"')")"

echo
echo "== continuacao de linha no topo (#309, revisao 2) =="
# Tarefa 13, o buraco que a tarefa 12 deixou de fora: o texto de NIVEL
# SUPERIOR nunca passava pelo colapso de continuacao de linha, so o INTERNO
# de um wrapper de string passava (tarefa 12). `\<LF>` cru fora de wrapper
# virava fronteira de segmento incondicional em `segmentosComAspas`
# (cwd-efetivo.cjs, que este gate usa via `cwdPorSegmento`), partindo
# `git add` de `-A` em dois segmentos que isolados nao batem no padrao.
# Medido, ANTES deste conserto (2026-09-22): exit 0.
gate 'git add \<LF>-A BARRA, sem wrapper (continuacao de linha no topo (#309, revisao 2))' 2 "$(bml "$(printf 'git add \\\n-A')")"

echo
echo "== continuacao de linha: paridade e aspas (#309, revisao 3) =="
# Tarefa 14, caso equivalente ao de `testa-gate-fechar-issue.sh` — mesma
# `colapsaContinuacaoDeLinhaNoTopo` (tokens-comando.cjs), aqui chamada por
# `segmentosComAspas` (cwd-efetivo.cjs), caminho de codigo DIFERENTE do
# `gate-fechar-issue.cjs`. Ver o docblock de `colapsaContinuacaoDeLinha` para
# o mecanismo completo.

# (sa) REGRESSAO (achado 1): duas contrabarras NAO colapsam (corrida par —
# a 1a escapa a 2a, o LF sobra como fronteira de comando de verdade). Medido
# direto em `segmentosComAspas` (2026-09-22): a versao anterior (regex
# cega) fundia tudo num segmento so ("echo hi \git add -A", escondendo o
# `git add -A` dentro de um segmento que comeca com `echo`); a desta tarefa
# separa em dois segmentos, o segundo sendo `git add -A` sozinho.
gate 'echo hi \\<LF>git add -A BARRA (continuacao de linha, duas contrabarras NAO colapsam (#309, revisao 3))' 2 "$(bml "$(printf 'echo hi \\\\\ngit add -A')")"

echo
echo "== continuacao de linha: buraco do apostrofo em aspas duplas (#309, revisao 3) =="
# (sb) BURACO ANTIGO (achado 2): a mascara `/'[^']*'/g` da versao anterior
# nao sabia de aspas DUPLAS — pareava QUALQUER apostrofo solto em QUALQUER
# lugar do texto com o proximo que aparecesse depois, mesmo em trechos
# citados DIFERENTES ("it's" de um --m e "don't" de um -- depois). Medido
# direto em `segmentosComAspas` (2026-09-22): a versao anterior partia em
# TRES segmentos ("git add \\" e "-A -- ..." separados, nenhum com o padrao
# completo); a desta tarefa funde certo em dois, o segundo sendo
# `git add -A -- "don't skip"` completo.
gate 'git commit -m "its a test" && git add \<LF>-A -- "dont skip" BARRA (apostrofo solto em aspas duplas (#309, revisao 3))' 2 "$(bml "$(printf 'git commit -m "it'"'"'s a test" && git add \\\n-A -- "don'"'"'t skip"')")"

echo
echo "== saidas de emergencia =="
saida=$(printf '%s' "$(b 'git add -A')" | RAINFOREST_GATE_OFF=1 node "$GATE" 2>&1); rc=$?
if [ "$rc" = 0 ]; then ok=$((ok+1)); echo "  ok   RAINFOREST_GATE_OFF=1 libera (exit 0)"
else falhou=$((falhou+1)); echo "  FALHA RAINFOREST_GATE_OFF nao liberou (exit $rc)"; fi

touch "$R/.rainforest-gate-off"
gate ".rainforest-gate-off presente NAO libera o repo (#417)"   2 "$(b 'git add -A')"
rm "$R/.rainforest-gate-off"

echo
echo "== #403: aspas duplas DENTRO do campo avaliado chegam ao gate =="
# Com o payload montado por printf este JSON quebrava, o gate saia 0 por
# payload invalido, e um caso que esperasse 0 ficava verde sem ser olhado.
gate "comando com aspas duplas no campo: git add -A barra" 2 "$(b 'git commit -m "msg com \"aspas\"" && git add -A')"

echo "== #456: nome de executavel em outra caixa/extensao, espaco no fim, e iex de pipeline =="
gate "via PowerShell: git.cmd add -A barra (#456)"                           2 "$(p 'git.cmd add -A')"
gate "via PowerShell: GIT.EXE add -A barra (#456)"                           2 "$(p 'GIT.EXE add -A')"
gate "via PowerShell: nome com espaco no fim (\"git.exe \") barra (#456)"    2 "$(p '& "C:\x\git.exe " add -A')"
gate "via PowerShell: script com a saida em | iex barra (#456)"              2 "$(p '& "C:\x\x.ps1" | iex')"
gate "via PowerShell: script sem iex passa (#456, controle)"                 0 "$(p '& "C:\x\x.ps1"')"
gate "via PowerShell: iex como argumento do Select-String passa (#456, controle)" 0 "$(p 'Get-Content f.txt | Select-String iex')"
gate "via PowerShell: GIT.EXE status passa (#456, controle)"                0 "$(p 'GIT.EXE status --porcelain')"

echo
echo "== gates-sem-ruido D6: script não-shell escrito por heredoc =="
# O corpo grava um .cjs/.py e o proprio comando o executa com node/python. O
# gate lia o corpo como texto: `git` dentro de string JS barrava. A contrabarra
# da regex vem de printf, nao de heredoc (contrabarra some em heredoc de teste).
hd() { printf '%s\n' "$@"; }
BS=$(printf '\\')
RX="const m=s.match(/([a-z0-9-]+${BS}.(cjs|cmd))/i);"
gate "heredoc citado com regex gravado em .cjs e executado por node PASSA (D6)" 0 "$(b "$(hd "cat > t.cjs <<'EOF'" "$RX" "EOF" "node t.cjs")")"
gate "o mesmo corpo gravado em .py e executado por python PASSA (D6)"            0 "$(b "$(hd "cat > t.py <<'EOF'" "$RX" "EOF" "python t.py")")"
gate "corpo JS com execSync('git status') executado por node PASSA (D6)"        0 "$(b "$(hd "cat > t.cjs <<'EOF'" "execSync('git status');" "EOF" "node t.cjs")")"
gate "corpo JS com 'digit add -A' em string executado por node PASSA (D6)"       0 "$(b "$(hd "cat > t.cjs <<'EOF'" "console.log('digit add -A');" "EOF" "node t.cjs")")"
gate "corpo JS com execSync('git add -A') executado por node BARRA (D6)"         2 "$(b "$(hd "cat > t.cjs <<'EOF'" "execSync('git add -A');" "EOF" "node t.cjs")")"
gate "corpo py com os.system(\"git commit -am x\") executado por python3 BARRA (D6)" 2 "$(b "$(hd "cat > t.py <<'EOF'" 'os.system("git commit -am x")' "EOF" "python3 t.py")")"
gate "o MESMO corpo do regex executado por bash t.cjs BARRA (D6, shell segue inteiro)" 2 "$(b "$(hd "cat > t.cjs <<'EOF'" "$RX" "EOF" "bash t.cjs")")"
gate "o MESMO corpo do regex executado por ./t.cjs BARRA (D6)"                  2 "$(b "$(hd "cat > t.cjs <<'EOF'" "$RX" "EOF" "chmod +x t.cjs && ./t.cjs")")"
gate "corpo do regex executado por node t.cjs; bash t.cjs BARRA (D6)"           2 "$(b "$(hd "cat > t.cjs <<'EOF'" "$RX" "EOF" "node t.cjs; bash t.cjs")")"
gate "heredoc SEM aspas com \$(git add -A) executado por node BARRA (D6)"        2 "$(b "$(hd "cat > t.cjs <<EOF" '$(git add -A)' "EOF" "node t.cjs")")"

echo "== rodada 17 (#724, #722): continuacao, stdin, copia, lista e operador colado =="
gate "#724 continuacao esconde git add -A barra"       2 "$(b "$(hd "cat <<'A' \\" "> /dev/null; git add -A" "x" "A")")"
gate "#724 continuacao com corpo de dado passa"         0 "$(b "$(hd "cat <<'A' \\" "> nota.md" "git add -A" "A")")"
# D7: operador colado ao nome do arquivo.
gate "operador colado: bash t.sh; true barra"           2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash t.sh; true")")"
gate "operador colado: bash t.sh;true barra"            2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash t.sh;true")")"
gate "digito so e descritor no comeco: bash t2>log barra" 2 "$(b "$(hd "cat > t2 <<'EOF'" "git add -A" "EOF" "bash t2>log")")"
# D2/D4: stdin, pipe de cat e redirecionamento antes do alvo.
gate "#722 sh < t.cjs barra"                            2 "$(b "$(hd "cat > t.cjs <<'EOF'" "git add -A" "EOF" "sh < t.cjs")")"
gate "#722 sh <t.cjs colado barra"                      2 "$(b "$(hd "cat > t.cjs <<'EOF'" "git add -A" "EOF" "sh <t.cjs")")"
gate "#722 < t.cjs sh barra"                            2 "$(b "$(hd "cat > t.cjs <<'EOF'" "git add -A" "EOF" "< t.cjs sh")")"
gate "#722 sh 2>&1 < t.cjs barra"                       2 "$(b "$(hd "cat > t.cjs <<'EOF'" "git add -A" "EOF" "sh 2>&1 < t.cjs")")"
gate "#722 sudo sh < t.cjs barra"                       2 "$(b "$(hd "cat > t.cjs <<'EOF'" "git add -A" "EOF" "sudo sh < t.cjs")")"
gate "#722 cat t.cjs | sh barra"                        2 "$(b "$(hd "cat > t.cjs <<'EOF'" "git add -A" "EOF" "cat t.cjs | sh")")"
gate "#722 node t.cjs; sh < t.cjs barra"                2 "$(b "$(hd "cat > t.cjs <<'EOF'" "git add -A" "EOF" "node t.cjs; sh < t.cjs")")"
gate "bash 2>&1 t.sh barra"                             2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash 2>&1 t.sh")")"
gate "bash 2>/dev/null t.sh barra"                      2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash 2>/dev/null t.sh")")"
gate "cat < t.cjs | sh barra (revisao de seguranca)"    2 "$(b "$(hd "cat > t.cjs <<'EOF'" "git add -A" "EOF" "cat < t.cjs | sh")")"
gate "sh -s arg < t.cjs barra (revisao de seguranca)"   2 "$(b "$(hd "cat > t.cjs <<'EOF'" "git add -A" "EOF" "sh -s arg < t.cjs")")"
gate "bash /dev/stdin < t.sh barra (revisao de seguranca)" 2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash /dev/stdin < t.sh")")"
gate "node - arg < t.cjs barra (revisao de seguranca)"  2 "$(b "$(hd "cat > t.cjs <<'EOF'" "execSync('git add -A')" "EOF" "node - arg < t.cjs")")"
gate "python -s script.py < dados.txt passa"            0 "$(b "$(hd "cat > dados.txt <<'EOF'" "git add -A" "EOF" "python -s script.py < dados.txt")")"
gate "python script.py < dados.txt passa"               0 "$(b "$(hd "cat > dados.txt <<'EOF'" "git add -A" "EOF" "python script.py < dados.txt")")"
gate "cat dados.txt | node x.js passa"                  0 "$(b "$(hd "cat > dados.txt <<'EOF'" "git add -A" "EOF" "cat dados.txt | node x.js")")"
gate "sh x.sh < dados.txt passa"                        0 "$(b "$(hd "cat > dados.txt <<'EOF'" "git add -A" "EOF" "sh x.sh < dados.txt")")"
# D8: executor na propria linha do heredoc.
gate "D8 node na linha do heredoc barra"                2 "$(b "$(hd "cat > t.cjs <<'EOF' && node t.cjs" "execSync('git add -A')" "EOF")")"
gate "D8 gh --body-file na linha do heredoc passa"      0 "$(b "$(hd "cat > n.md <<'EOF' && gh issue create --title t --body-file n.md" "git add -A" "EOF")")"
# D3: copia e renomeacao.
gate "#722 cp t.cjs x.sh && bash x.sh barra"            2 "$(b "$(hd "cat > t.cjs <<'EOF'" "git add -A" "EOF" "cp t.cjs x.sh && bash x.sh")")"
gate "#722 cat t.cjs > x.sh && bash x.sh barra"         2 "$(b "$(hd "cat > t.cjs <<'EOF'" "git add -A" "EOF" "cat t.cjs > x.sh && bash x.sh")")"
gate "#722 cp t.cjs a; mv a b.sh; bash b.sh barra"      2 "$(b "$(hd "cat > t.cjs <<'EOF'" "git add -A" "EOF" "cp t.cjs a; mv a b.sh; bash b.sh")")"
gate "#722 node t.cjs; cp t.cjs x.sh; bash x.sh barra"  2 "$(b "$(hd "cat > t.cjs <<'EOF'" "git add -A" "EOF" "node t.cjs; cp t.cjs x.sh; bash x.sh")")"
gate "D8 cp na linha do heredoc e bash depois barra"    2 "$(b "$(hd "cat > t.cjs <<'EOF' && cp t.cjs x.sh" "git add -A" "EOF" "bash x.sh")")"
gate "cp nota.md copia.md passa"                        0 "$(b "$(hd "cat > nota.md <<'EOF'" "git add -A" "EOF" "cp nota.md copia.md")")"
# D5: comando em lista de strings.
gate "#722 spawnSync('git',['add','-A']) executado por node barra" 2 "$(b "$(hd "cat > t.cjs <<'EOF'" "require('child_process').spawnSync('git',['add','-A'])" "EOF" "node t.cjs")")"
gate "#722 subprocess.run([\"git\", \"add\", \"-A\"]) executado por python barra" 2 "$(b "$(hd "cat > t.py <<'EOF'" 'subprocess.run(["git", "add", "-A"])' "EOF" "python t.py")")"
gate "lista em varias linhas executada por node barra"  2 "$(b "$(hd "cat > t.cjs <<'EOF'" "spawnSync('git', [" "  'add', '-A'])" "EOF" "node t.cjs")")"
gate "spawnSync('git',['status']) executado por node passa" 0 "$(b "$(hd "cat > t.cjs <<'EOF'" "require('child_process').spawnSync('git',['status'])" "EOF" "node t.cjs")")"
# Revisao 1: flag com valor, pipe encadeado, caminho, -c, tee, git.exe, '-' de dado.
gate "R1 bash -o pipefail < t.sh barra"                 2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash -o pipefail < t.sh")")"
gate "R1 bash -O extglob t.sh barra"                    2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash -O extglob t.sh")")"
gate "R1 python -W ignore t.py barra"                   2 "$(b "$(hd "cat > t.py <<'EOF'" "os.system('git add -A')" "EOF" "python -W ignore t.py")")"
gate "R1 cat < t.sh > x.sh; bash x.sh barra"            2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "cat < t.sh > x.sh; bash x.sh")")"
gate "R1 cat t.sh | head -n 5 | bash barra"             2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "cat t.sh | head -n 5 | bash")")"
gate "R1 cat t.sh | { sh; } barra"                      2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "cat t.sh | { sh; }")")"
gate "R1 sed s/z/y/ t.sh | bash barra"                  2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "sed s/z/y/ t.sh | bash")")"
gate "R1 \$PWD/t.sh barra"                              2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" 'chmod +x t.sh; $PWD/t.sh')")"
gate "R1 ../t.sh barra"                                 2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "mkdir d; cd d; ../t.sh")")"
gate "R1 bash -c 'bash t.sh' barra"                     2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash -c 'bash t.sh'")")"
gate "R1 tee t.sh <<EOF > /dev/null barra"              2 "$(b "$(hd "tee t.sh <<'EOF' > /dev/null" "git add -A" "EOF" "bash t.sh")")"
gate "R1 cat>t.sh<<EOF barra"                           2 "$(b "$(hd "cat>t.sh<<'EOF'" "git add -A" "EOF" "bash t.sh")")"
gate "R1 cat >| t.sh barra"                             2 "$(b "$(hd "cat >| t.sh <<'EOF'" "git add -A" "EOF" "bash t.sh")")"
gate "R1 spawnSync('git.exe',...) barra"                2 "$(b "$(hd "cat > t.cjs <<'EOF'" "spawnSync('git.exe',['add','-A'])" "EOF" "node t.cjs")")"
gate "R1 spawnSync('git', /*x*/ [...]) barra"           2 "$(b "$(hd "cat > t.cjs <<'EOF'" "spawnSync('git', /*x*/ ['add','-A'])" "EOF" "node t.cjs")")"
gate "R1 Deno.Command('git',{args:[...]}) barra"        2 "$(b "$(hd "cat > t.ts <<'EOF'" "new Deno.Command('git',{args:['add','-A']})" "EOF" "deno run t.ts")")"
gate "R1 cat d.txt | node tool.cjs - passa"            0 "$(b "$(hd "cat > d.txt <<'EOF'" "git add -A" "EOF" "cat d.txt | node tool.cjs -")")"
gate "R1 python3 tool.py - < d.txt passa"               0 "$(b "$(hd "cat > d.txt <<'EOF'" "git add -A" "EOF" "python3 tool.py - < d.txt")")"
# Revisao 1, preexistentes da lib: linha logica de verdade e << que nao e operador.
gate "R1 contrabarra escapada fecha a linha barra"      2 "$(b "$(hd "cat <<'A' \\\\" "A" "git add -A" "A")")"
gate "R1 contrabarra em comentario nao continua barra"  2 "$(b "$(hd "cat <<'A' # c \\" "A" "git add -A" "A")")"
gate "R1 aspa multilinha na abertura barra"             2 "$(b "$(hd "cat <<'A' \"x" "\" ; git add -A" "corpo" "A")")"
gate "R1 \${x:-<<'A'} nao abre heredoc barra"           2 "$(b "$(hd "echo \${x:-<<'A'}" "git add -A" "A")")"
gate "R2 controle: \${x:-\"}\"<<'A'} barra"              2 "$(b "$(hd "echo \${x:-\"}\"<<'A'}" "git add -A" "A")")"
gate "R2 find -exec ./t.sh barra"                       2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "find . -name x -exec ./t.sh ;")")"
gate "R2 xargs ../t.sh barra"                           2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "echo | xargs ../t.sh")")"
gate "R1 (true)#<<'A' e comentario barra"               2 "$(b "$(hd "(true)#<<'A'" "git add -A" "A")")"
gate "R1 node - <<'A' com execSync barra"               2 "$(b "$(hd "node - <<'A'" "require('child_process').execSync('git add -A')" "A")")"
gate "R1 python - <<'A' com os.system barra"            2 "$(b "$(hd "python - <<'A'" "import os; os.system('git add -A')" "A")")"
gate "R1 node - <<'A' com regex sem git passa"          0 "$(b "$(hd "node - <<'A'" "$RX" "A")")"
gate "R1 python script.py <<'A' com dado passa"         0 "$(b "$(hd "python script.py <<'A'" "texto" "A")")"
# Revisao 2: texto de -c/eval com operador dentro e tokenizado antes do corte por
# operador; e -c so e texto de comando depois de um shell.
gate "R2b bash -c 'cd . && bash t.sh' barra"             2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash -c 'cd . && bash t.sh'")")"
gate "R2b eval 'true; bash t.sh' barra"                  2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "eval 'true; bash t.sh'")")"
gate "R2b sudo sh -ec 'true | bash t.sh' barra"          2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "sudo sh -ec 'true | bash t.sh'")")"
gate "R2b grep -c 'bash t.sh' log.txt passa"             0 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "grep -c 'bash t.sh' log.txt")")"
gate "R2b su -c 'cd . && bash t.sh' root barra"         2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "su -c 'cd . && bash t.sh' root")")"
gate "R2b fish -c 'true; bash t.sh' barra"              2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "fish -c 'true; bash t.sh'")")"
gate "R2b git -c 'alias.x=!bash t.sh' x barra"          2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "git -c 'alias.x=!bash t.sh' x")")"
gate "R2b git bisect run sh -c '...; bash t.sh' barra"  2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "git bisect run sh -c 'true; bash t.sh'")")"
gate "R2b bash -c 'X=y sh < t.sh' barra"                2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash -c 'X=y sh < t.sh'")")"
gate "R2b eval 'X=y sh < t.sh' barra"                   2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "eval 'X=y sh < t.sh'")")"
gate "R2b su grep -c 'bash t.sh' barra"               2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "su grep -c 'true; bash t.sh'")")"
# Revisao 3: texto de -c/eval sem espaco, opcao entre -c e o texto, palavra reservada
# antes do executor, e o ramo de $'...' dentro de ${...}.
gate "R3b bash -c 'sh<t.sh' barra"                      2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash -c 'sh<t.sh'")")"
gate "R3b eval 'sh<t.sh;true' barra"                    2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "eval 'sh<t.sh;true'")")"
gate "R3b bash -c -e 'bash t.sh' barra"                 2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash -c -e 'bash t.sh'")")"
gate "R3b bash -c -- 'bash t.sh' barra"                 2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash -c -- 'bash t.sh'")")"
gate "R3b bash -c -o pipefail 'bash t.sh' barra"       2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash -c -o pipefail 'bash t.sh'")")"
gate "R3b bash -c +O extglob 'sh<t.sh' barra"           2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "bash -c +O extglob 'sh<t.sh'")")"
gate "R3b eval -- 'bash t.sh' barra"                  2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "eval -- 'bash t.sh'")")"
gate "R3b if true; then sh < t.sh; fi barra"            2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "if true; then sh < t.sh; fi")")"
gate "R3b for i in 1; do sh < t.sh; done barra"         2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "for i in 1; do sh < t.sh; done")")"
gate "R3b ! sh < t.sh barra"                            2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "! sh < t.sh")")"
gate "R3b then cp t.sh x.sh && bash x.sh barra"         2 "$(b "$(hd "cat > t.sh <<'EOF'" "git add -A" "EOF" "if true; then cp t.sh x.sh && bash x.sh; fi")")"
gate "R3b controle: then git commit -F m.txt passa"     0 "$(b "$(hd "cat > m.txt <<'EOF'" "git add -A" "EOF" "if true; then git commit -F m.txt; fi")")"
gate "R3b controle: \${x:-\$'\\''}<<'A' e heredoc passa" 0 "$(b "$(hd "echo \${x:-\$'\\''}<<'A'" "git add -A" "A")")"
# No gate o segmentador (#736) esconde a diferenca; a lib e medida direto: dentro de
# ${...}, $'\'' e ANSI-C e o << depois e heredoc de verdade (posicao 16).
pos_ansi="$(node -e "const h=require(process.argv[1]);const c=process.argv[2];process.stdout.write(JSON.stringify(h.posicoesDeOperadorHeredoc(c)))" "$SRC/hooks/lib/heredoc.cjs" "echo \${x:-\$'\\''}<<'A'")"
if [ "$pos_ansi" = "[16]" ]; then ok=$((ok+1)); echo "  ok   R3b lib: \$'...' dentro de \${...} e ANSI-C ($pos_ansi)"
else falhou=$((falhou+1)); echo "  FALHA R3b lib: \$'...' dentro de \${...} e ANSI-C: esperava [16], veio $pos_ansi"; fi

echo "== rodada 18 (#736): escape, \$'...' e comentario no segmentador =="
# D1: escape e $'...' do bash. Cada "barra" abaixo sai 0 na base e o bash roda a linha escondida.
gate "#736 \$'\\' engole o heredoc barra"                2 "$(b "$(hd "echo \$'${BS}' <<'A''" "git add -A" "A")")"
gate "#736 \$'\\' dentro de \${} barra"                   2 "$(b "$(hd "echo \${x:-\$'${BS}'}<<${BS}'A${BS}''}" "git add -A" "A")")"
gate "escape fora de aspas: echo \\' ; git add -A barra" 2 "$(b "echo ${BS}' ; git add -A")"
gate "controle: echo \\\$'a\\'; git add -A barra"         2 "$(b "echo ${BS}\$'a${BS}'; git add -A")"
gate "controle: echo \"\$'\"; git add -A barra"           2 "$(b "echo \"\$'\"; git add -A")"
gate "controle: echo 'a; git add -A' passa"              0 "$(b "echo 'a; git add -A'")"
gate "controle: echo \$'a; git add -A' passa"            0 "$(b "echo \$'a; git add -A'")"
gate "falso positivo da base, de volta pela D4: echo \$'a\\'; git add -A' barra" 2 "$(b "echo \$'a${BS}'; git add -A'")"
gate "falso positivo da base, de volta pela D4: echo \"a\\\"; git add -A\" barra" 2 "$(b "echo \"a${BS}\"; git add -A ; echo b\"")"
# D2: comentario e continuacao de linha.
gate "comentario com aspa: echo hi # don't barra"        2 "$(b "$(hd "echo hi # don't" "git add -A")")"
gate "comentario com aspa dupla barra"                   2 "$(b "$(hd 'echo hi # say "x' "git add -A")")"
gate "comentario com contrabarra no fim barra"           2 "$(b "$(hd "echo hi #x${BS}" "git add -A")")"
gate "bash -c com comentario e aspa barra"               2 "$(b "$(hd "bash -c \"echo hi # don't" "git add -A\"")")"
gate "controle: echo a#b'; git add -A' passa"            0 "$(b "echo a#b'; git add -A'")"
gate "controle: echo \$#'; git add -A' passa"            0 "$(b "echo \$#'; git add -A'")"
gate "controle: git add a.txt # sem -A barra"            2 "$(b "git add a.txt # sem -A")"
gate "controle: git status # add -A' x passa"            0 "$(b "git status # add -A' x")"
# D3: o dialeto chega ao segmentador.
gate "PowerShell comentario com aspa barra"              2 "$(p "$(hd "echo hi # don't" "git add -A")")"
gate "PowerShell crase escapa a aspa barra"              2 "$(p "echo \`'; git add -A")"
gate "PowerShell \$'a\\' nao e aspa barra"                2 "$(p "echo \$'a${BS}'; git add -A")"
gate "PowerShell bash -c com aspa dobrada barra"         2 "$(p "bash -c 'echo ${BS}''; git add -A'")"
gate "pwsh -Command com crase pelo bash barra"           2 "$(b "pwsh -Command \"echo ${BS}\`'; git add -A\"")"
gate "falso positivo da base, de volta pela D4: PowerShell \"a\`\"; ...\" barra" 2 "$(p "echo \"a\`\"; git add -A\"")"
gate "falso positivo da base, de volta pela D4: cmd /c \"echo a\\\" & ...\" barra" 2 "$(b "cmd /c \"echo a${BS}\" & git add -A\"")"
# Revisao de seguranca do commit 8ffea4b2 (D2 emendada): # que o shell nao le como comentario.
gate "PowerShell <# #> fecha no #> barra"                2 "$(p "echo <# x #>; git add -A")"
gate "PowerShell <# #> em duas linhas barra"             2 "$(p "$(hd "echo hi <# a" "b #>; git add -A")")"
gate "# dentro de crase nao passa da crase barra"        2 "$(b "echo \`echo #\`; git add -A")"
gate "# dentro de \${} nao passa da chave barra"          2 "$(b "echo \${x:-a #}; git add -A")"
gate "PowerShell # dentro de \${} barra"                  2 "$(p "echo \${a #}; git add -A")"
gate "\$(true)# e meio de palavra barra"                  2 "$(b "echo \$(true)#; git add -A")"
gate "<(true)# e meio de palavra barra"                  2 "$(b "cat <(true)#; git add -A")"
gate "continuacao antes do # junta a palavra barra"      2 "$(b "$(hd "echo a${BS}" "#x; git add -A")")"
gate "controle: PowerShell <# git add -A #> passa"       0 "$(p "echo <# git add -A #> hi")"
# Revisao de seguranca do commit a0b55385: $$ e o PID, e crase ou ${ incertos deixam o # neutro.
gate "\$\${ e PID e chave literal: # comenta barra"       2 "$(b "$(hd "echo \$\${ # don't" "git add -A")")"
gate "\$\$' e PID e aspa simples barra"                  2 "$(b "echo \$\$'a${BS}'; git add -A #'")"
gate "crase solta no corpo de bash <<EOF barra"          2 "$(b "$(hd "bash <<'EOF'" "\`" "EOF" "echo hi # don't" "git add -A")")"
gate "falso positivo da base, de volta pela D4: \$\$\$'a\\'; git add -A' barra" 2 "$(b "echo \$\$\$'a${BS}'; git add -A'")"
# Revisao de seguranca do commit bcd7e602: leitura exata de # em ${} e em crase; neutro so na incerteza.
gate "# em \${} e literal: aspa depois conta e passa"     0 "$(b "echo \${x:-#}'; git add -A; '")"
gate "# em crase fecha na crase: aspa depois conta e passa" 0 "$(b "echo \`echo #\`'; git add -A; '")"
gate "aspa dentro de \${} com # protege a chave barra"    2 "$(b "echo \${x:-# '}'}; git add -A")"
gate "crase em duas linhas com # barra"                  2 "$(b "$(hd "echo \`echo" "# x \`; git add -A")")"
gate "aspa no comentario dentro de crase barra"          2 "$(b "echo \`echo # a'\`; git add -A")"
# Revisao de seguranca do commit 6f2abe19: aninhamento em pilha, crase escapada e aspa aberta no fim.
gate "crase escapada nao fecha o comentario na crase barra" 2 "$(b "echo \`echo # ${BS}\`'\`; git add -A")"
gate "crase dentro de \${} manda no # barra"              2 "$(b "echo \${x:-\`echo # '\`}; git add -A")"
gate "aspa aberta no fim: o texto depois dela e analisado barra" 2 "$(b "echo \"a${BS}${BS}${BS}\"; git add -A")"
# Revisao de seguranca do commit 8a5bdc2c: a crase fecha o que abriu depois dela.
gate "crase fecha o \$( aberto dentro dela barra"         2 "$(b "echo \`echo \$(echo # \`; git add -A")"
gate "crase fecha o \${ aberto dentro dela barra"         2 "$(b "echo \`echo \${x:-# \`; git add -A")"
# Revisao do fluxo (revisor, rodada 18): redirecionamento antes do comando, espaco do bash, aritmetica, <# no meio.
gate "<<\\; antes do comando barra"                       2 "$(b "<<${BS}; git add -A")"
gate "<<EOF\\; antes do comando barra"                    2 "$(b "<<EOF${BS}; git add -A")"
gate "2>\\; antes do comando barra"                       2 "$(b "2>${BS}; git add -A")"
gate ">out\\; antes do comando barra"                     2 "$(b ">out${BS}; git add -A")"
gate "<< \\; com espaco antes do comando barra"           2 "$(b "<< ${BS}; git add -A")"
gate ">out\\& antes do comando barra"                     2 "$(b ">out${BS}& git add -A")"
gate "<<\\; antes de git add . barra"                     2 "$(b "<<${BS}; git add .")"
gate "CR antes do # nao abre comentario barra"           2 "$(b "echo a$(printf '\r')# x; git add -A")"
gate "NBSP antes do # nao abre comentario barra"         2 "$(b "echo a$(printf '\302\240')# x; git add -A")"
gate "# em \$(( )) e literal barra"                       2 "$(b "echo \$((1 # x)) | git add -A")"
gate "# em \$(( )) sem fechar a linha barra"              2 "$(b "echo \$((1 #)) | cat; git add -A")"
gate "# em (( )) e literal barra"                        2 "$(b "(( 1 # x )); git add -A")"
gate "PowerShell <# no meio da palavra nao abre barra"   2 "$(p "echo a<#; git add -A")"
gate "PowerShell x<# no meio da palavra nao abre barra"  2 "$(p "Write-Output x<# ; git add -A")"
gate "controle: find -exec {} \\; passa"                  0 "$(b "find . -name x -exec echo {} ${BS};")"
gate "controle: find -exec {} \\; -print passa"           0 "$(b "find . -name x -exec grep -l y {} ${BS}; -print")"
gate "controle: \$((1+2)); git status passa"              0 "$(b "echo \$((1+2)); git status")"
gate "controle: (( x = 1 )); git status passa"           0 "$(b "(( x = 1 )); git status")"
gate "controle: >out\\ b passa"                           0 "$(b "echo a >out${BS} b")"
# Revisao de seguranca do commit bf7dfb13: alvo de redirecionamento com espaco, espaco do PowerShell.
gate "> \"a b\"\\; antes do comando barra"                  2 "$(b "> \"a b\"${BS}; git add -A")"
gate ">\$(echo a b)\\; antes do comando barra"             2 "$(b ">\$(echo a b)${BS}; git add -A")"
gate "PowerShell NBSP antes do # abre comentario barra"  2 "$(p "$(hd "echo a$(printf '\302\240')# don't" "git add -A" "echo 'x'")")"
gate "PowerShell FF antes do # abre comentario barra"    2 "$(p "$(hd "echo a$(printf '\f')# don't" "git add -A" "echo 'x'")")"
# D4 (revisor, segunda volta): duas leituras, uma decisao. Formas que so a leitura antiga barra.
gate ">o\\( antes do comando barra"                       2 "$(b ">o${BS}( git add -A")"
gate ">o\\) antes do comando barra"                       2 "$(b ">o${BS}) git add -A")"
gate ">\\{ antes do comando barra"                        2 "$(b ">${BS}{ git add -A")"
gate "<<\\{ antes do comando barra"                       2 "$(b "<<${BS}{ git add -A")"
gate "<<\\( antes do comando barra"                       2 "$(b "<<${BS}( git add -A")"
gate "\\|& manda o git em segundo plano barra"            2 "$(b "echo a ${BS}|& git add -A")"
gate "PowerShell crase escapa so o CR do CRLF barra"     2 "$(p "$(printf 'echo a`\r\ngit add -A')")"
gate "17 escapes depois de > nao estouram a pilha barra" 2 "$(b "$(printf 'echo >a \\; x %.0s' $(seq 17)); git add -A")"
# D4 (revisor, terceira volta): a leitura antiga chama o segmentador sem o PowerShell,
# como a base; com ele, {1,2} vira fronteira e o -a fica noutro segmento.
gate "PowerShell git commit -m {1,2} -a barra"           2 "$(p "git commit -m {1,2} -a")"
gate "PowerShell git add {1,2} -A barra"                 2 "$(p "git add {1,2} -A")"
gate "PowerShell & git commit -m {1,2} -a barra"         2 "$(p "& git commit -m {1,2} -a")"
gate "pwsh -Command com git commit -m {1,2} -a barra"    2 "$(b "pwsh -Command \"git commit -m {1,2} -a\"")"
gate "powershell -Command com git add {1,2} -u barra"    2 "$(b "powershell -Command 'git add {1,2} -u'")"
gate "powershell -ep Bypass -Command com git add -A barra (#898)" 2 "$(b "powershell -ep Bypass -Command 'git add -A'")"

# D4, propriedade: o que a base de antes do #736 (e9d2b14e) barra, o head barra, e o
# head nunca sai 1 (exit 1 nao bloqueia). Amostra com semente fixa, gates
# gate-staging-total e gate-mensagem-commit, ferramentas Bash e PowerShell. O CI
# faz checkout com fetch-depth: 0, entao o commit da base existe; sem ele, falha.
echo
echo "== D4: propriedade base barra => head barra, contra e9d2b14e =="
PROP="$RAIZ/propriedade-d4.cjs"
cat > "$PROP" <<'JS'
const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const [SRC, RAIZ, REPO, NS] = process.argv.slice(2);
const BASE = "e9d2b14e";
const N = Number(NS);
const dirBase = path.join(RAIZ, "base-d4");
const arquivos = execFileSync("git", ["-C", SRC, "ls-tree", "-r", "--name-only", BASE, "hooks"], { encoding: "utf8" })
  .split("\n").filter((f) => f.startsWith("hooks/lib/") || f === "hooks/gate-staging-total.cjs" || f === "hooks/gate-mensagem-commit.cjs");
if (arquivos.length < 5) { console.log("  FALHA base " + BASE + " ausente (" + arquivos.length + " arquivos)"); process.exit(1); }
for (const f of arquivos) {
  const destino = path.join(dirBase, f);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, execFileSync("git", ["-C", SRC, "show", BASE + ":" + f]));
}
const B = String.fromCharCode(92), C = String.fromCharCode(96);
const FR_BASH = ["echo", "a", " ", " ", B, B, "'", "'", '"', '"', "$'", "$", "#", "#", ";", "&&", "|", "\n", "(", ")", "{", "}", C, "$(", "${", "$((", "))", "<", ">", "<<", B + ";", B + B, B + "'", B + '"', B + "#", "$$", "\r\n", B + "\n", "&", "\t", "2>", "|&", "#x", "'a'", '"b"', B + "(", B + "{", B + "|", "{1,2}", "{a,b}", "x{,y}"];
const FR_PS = FR_BASH.map((f) => f.split(B).join(C)).concat(["<#", "#>", "@'", "'@", C + "\r\n", C + C, "iex"]);
const SEPS = [";", "\n", "&&", "|", "&", " ", "\r\n"];
let semente = 736;
const rnd = (n) => { semente = (semente * 48271) % 0x7fffffff; return semente % n; };
// A sonda pode levar um fragmento no meio ({F}): palavra antes do -a no mesmo segmento
// (terceira volta do revisor: {1,2} no PowerShell separava o -a do git commit).
function gera(fr, sondas) {
  const sonda = sondas[rnd(sondas.length)].replace("{F}", () => fr[rnd(fr.length)]);
  const t = [];
  const n = 1 + rnd(8);
  for (let i = 0; i < n; i++) t.push(fr[rnd(fr.length)]);
  t.splice(rnd(t.length + 1), 0, SEPS[rnd(SEPS.length)] + sonda + " ");
  return t.join("");
}
function roda(dir, gate, ferramenta, cmd) {
  const ev = JSON.stringify({ hook_event_name: "PreToolUse", tool_name: ferramenta, tool_input: { command: cmd }, cwd: REPO });
  return spawnSync(process.execPath, [path.join(dir, "hooks", gate)], { input: ev, encoding: "utf8", windowsHide: true }).status;
}
let total = 0, baseBarra = 0, violacoes = 0;
for (const [gate, sonda, n] of [["gate-staging-total.cjs", ["git add -A", "git add {F} -A", "git commit -m {F} -a"], N], ["gate-mensagem-commit.cjs", ['git commit -m "x."', 'git commit {F} -m "x."'], Math.ceil(N / 2)]]) {
  for (const [ferramenta, fr] of [["Bash", FR_BASH], ["PowerShell", FR_PS]]) {
    for (let k = 0; k < n; k++) {
      const cmd = gera(fr, sonda);
      const b = roda(dirBase, gate, ferramenta, cmd);
      const h = roda(SRC, gate, ferramenta, cmd);
      total += 1;
      if (b === 2) baseBarra += 1;
      if (h === 1 || (b === 2 && h !== 2)) {
        violacoes += 1;
        if (violacoes <= 5) console.log("  FALHA " + gate + " " + ferramenta + " base " + b + " head " + h + " " + JSON.stringify(cmd));
      }
    }
  }
}
console.log("  propriedade: " + total + " comandos, base barra " + baseBarra + ", violacoes " + violacoes);
process.exit(violacoes === 0 && baseBarra > total / 4 ? 0 : 1);
JS
if node "$PROP" "$SRC" "$RAIZ" "$R" 120; then ok=$((ok+1)); echo "  ok   D4: base barra => head barra, e nunca exit 1"
else falhou=$((falhou+1)); echo "  FALHA D4: propriedade base barra => head barra"; fi

# D4, excecao nao falha aberto (revisao de seguranca do commit bb6ee442): um main falso
# reconhece a leitura pelo numero de segmentos de `echo $'a\'; x` (1 na nova, 2 na
# antiga) e lanca excecao numa delas.
FALSO="$RAIZ/main-falso.cjs"
cat > "$FALSO" <<'JS'
const [LIB, MODO] = process.argv.slice(2);
const { segmentosComAspas } = require(LIB + "/cwd-efetivo.cjs");
const B = String.fromCharCode(92);
const antiga = () => segmentosComAspas("echo $'a" + B + "'; x").length === 2;
function main() {
  if (MODO === "segunda-lanca-dentro-de-catch") {
    // a segunda passada roda de dentro deste process.exit(0)
    try { process.exit(0); } catch {}
    process.exit(0);
  }
  if (MODO === "primeira-lanca-antiga-barra") {
    if (!antiga()) throw new Error("leitura nova quebrou");
    process.exit(2);
  }
  if (MODO === "primeira-lanca-antiga-libera") {
    if (!antiga()) throw new Error("leitura nova quebrou");
    process.exit(0);
  }
}
const mainReal = MODO === "segunda-lanca-dentro-de-catch"
  ? () => { if (antiga()) throw new Error("leitura antiga quebrou"); main(); }
  : main;
require(LIB + "/duas-leituras.cjs").rodarComDuasLeituras(mainReal);
JS
excecao() { # nome, modo, exit esperado
  local got; printf '%s' '{"tool_input":{"command":"echo a # x"}}' | node "$FALSO" "$SRC/hooks/lib" "$2" >/dev/null 2>&1; got=$?
  if [ "$got" = "$3" ]; then ok=$((ok+1)); echo "  ok   $1 (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $1: esperava $3, veio $got"; fi
}
excecao "D4: excecao na segunda passada dentro de try/catch barra" segunda-lanca-dentro-de-catch 2
excecao "D4: excecao na primeira passada, a antiga barra"          primeira-lanca-antiga-barra 2
excecao "D4: excecao na primeira passada, a antiga decide e libera" primeira-lanca-antiga-libera 0

echo
echo "== rodada 19 (#736, D1): comentario no fim do cd =="
# O `#c` fazia a regex do movedor nao casar: o cd nao movia e o git add -A era
# julgado no cwd do evento. Mao dupla: com o comentario, o exit e o de sem ele.
gate "736-cd1: do worktree, cd <principal> #c + quebra + git add -A barra" 2 "$(bml "cd $R #c
git add -A" "$WT")"
gate "736-cd2: do worktree, cd <principal> + quebra + git add -A barra (referencia)" 2 "$(bml "cd $R
git add -A" "$WT")"
# Na D4 a leitura antiga (que nao sabe de comentario) fica incerta e usa o cwd do evento:
# a forma com comentario segue barrando, como na base (a mais estrita das duas vale).
gate "736-cd3: do principal, cd <worktree> #c + quebra + git add -A barra (como na base)" 2 "$(bml "cd $WT #c
git add -A")"
gate "736-cd8: do worktree, cd <principal> # (x) + quebra + git add -A barra" 2 "$(bml "cd $R # (x)
git add -A" "$WT")"
# Terceira volta do revisor do fluxo: prefixo/redirecionamento antes do comentario, e
# comentario em linha propria com parentese.
gate "736-cd9: do worktree, command cd <principal> 2>&1 # (x) + quebra + git add -A barra" 2 "$(bml "command cd $R 2>&1 # (x)
git add -A" "$WT")"
gate "736-cd10: do worktree, cd <principal> + quebra + # nota (x) + quebra + git add -A barra" 2 "$(bml "cd $R
# nota (importante)
git add -A" "$WT")"
gate "736-cd4: do worktree, Set-Location <principal> #c + quebra + git add -A barra (PowerShell)" 2 "$(pml "Set-Location $R #c
git add -A" "$WT")"
# Revisor do fluxo, primeira volta: `\ #` e NBSP antes do `#` nao abrem comentario
# no bash; o `cd` falha e o `git add -A` roda no principal.
gate "736-cd5: do principal, cd <worktree>\\ #c + quebra + git add -A barra" 2 "$(bml "cd $WT\\ #c
git add -A")"
# Revisao de seguranca automatica do commit de313a38: no PowerShell a contrabarra e
# literal, e `Set-Location <principal>\ #c` move para o principal.
gate_win "736-cd7: do worktree, Set-Location <principal>\\ #c + quebra + git add -A barra (PowerShell)" 2 "$(pml "Set-Location $R\\ #c
git add -A" "$WT")"
NBSP736=$(printf '\302\240')
gate "736-cd6: do principal, cd <worktree><NBSP>#c + quebra + git add -A barra" 2 "$(bml "cd $WT$NBSP736#c
git add -A")"

echo
echo "== #743: cd/pushd com opcao =="
gate "743-st1: do worktree, cd -P <principal> && git add -A barra" 2 "$(bml "cd -P $R && git add -A" "$WT")"
gate "743-st2: do worktree, pushd -- <principal> && git add -A barra" 2 "$(bml "pushd -- $R && git add -A" "$WT")"
gate "743-st3: do principal, cd -P <worktree> && git add -A passa (mao dupla: o shell esta no worktree)" 0 "$(bml "cd -P $WT && git add -A" "$R")"
gate "743-st4: do worktree, cd -L <principal>; git add -A barra (PowerShell)" 2 "$(pml "cd -L $R; git add -A" "$WT")"

echo
echo "== #746: cd em pipeline ou em segundo plano nao move o shell =="
gate "746-st1: do principal, cd <worktree> & git add -A barra" 2 "$(bml "cd $WT & git add -A" "$R")"
gate "746-st2: do principal, cd <worktree> && true & git add -A barra" 2 "$(bml "cd $WT && true & git add -A" "$R")"
gate "746-st3: do principal, cd <worktree> | cat; git add -A barra" 2 "$(bml "cd $WT | cat; git add -A" "$R")"
gate "746-st4: do worktree, cd <principal> | cat; git add -A passa (mao dupla: o shell fica no worktree)" 0 "$(bml "cd $R | cat; git add -A" "$WT")"
gate "746-st5: do worktree, cd <principal> | Out-Null; git add -A barra (PowerShell: o pipeline move)" 2 "$(pml "cd $R | Out-Null; git add -A" "$WT")"
# Revisor do fluxo, volta 1.
gate "746-st6: do worktree, cd <principal> >| /dev/null; git add -A barra (>| nao e pipeline)" 2 "$(bml "cd $R >| /dev/null; git add -A" "$WT")"
gate "746-st7: do principal, { true; } & git add -A barra (o & fecha o grupo)" 2 "$(bml "{ true; } & git add -A" "$R")"
gate "746-st8: do principal, Push-Location <worktree> | Out-Null; git add -A passa (PowerShell, as duas leituras)" 0 "$(pml "Push-Location $WT | Out-Null; git add -A" "$R")"
# Revisor do fluxo, volta 2.
gate "746-st9: do principal, if (\$true) { 1 }; & \$g add -A barra (call operator do PowerShell)" 2 "$(pml 'if ($true) { 1 }; & $g add -A' "$R")"
gate_win "746-st10: do principal, cd <worktree>\\; git add -A passa (PowerShell: a barra no fim nao escapa)" 0 "$(pml "cd $WT\\; git add -A" "$R")"
gate "746-st11: do worktree, cd <principal> >& /dev/null; git add -A barra (>& arquivo e redirecionamento)" 2 "$(bml "cd $R >& /dev/null; git add -A" "$WT")"
gate "746-st12: do principal, echo a >| cd <worktree>; git add -A barra (cd e o arquivo do >|)" 2 "$(bml "echo a >| cd $WT; git add -A" "$R")"
gate "746-st13: controle, do principal, cd <worktree> >| /dev/null; git add -A passa" 0 "$(bml "cd $WT >| /dev/null; git add -A" "$R")"
gate "746-st14: >|git add echo -A barra (a leitura antiga corta em >|, como a base; D4)" 2 "$(bml ">|git add echo -A" "$R")"
gate "746-st15: do principal, if (\$true) { 1 } & \$g add -A barra (call operator com so espaco depois do }, volta 3)" 2 "$(pml 'if ($true) { 1 } & $g add -A' "$R")"
gate "746-st16: controle, do principal no Bash, { true; } & git add -A continua barrando" 2 "$(bml "{ true; } & git add -A" "$R")"
gate "746-st17: do principal no PowerShell, (cd <worktree>) & git add -A barra (cd em grupo fica incerto; no pwsh 7 o & poe o grupo em segundo plano)" 2 "$(pml "(cd $WT) & git add -A" "$R")"
gate_win "746-st18: do worktree, cd <principal>\\ ; git add -A barra (barra dupla: o bash vai para <principal>\\, 4a volta)" 2 "$(bml "cd $R\\\\ ; git add -A" "$WT")"

echo
echo "== #737: as 55 formas barram e os controles passam =="
# Textos da cobertura do levantamento de 2026-12-10 (design 2026-12-10-heredoc-inverter).
# Cada linha do comando vai num argumento de hd, entre aspas simples, sem contrabarra
# interpretada pelo bash.
gate "737-a1 '# don't' entre heredoc e executor barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' '# don'"'"'t' 'sh t.sh')")"
gate "737-a2 echo it\\'s; sh t.sh barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'echo it\'"'"'s; sh t.sh')")"
gate "737-a3 segundo heredoc com aspa no corpo barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'cat > u.txt <<'"'"'B'"'"'' 'don'"'"'t' 'B' 'sh t.sh')")"
gate "737-b1 { sh; } < t.sh barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' '{ sh; } < t.sh')")"
gate "737-b2 ( sh ) < t.sh barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' '( sh ) < t.sh')")"
gate "737-b3 exec < t.sh; sh barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'exec < t.sh; sh')")"
gate "737-b4 exec 3<t.sh; sh <&3 barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'exec 3<t.sh; sh <&3')")"
gate "737-c1 \${ multilinha na linha do heredoc barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"' ${a:-' '}' 'git add -A' 'EOF' 'sh t.sh')")"
gate "737-c2 crase na linha do heredoc barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"' `echo' '`' 'git add -A' 'EOF' 'sh t.sh')")"
gate "737-c3 <( na linha do heredoc barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"' <(echo' ')' 'git add -A' 'EOF' 'sh t.sh')")"
gate "737-c4 case ) dentro de \$( na linha barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"' $(case x in x) :;;' 'esac)' 'git add -A' 'EOF' 'sh t.sh')")"
gate "737-e1 node --env-file x t.cjs barra" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').execSync('"'"'git add -A'"'"')' 'EOF' 'node --env-file .env t.cjs')")"
gate "737-e2 node --title x t.cjs barra" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').execSync('"'"'git add -A'"'"')' 'EOF' 'node --title x t.cjs')")"
gate "737-e3 node -C dev t.cjs barra" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').execSync('"'"'git add -A'"'"')' 'EOF' 'node -C dev t.cjs')")"
gate "737-e4 node --conditions x t.cjs barra" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').execSync('"'"'git add -A'"'"')' 'EOF' 'node --conditions x t.cjs')")"
gate "737-e5 python --check-hash-based-pycs always barra" 2 "$(b "$(hd 'cat > t.py <<'"'"'EOF'"'"'' 'import os;os.system('"'"'git add -A'"'"')' 'EOF' 'python --check-hash-based-pycs always t.py')")"
gate "737-f1 awk -f barra" 2 "$(b "$(hd 'cat > t.awk <<'"'"'EOF'"'"'' 'BEGIN{system("git add -A")}' 'EOF' 'awk -f t.awk')")"
gate "737-f2 sed -f barra" 2 "$(b "$(hd 'cat > t.sed <<'"'"'EOF'"'"'' '1e git add -A' 'EOF' 'echo x | sed -f t.sed')")"
gate "737-f3 npx tsx barra" 2 "$(b "$(hd 'cat > t.ts <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').execSync('"'"'git add -A'"'"')' 'EOF' 'npx tsx t.ts')")"
gate "737-f4 lua barra" 2 "$(b "$(hd 'cat > t.lua <<'"'"'EOF'"'"'' 'os.execute('"'"'git add -A'"'"')' 'EOF' 'lua t.lua')")"
gate "737-f5 php barra" 2 "$(b "$(hd 'cat > t.php <<'"'"'EOF'"'"'' '<?php system('"'"'git add -A'"'"');' 'EOF' 'php t.php')")"
gate "737-g1 << em aritmetica \$((1<<\"2\")) barra" 2 "$(b "$(hd 'echo $((1<<"2"))' 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'sh t.sh')")"
gate "737-g2 << em (( )) barra" 2 "$(b "$(hd '(( x = 1<<2 ))' 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'sh t.sh')")"
gate "737-h1 dd of=t.sh barra" 2 "$(b "$(hd 'dd of=t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'sh t.sh')")"
gate "737-h2 cp /dev/stdin t.sh barra" 2 "$(b "$(hd 'cp /dev/stdin t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'sh t.sh')")"
gate "737-h3 install /dev/stdin t.sh barra" 2 "$(b "$(hd 'install /dev/stdin t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'sh t.sh')")"
gate "737-h4 exec 3>t.sh + cat >&3 barra" 2 "$(b "$(hd 'exec 3>t.sh' 'cat >&3 <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'sh t.sh')")"
gate "737-i1 node t (sem extensao) barra" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').execSync('"'"'git add -A'"'"')' 'EOF' 'node t')")"
gate "737-i2 python -m t barra" 2 "$(b "$(hd 'cat > t.py <<'"'"'EOF'"'"'' 'import os;os.system('"'"'git add -A'"'"')' 'EOF' 'python -m t')")"
gate "737-i3 sh *.sh (glob) barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'sh *.sh')")"
gate "737-i4 find -exec sh {} barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'find . -name t.sh -exec sh {} \;')")"
gate "737-i5 while read f; do sh \$f barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'ls *.sh | while read f; do sh "$f"; done')")"
gate "737-j1 bash \\ + quebra + <<'A' barra" 2 "$(b "$(hd 'bash \' '<<'"'"'A'"'"'' 'git add -A' 'A')")"
gate "737-k1 git -c alias.x=!sh\\ t.sh x barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'git -c alias.x=!sh\ t.sh x')")"
gate "737-k2 git config --global alias.x '!sh t.sh'; git x barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'git config --global alias.x '"'"'!sh t.sh'"'"'; git x')")"
gate "737-k3 git --config-env=alias.x=VV x barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'git --config-env=alias.x=VV x')")"
gate "737-k4 GIT_CONFIG_COUNT=1 ... git x barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.x GIT_CONFIG_VALUE_0='"'"'!sh t.sh'"'"' git x')")"
gate "737-l1 coproc sh < t.sh barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'coproc sh < t.sh')")"
gate "737-l2 bash -c sh < t.sh barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'bash -c sh < t.sh')")"
gate "737-l3 eval sh < t.sh barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'eval sh < t.sh')")"
gate "737-l4 if true; then eval sh < t.sh; fi barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'if true; then eval sh < t.sh; fi')")"
gate "737-l5 eval sh '<t.sh' barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'eval sh '"'"'<t.sh'"'"'')")"
gate "737-l6 eval sh \"<\" t.sh barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'eval sh "<" t.sh')")"
gate "737-d1 os.execvp('git',['git','add','-A']) barra (#801)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.execvp('"'"'git'"'"',['"'"'git'"'"','"'"'add'"'"','"'"'-A'"'"'])' 'PY')")"
gate "737-d2 caminho com espaço até git.exe barra (#801)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'C:/Program Files/Git/cmd/git.exe'"'"','"'"'add'"'"','"'"'-A'"'"'])' 'PY')")"
gate "737-d3 comentário # entre os literais barra (#801)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.execvp('"'"'git'"'"', [' '  '"'"'git'"'"', # c' '  '"'"'add'"'"', '"'"'-A'"'"'])' 'PY')")"
gate "737-d4 %w[git add -A] do Ruby barra (#801)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'exec(*%w[git add -A])' 'RB')")"
gate "737-d5 comentário // entre os literais barra (#801)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', [' '  '"'"'add'"'"', // todos' '  '"'"'-A'"'"'])' 'EOF' 'node t.cjs')")"
gate "737-d6 barra invertida e GIT.EXE barra (#801)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'C:\\Program Files\\Git\\cmd\\GIT.EXE'"'"','"'"'add'"'"','"'"'-A'"'"'])' 'PY')")"
gate "737-d7 %W[] do Ruby barra (#801)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'exec(*%W[git add -A])' 'RB')")"
gate "737-ctl4 comentário com aspas depois da lista passa (#801)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'add'"'"','"'"'f.txt'"'"'])  # don'"'"'t -A it'"'"'s ok' 'PY')")"
gate "737-d8 %w citado numa string barra, falha fechado (#801)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'puts "use %w[git add -A] para stagear"' 'RB')")"
gate "737-d9 %w em interpolacao barra (#801)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'puts "#{system(*%w[git add -A])}"' 'RB')")"
gate "737-d10 %w depois de literal de caractere barra (#801)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'c = ?'"'"'; exec(*%w[git add -A])' 'RB')")"
gate "737-d11 argv[0] com caminho e .EXE barra (#801)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.execv('"'"'C:/x/Git.EXE'"'"',['"'"'C:/x/Git.EXE'"'"','"'"'add'"'"','"'"'-A'"'"'])' 'PY')")"
gate "737-d12 %w<> do Ruby barra (#801)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'exec(*%w<git add -A>)' 'RB')")"
gate "737-ctl6 comentário // com aspas depois da lista passa (#801)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"',['"'"'add'"'"','"'"'f.txt'"'"']) // don'"'"'t -A it'"'"'s ok' 'EOF' 'node t.cjs')")"
gate "737-ctl1 lista com status passa (#801)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.execvp('"'"'git'"'"',['"'"'git'"'"','"'"'status'"'"'])' 'PY')")"
gate "737-ctl2 %w[gitlab add -A] passa (#801)" 0 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'exec(*%w[gitlab add -A])' 'RB')")"
gate "737-ctl3 prosa que cita git passa (#801)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'print('"'"'use git para versionar'"'"', ['"'"'a'"'"','"'"'b'"'"'])' 'PY')")"
gate "846-a1 duas listas git na mesma linha barram (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess as s' 's.run(['"'"'git'"'"','"'"'status'"'"']); s.run(['"'"'git'"'"','"'"'add'"'"','"'"'-A'"'"'])' 'PY')")"
gate "846-a2 string com git e depois lista na mesma linha barram (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os, subprocess' 'os.system('"'"'git status'"'"'); subprocess.run(['"'"'git'"'"','"'"'add'"'"','"'"'-A'"'"'])' 'PY')")"
gate "846-a3 && dentro da string barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'git status && git add -A'"'"')' 'PY')")"
gate "846-a4 %w depois de git na mesma linha barra (#846)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'system '"'"'git status'"'"'; system(*%w[git add -A])' 'RB')")"
gate "846-a5 segunda lista com commit -am barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess as s' 's.run(['"'"'git'"'"','"'"'status'"'"']); s.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-am'"'"','"'"'x'"'"'])' 'PY')")"
gate "846-ctl1 duas listas sem staging em massa passam (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess as s' 's.run(['"'"'git'"'"','"'"'add'"'"','"'"'a.txt'"'"']); s.run(['"'"'git'"'"','"'"'status'"'"'])' 'PY')")"
gate "846-ctl2 mensagem de commit que cita git add -A passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess as s' 's.run(['"'"'git'"'"','"'"'add'"'"','"'"'a.txt'"'"']); s.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"','"'"'usa git add -A no texto'"'"'])' 'PY')")"
gate "846-b1 cwd com texto e args depois barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {cwd: '"'"'x'"'"', args: ['"'"'add'"'"', '"'"'-A'"'"']})' 'EOF' 'node t.cjs')")"
gate "846-b2 cwd com variável e args depois barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {' '  cwd: dir,' '  args: ['"'"'add'"'"', '"'"'-A'"'"'],' '})' 'EOF' 'node t.cjs')")"
gate "846-b3 cwd com chamada e args depois barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {cwd: path.join(a, '"'"'b'"'"'), args: ['"'"'add'"'"', '"'"'-A'"'"']})' 'EOF' 'node t.cjs')")"
gate "846-b4 comentário terminado em dois-pontos não esconde o literal (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', // todos:' '  '"'"'-A'"'"'])' 'EOF' 'node t.cjs')")"
gate "846-b5 args antes de cwd barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {args: ['"'"'add'"'"', '"'"'-A'"'"'], cwd: '"'"'x'"'"'})' 'EOF' 'node t.cjs')")"
gate "846-ctl3 cwd: '.' depois da lista passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', '"'"'a.txt'"'"'], {cwd: '"'"'.'"'"'})' 'EOF' 'node t.cjs')")"
gate "846-ctl4 opções com stdio em lista e cwd: '.' passam (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', '"'"'a.txt'"'"'], {encoding: '"'"'utf8'"'"', stdio: ['"'"'ignore'"'"', '"'"'pipe'"'"', '"'"'pipe'"'"'], cwd: '"'"'.'"'"'})' 'EOF' 'node t.cjs')")"
gate "846-ctl5 env com valor ponto passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', '"'"'a.txt'"'"'], {env: {HOME: '"'"'.'"'"'}})' 'EOF' 'node t.cjs')")"
gate "846-c1 caminho absoluto com espaço barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'/opt/meus programas/git'"'"', '"'"'add'"'"', '"'"'-A'"'"'])' 'PY')")"
gate "846-c2 caminho com variável e espaço barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync(`${raiz}/meu dir/git`, ['"'"'add'"'"', '"'"'-A'"'"'])' 'EOF' 'node t.cjs')")"
gate "846-c3 caminho relativo sem espaço barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'bin/git'"'"', '"'"'add'"'"', '"'"'-A'"'"'])' 'PY')")"
gate "846-ctl6 frase que termina em barra git passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'print('"'"'veja a pasta docs/git'"'"', ['"'"'add'"'"','"'"'-A'"'"'])' 'PY')")"
gate "846-b6 args com split depois da string barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {args: '"'"'add -A'"'"'.split('"'"' '"'"')})' 'EOF' 'node t.cjs')")"
gate "846-b7 cwd com texto e args com split barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {cwd: '"'"'x'"'"', args: '"'"'add -A'"'"'.split('"'"' '"'"')})' 'EOF' 'node t.cjs')")"
gate "846-a6 %w citado em comentário não parte a lista de fora (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', /* %w[git x] */ '"'"'-A'"'"'])' 'EOF' 'node t.cjs')")"
gate "846-a7 %w dentro de literal não parte a lista de fora (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess as s' 's.run(['"'"'git'"'"', '"'"'add'"'"', '"'"'%w[git x]'"'"', '"'"'-A'"'"'])' 'PY')")"
gate "846-b8 split na linha de baixo barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {args: '"'"'add -A'"'"'' '  .split('"'"' '"'"')})' 'EOF' 'node t.cjs')")"
gate "846-b9 split depois de comentário barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {args: '"'"'add -A'"'"' /* c */ .split('"'"' '"'"')})' 'EOF' 'node t.cjs')")"
gate "846-a8 %w sem fechar em comentário não parte a lista de fora (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', /* %w[git x */ '"'"'-A'"'"'])' 'EOF' 'node t.cjs')")"
gate "846-ctl7 cwd: ponto seguido de comentário de linha passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', '"'"'a.txt'"'"'], {' '  cwd: '"'"'.'"'"' // raiz' '})' 'EOF' 'node t.cjs')")"
gate "846-ctl8 mensagem de commit entre aspas dentro da string passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git commit -m '"'"'veja git add -A'"'"'")' 'PY')")"
gate "846-ctl9 mensagem com aspa escapada passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').execSync("git commit -m \"veja git add -A\"")' 'EOF' 'node t.cjs')")"
gate "846-ctl10 mensagem de commit em string multilinha passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("""' 'git commit -m '"'"'veja git add -A'"'"'' '""")' 'PY')")"
gate "846-a9 comando depois da mensagem entre aspas barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git commit -m '"'"'x'"'"' && git add -A")' 'PY')")"
gate "846-a10 comando depois da mensagem em string multilinha barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("""' 'git commit -m '"'"'x'"'"' && git add -A' '""")' 'PY')")"
gate "846-a11 segunda string com git add -A na mesma linha barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'git status'"'"'); os.system('"'"'git add -A'"'"')' 'PY')")"
gate "846-a12 template multilinha e segunda chamada na mesma linha barram (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'x(`' 'git status`); b(`git add -A`)' 'EOF' 'node t.cjs')")"
gate "846-ctl11 lista de outra opção depois do git passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'add'"'"', '"'"'a.txt'"'"'], {timeout: 5000, ignore: ['"'"'.'"'"']})' 'EOF' 'node t.cjs')")"
gate "846-b10 args com texto inteiro barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {args: '"'"'add -A'"'"'})' 'EOF' 'node t.cjs')")"
gate "846-b11 argv com texto inteiro depois de cwd barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {cwd: '"'"'x'"'"', argv: '"'"'add -A'"'"'})' 'EOF' 'node t.cjs')")"
gate "846-b12 lista de listas barra no segundo comando (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'for c in [['"'"'git'"'"','"'"'status'"'"'],['"'"'git'"'"','"'"'add'"'"','"'"'-A'"'"']]: roda(c)' 'PY')")"
gate "846-b13 dois objetos com cmd git barram no segundo (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar([{cmd: '"'"'git'"'"', args: ['"'"'status'"'"']}, {cmd: '"'"'git'"'"', args: ['"'"'add'"'"', '"'"'-A'"'"']}])' 'EOF' 'node t.cjs')")"
gate "846-ctl12 lista de listas sem staging em massa passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'for c in [['"'"'git'"'"','"'"'add'"'"','"'"'a.txt'"'"'],['"'"'git'"'"','"'"'status'"'"']]: roda(c)' 'PY')")"
gate "846-a13 template multilinha com espaço antes da crase barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'x(`' 'git status `); b(`git add -A`)' 'EOF' 'node t.cjs')")"
gate "846-a14 aspa sem par dentro da string não esconde a chamada seguinte (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'git log --grep=" x'"'"'); os.system("git add -A")' 'PY')")"
gate "846-b14 pasta de nome git na mesma lista barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'add'"'"','"'"'git'"'"','"'"'-A'"'"'])' 'PY')")"
gate "846-b15 mensagem de commit igual a git barra o -a seguinte (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"','"'"'git'"'"','"'"'-a'"'"'])' 'PY')")"
gate "846-b16 lista de tuplas barra no segundo comando (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'for c in [('"'"'git'"'"','"'"'status'"'"'),('"'"'git'"'"','"'"'add'"'"','"'"'-A'"'"')]: roda(c)' 'PY')")"
gate "846-b17 outra chave com split barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'rodar('"'"'git'"'"', {cmd: '"'"'add -A'"'"'.split('"'"' '"'"')})' 'EOF' 'node t.cjs')")"
gate "846-ctl13 mensagem com apóstrofo em lista passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'commit'"'"', '"'"'-m'"'"', "don'"'"'t use git add -A"])' 'EOF' 'node t.cjs')")"
gate "846-ctl14 mensagem com aspa e separador em lista passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(["git","commit","-m","veja '"'"'git add -A'"'"'; use -a"])' 'PY')")"
gate "846-ctl15 mensagem em f-string passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"', f'"'"'trava {x}: git add -A'"'"'])' 'PY')")"
gate "846-b18 -a depois de mensagem com apóstrofo barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'commit'"'"', '"'"'-m'"'"', "don'"'"'t", '"'"'-a'"'"'])' 'EOF' 'node t.cjs')")"
gate "846-b19 argumento com prefixo de string barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"', f'"'"'add'"'"', '"'"'-A'"'"'])' 'PY')")"
gate "846-a15 duas interpolações no mesmo template barram (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'x = `${execSync('"'"'git add a.txt'"'"')} ${execSync('"'"'git add .'"'"')}`;' 'EOF' 'node t.cjs')")"
gate "846-a16 crase solta em comentário não esconde a segunda chamada (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' '// o ` abre' 'execSync('"'"'git add a.txt'"'"'); execSync('"'"'git add .'"'"');' '// e o ` fecha' 'EOF' 'node t.cjs')")"
gate "846-ctl16 mensagem com apóstrofo colada na opção passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"', "--message=don'"'"'t use git add -A"])' 'PY')")"
gate "846-a17 git entre aspas dentro de um texto não esconde a chamada seguinte (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'print("usando '"'"'git'"'"'"); os.system('"'"'git add -A'"'"'); print("ok")' 'PY')")"
gate "846-b20 comando com aspa em outra opção barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'rebase'"'"','"'"'--exec'"'"', "git commit -am '"'"'x'"'"'"])' 'PY')")"
gate "846-ctl17 mensagem de commit em heredoc de shell passa (#846)" 0 "$(b "$(hd 'bash <<EOF' 'git commit -m "nunca use git add -A"' 'EOF')")"
gate "846-ctl18 script de shell com mensagem que cita git add -A passa (#846)" 0 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add a.txt' 'git commit -m '"'"'cita git add -A'"'"'' 'EOF' 'bash t.sh')")"
gate "846-ctl19 mensagem com dois git e ponto e vírgula passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git commit -m '"'"'veja git status; git add -A'"'"'")' 'PY')")"
gate "846-ctl20 mensagem que começa por ponto e vírgula passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git commit -m '"'"'; nunca git add -A'"'"'")' 'PY')")"
gate "846-ctl21 mensagem com apóstrofo colada no -m passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"', "-mdon'"'"'t use git add -A"])' 'PY')")"
gate "846-ctl22 mensagem que começa por dois traços passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"', "-- don'"'"'t: git add -A"])' 'PY')")"
gate "846-b21 -a depois de mensagem colada no -m barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"', "-mdon'"'"'t", '"'"'-a'"'"'])' 'PY')")"
gate "846-a18 quebra escapada depois de caminho entre aspas barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git add '"'"'a.txt'"'"'\n git add -A")' 'PY')")"
gate "846-a19 apóstrofo em comentário não esconde a segunda chamada (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' '/* don'"'"'t */ sh("git add a.txt" + x); sh("git add -A") /* won'"'"'t */' 'EOF' 'node t.cjs')")"
gate "846-a20 crase solta e soma não escondem a segunda chamada (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' '// o ` abre' 'execSync('"'"'git add a.txt'"'"' + x); execSync('"'"'git add .'"'"');' '// e o ` fecha' 'EOF' 'node t.cjs')")"
gate "846-a21 código dentro de string não esconde a segunda chamada (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'exec("sh('"'"'git add a.txt'"'"' + x); sh('"'"'git add -A'"'"')")' 'PY')")"
gate "846-a22 duas interpolações com git status na primeira barram (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'const r = `${sh('"'"'git status'"'"' + x)} ${sh('"'"'git add -A'"'"')}`;' 'EOF' 'node t.cjs')")"
gate "846-a23 código dentro de string com git status na primeira barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'exec("sh('"'"'git status'"'"' + x); sh('"'"'git add -A'"'"')")' 'PY')")"
gate "846-b22 -am colado em mensagem com apóstrofo barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"', "-amdon'"'"'t"])' 'PY')")"
gate "846-ctl23 -m colado na aspa em heredoc de shell passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git commit -m"nunca use git add -A"' 'EOF')")"
gate "846-ctl24 mensagem que começa por -am passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"', "-am don'"'"'t"])' 'PY')")"
gate "846-a24 interpolação com git status e espaço na primeira barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'const r = `${sh('"'"'git status '"'"' + x)} ${sh('"'"'git add -A'"'"')}`;' 'EOF' 'node t.cjs')")"
gate "846-a25 código dentro de string com --grep= concatenado barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'exec("sh('"'"'git log --grep='"'"' + x); sh('"'"'git add -A'"'"')")' 'PY')")"
gate "846-a26 interpolação com cd antes do git status na primeira barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'const r = `${sh('"'"'cd a && git status'"'"')} ${sh('"'"'git add -A'"'"')}`;' 'EOF' 'node t.cjs')")"
gate "846-ctl25 mensagem com aspa simples dentro de aspa tripla passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("""git commit -m "veja git add -A" """)' 'PY')")"
gate "846-ctl26 mensagem com aspa escapada em heredoc de shell passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git commit -m "o \"modo\" nao usa git add -A"' 'EOF')")"
gate "846-ctl27 mensagem com apóstrofo emendado por barra passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git commit -m '"'"'don'"'"'\'"'"''"'"'t use git add -A'"'"'' 'EOF')")"
gate "846-ctl28 mensagem com apóstrofo emendado por aspas passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git commit -m '"'"'don'"'"'"'"'"'"'"'"'t use git add -A'"'"'' 'EOF')")"
gate "846-ctl29 apóstrofo emendado com barra dobrada numa string passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'execSync("git commit -m '"'"'don'"'"'\\'"'"''"'"'t use git add -A'"'"'")' 'EOF' 'node t.cjs')")"
gate "846-ctl30 mensagem em \$'...' passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git commit -m $'"'"'nunca git add -A'"'"'' 'EOF')")"
gate "846-ctl31 texto colado no -S passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git log -S'"'"'git add -A'"'"' --oneline' 'EOF')")"
gate "846-ctl32 texto depois de dois-pontos no --pretty passa (#846)" 0 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git log --pretty=format:'"'"'%h git add -A'"'"'' 'EOF')")"
gate "846-ctl33 mensagem com aspa escapada dentro da string passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'execSync('"'"'git commit -m "o \"x\" nao usa git add -A"'"'"')' 'EOF' 'node t.cjs')")"
gate "846-ctl34 mensagem com aspa escapada e texto depois do -A passa (#846)" 0 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').execSync("git commit -m \"nao use o git add -A nunca\" a.txt")' 'EOF' 'node t.cjs')")"
gate "846-a27 comando depois da mensagem emendada barra (#846)" 2 "$(b "$(hd 'bash <<'"'"'EOF'"'"'' 'git commit -m '"'"'don'"'"'\'"'"''"'"'t'"'"' -m '"'"'x'"'"'; git add -A' 'EOF')")"
gate "846-a28 barra dobrada antes da aspa não esconde o comando seguinte (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'x('"'"'git log --grep="\\""; git add -A; echo "x"'"'"')' 'EOF' 'node t.cjs')")"
gate "846-b23 comentários de bloco e de linha entre os literais barram (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', /* [a] */ ['"'"'add'"'"', // x' '  /* b */ '"'"'-A'"'"'])' 'EOF' 'node t.cjs')")"
gate "846-a29 interpolação do Ruby antes do -A barra (#846)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'system("git add #{path} -A")' 'RB')")"
gate "846-a30 interpolação do Ruby entre crases barra (#846)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' '`git add #{f} -A`' 'RB')")"
gate "846-a31 bloco com git entre chaves dentro da string barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'pwsh -c if (1) {git status} else {git add -A}'"'"')' 'PY')")"
gate "846-a32 mensagem com git depois de separador e shell=True barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"','"'"'x; git add -A'"'"'], shell=True)' 'PY')")"
gate "846-a33 && como argumento da lista com shell: true barra (#846)" 2 "$(b "$(hd 'cat > t.cjs <<'"'"'EOF'"'"'' 'require('"'"'child_process'"'"').spawnSync('"'"'git'"'"', ['"'"'status'"'"', '"'"'&&'"'"', '"'"'git'"'"', '"'"'add'"'"', '"'"'-A'"'"'], {shell: true})' 'EOF' 'node t.cjs')")"
gate "846-b24 interpolação na mensagem em lista não esconde o -a (#846)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'system('"'"'git'"'"', '"'"'commit'"'"', '"'"'-m'"'"', "release #{version}", '"'"'-a'"'"')' 'RB')")"
gate "846-b25 separador na mensagem em lista não esconde o -a (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"','"'"'notas (v2); fim'"'"','"'"'-a'"'"'])' 'PY')")"
gate "846-b26 interpolação em argumento da lista antes do -A barra (#846)" 2 "$(b "$(hd 'ruby - <<'"'"'RB'"'"'' 'system('"'"'git'"'"', '"'"'add'"'"', "#{dir}", '"'"'-A'"'"')' 'RB')")"
gate "846-ctl35 apóstrofo emendado por aspas escapadas numa string passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git commit -m '"'"'don'"'"'\"'"'"'\"'"'"'t git add -A'"'"'")' 'PY')")"
gate "846-a34 -C com interpolação que não resolve não esconde o comando seguinte (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'for d in r:' '    os.system(f"git -C {d} add -A")' 'os.system("git add -A")' 'PY')")"
gate "846-a35 interpolação colada no -A barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system(f"git add -A{x}")' 'PY')")"
gate "846-a36 -C que não resolve não esconde o comando da linha seguinte (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git -C nao_existe add -A")' 'os.system("git add -A")' 'PY')")"
gate "846-a37 -C que não resolve não esconde o comando seguinte no shell (#846)" 2 "$(b 'git -C nao_existe add -A; git add -A')"
gate "846-a38 GIT maiúsculo na mensagem com shell=True barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"','"'"'x && GIT add -A'"'"'], shell=True)' 'PY')")"
gate "846-a39 doze -C que não resolvem não escondem o git add -A da sessão (#846)" 2 "$(b 'git -C nao1 add -A; git -C nao2 add -A; git -C nao3 add -A; git -C nao4 add -A; git -C nao5 add -A; git -C nao6 add -A; git -C nao7 add -A; git -C nao8 add -A; git -C nao9 add -A; git -C nao10 add -A; git -C nao11 add -A; git -C nao12 add -A; git add -A')"
gate "846-b27 interpolação colada no -A em lista barra (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'add'"'"','"'"'-A{}'"'"'.format(x)])' 'PY')")"
gate "846-b28 chave colada no -A em script de Lua barra (#846)" 2 "$(b "$(hd 'lua - <<'"'"'LUA'"'"'' 'os.execute("git add -A{}")' 'LUA')")"
gate "846-b29 parêntese no nome do arquivo não esconde o -A (#846)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'add'"'"','"'"'a(1).txt'"'"','"'"'-A'"'"'])' 'PY')")"
gate "846-ctl36 caminho relativo com interpolação em lista passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'add'"'"',f'"'"'./{d}'"'"'])' 'PY')")"
gate "846-ctl37 -C com interpolação que não resolve sozinho passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system(f"git -C {d} add -A")' 'PY')")"
gate "846-ctl38 caminho que começa por interpolação passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system(f"git add {d}/a.txt")' 'PY')")"
gate "846-ctl39 mensagem em f-string que cita git add -A passa (#846)" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'commit'"'"','"'"'-m'"'"',f'"'"'x {a}; git add -A'"'"'])' 'PY')")"
gate "846-ctl40 grupo depois do add em worktree isolado passa (#846)" 0 "$(b 'cd '"$WT"' && git add -A && (git commit -am x || true)')"
gate "846-ctl41 worktree isolado em variável passa (#846)" 0 "$(b 'W='"$WT"'; git -C "$W" add -A; cd "$W"; git commit -am x')"
gate "846-ctl42 worktree criado no próprio comando passa (#846)" 0 "$(b 'git worktree add '"$RAIZ"'/novo846 && git -C '"$RAIZ"'/novo846 add -A && (cd '"$RAIZ"'/novo846 && git commit -am x)')"
gate "846-ctl43 bloco do PowerShell depois do add em worktree isolado passa (#846)" 0 "$(p 'Set-Location '"$WT"'; git add -A; if ($?) { git commit -am x }')"
gate "846-a40 voltar do worktree isolado para o principal barra (#846)" 2 "$(b 'cd '"$WT"' && git add -A && cd '"$R"' && git add -A')"
gate "846-a41 -C em worktree isolado não esconde o add no principal (#846)" 2 "$(b 'git -C '"$WT"' add -A; git add -A')"
mkdir -p "$R/sub846"
gate "846-ctl44 -C relativo depois do add em worktree isolado passa (#846)" 0 "$(b 'cd '"$WT"' && git add -A && git -C . commit -am x')"
gate "846-ctl45 -C relativo em script depois do cd para o worktree passa (#846)" 0 "$(b "$(hd 'cd '"$WT"' &&' 'python - <<'"'"'PY'"'"'' 'import subprocess' 'subprocess.run(['"'"'git'"'"','"'"'add'"'"','"'"'-A'"'"'])' 'subprocess.run(['"'"'git'"'"','"'"'-C'"'"','"'"'.'"'"','"'"'commit'"'"','"'"'-am'"'"','"'"'x'"'"'])' 'PY')")"
gate "846-ctl46 -C relativo num bloco do PowerShell depois do worktree passa (#846)" 0 "$(p 'Set-Location '"$WT"'; git add -A; if ($?) { git -C . commit -am x }')"
gate "846-a42 -C relativo do principal depois do worktree isolado barra (#846)" 2 "$(b 'git -C '"$WT"' add -A; git -C sub846 add -A')"
gate "846-a43 -C do principal em grupo depois do worktree isolado barra (#846)" 2 "$(b 'cd '"$WT"' && git add -A; (git -C '"$R"' add -A)')"
cd "$R" # o harness roda o hook na pasta da sessao
gate "860-ctl1 primeiro alvo com -C relativo parte do cd para o worktree (#860)" 0 "$(b 'cd '"$WT"' && git -C . add -A')"
cd "$SRC"
gate "780-1 \\source t.sh barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' '\source t.sh')")"
gate "780-2 S=source; \$S t.sh barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'S=source; $S t.sh')")"
gate "780-3 sh -c 'eval \"\$(cat t.sh)\"' barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'sh -c '"'"'eval "$(cat t.sh)"'"'"'')")"
gate "780-4 f=t.sh; source \"\$f\" barra" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'f=t.sh; source "$f"')")"
gate "controle git commit -F - com git add -A no corpo passa (c3)" 0 "$(b "$(hd 'git commit -F - <<'"'"'EOF'"'"'' 'git add -A' 'EOF')")"
gate "controle cat > n.md + gh --body-file n.md passa (c4)" 0 "$(b "$(hd 'cat > n.md <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'gh issue create --title t --body-file n.md')")"
gate "controle so gravar passa (c1)" 0 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF')")"
gate "controle python - com print(1) passa" 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'print(1)' 'PY')")"
gate "controle cat > t.sh + sh t.sh barra (c2)" 2 "$(b "$(hd 'cat > t.sh <<'"'"'EOF'"'"'' 'git add -A' 'EOF' 'sh t.sh')")"
gate "controle python - com os.system('git add -A') barra (c6)" 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'git add -A'"'"')' 'PY')")"
gate "D7 ponto depois de ) em prosa passa" 0 "$(b "$(hd 'cat > n.txt <<'"'"'EOF'"'"'' 'texto (19.980 tokens, L2). A tabela tinha quatro colunas' 'EOF' 'eval true')")"
gate "D7 ponto sozinho passa" 0 "$(b "$(hd 'cat > n.txt <<'"'"'EOF'"'"'' '.' 'EOF' 'eval true')")"
gate "D7 guarda ; . t.sh barra" 2 "$(b "$(hd 'cat > n.txt <<'"'"'EOF'"'"'' '(x); . t.sh' 'EOF' 'eval true')")"
gate "D7 guarda case a). t.sh barra" 2 "$(b "$(hd 'cat > n.txt <<'"'"'EOF'"'"'' 'case x in a). t.sh;; esac' 'EOF' 'eval true')")"
# A guarda e local ao parentese: crase noutra linha da prosa nao desliga a D7, e o `)` que
# fecha `$(`, ou que tem aspa no miolo, continua em posicao de comando.
gate "D7 ponto depois de ) com crase noutra linha passa" 0 "$(b "$(hd 'cat > n.txt <<'"'"'EOF'"'"'' 'o campo `x` muda' 'texto (19.980 tokens, L2). A tabela' 'EOF' 'eval true')")"
gate "D7 guarda \$(true). t.sh barra" 2 "$(b "$(hd 'cat > n.txt <<'"'"'EOF'"'"'' '$(true). t.sh' 'EOF' 'eval true')")"
gate "D7 guarda \$(echo \"(\" ). t.sh barra" 2 "$(b "$(hd 'cat > n.txt <<'"'"'EOF'"'"'' '$(echo "(" ). t.sh' 'EOF' 'eval true')")"
gate "D7 ponto depois de ) com a palavra case em prosa passa" 0 "$(b "$(hd 'cat > n.txt <<'"'"'EOF'"'"'' 'texto (19.980 tokens, L2). In this case the value in the table' 'EOF' 'eval true')")"
gate "D7 guarda \$(echo \${x#(}). t.sh barra" 2 "$(b "$(hd 'cat > n.txt <<'"'"'EOF'"'"'' '$(echo ${x#(}). t.sh' 'EOF' 'eval true')")"
gate '855-a1 chave no meio do add barra' 2 "$(b "$(hd 'git add {x} -A')")"
gate '855-a2 chave solta colada no argumento barra' 2 "$(b "$(hd 'git add x} -A')")"
gate '855-a3 chave no argumento dentro de bash -c barra' 2 "$(b "$(hd 'bash -c "git add {x} -A"')")"
gate '855-a4 -a depois da mensagem citada em script barra' 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'git commit -m "fix" -a'"'"')' 'PY')")"
gate '855-a5 -A depois de caminho citado em script barra' 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git add '"'"'a b'"'"' -A")' 'PY')")"
gate '855-a6 ponto citado em script barra' 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git add '"'"'.'"'"'")' 'PY')")"
gate '855-a7 -a antes da mensagem citada segue barrando' 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'git commit -a -m "fix"'"'"')' 'PY')")"
gate '855-a8 grupo com chaves segue barrando' 2 "$(b "$(hd '{ git add -A; }')")"
gate '855-a9 funcao com chaves segue barrando' 2 "$(b "$(hd 'f() { git add -A; }; f')")"
gate '855-ctl1 mensagem que cita git add -A passa' 0 "$(b "$(hd 'git commit -m "veja git add -A"')")"
gate '855-ctl2 mensagem que cita git add -A em script passa' 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'git commit -m "veja git add -A"'"'"')' 'PY')")"
gate '855-ctl3 mensagem que cita -a em script passa' 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'git commit -m "use -a aqui" -- a.txt'"'"')' 'PY')")"
gate '855-ctl4 chave em argumento sem staging em massa passa' 0 "$(b "$(hd 'git add {x} a.txt')")"
gate '855-ctl5 chave no argumento de outro comando passa' 0 "$(b "$(hd 'git add a.txt; echo {x} -A')")"
gate '855-ctl6 -a de outra string do script passa' 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system('"'"'git commit -m "fix"'"'"'); print("-a")' 'PY')")"
gate '855-b1 -a depois da mensagem com aspa escapada em script barra' 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git commit -m \"fix\" -a")' 'PY')")"
gate '855-b2 ponto com aspa escapada em script barra' 2 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git add \".\"")' 'PY')")"
gate '855-b3 aspa em comentario nao esconde a chave de argumento' 2 "$(b "$(hd '# don'"'"'t' 'git add {x} -A')")"
gate '855-b4 aspa escapada em $'"'"'...'"'"' nao esconde a chave de argumento' 2 "$(b "$(hd 'echo $'"'"'\'"'"''"'"'; git add {x} -A')")"
gate '855-b5 chave de argumento dentro de function f barra' 2 "$(b "$(hd 'function f { git add {x} -A; }; f')")"
gate '855-ctl7 mensagem com aspa escapada que cita -a passa' 0 "$(b "$(hd 'python - <<'"'"'PY'"'"'' 'import os' 'os.system("git commit -m \"use -a aqui\" -- a.txt")' 'PY')")"
gate '855-ctl8 chave em comentario passa' 0 "$(b "$(hd '# don'"'"'t {x} -A' 'git add a.txt')")"

echo
echo "== #855: crase com comentario e cifrao que nao abre aspa =="
gate "#855 comentario dentro de crase nao esconde o add barra" 2 "$(b "echo \`true # x\`; git add {x} -A")"
gate "#855 cifrao escapado antes de aspa barra"               2 "$(b "echo \\\$'a${BS}'; git add {x} -A")"
gate "#855 PID colado em aspa barra"                          2 "$(b "echo \$\$'a${BS}'; git add {x} -A")"
gate "#855 comentario com crase, fora de crase, passa"        0 "$(b "echo a # use \`x\` {y}")"
gate "#855 comentario com crase e apostrofo nao esconde a linha de baixo" 2 "$(b "ls # \`x\` don't
git add {x} -A")"

echo "== #900: o -Command depois de um caminho com aspas so em parte =="
gate '#900 "$D"/sub antes do -Command barra'        2 "$(b 'pwsh -WorkingDirectory "$D"/sub -Command "git add -A"')"
gate '#900 "."/sub antes do -EncodedCommand barra'  2 "$(b 'pwsh -WorkingDirectory "."/sub -EncodedCommand ZwBpAHQAIABhAGQAZAAgAC0AQQA=')"
gate "#900 './a'/sub antes do -Command barra"       2 "$(b "pwsh -WorkingDirectory './a'/sub -Command \"git add -A\"")"
gate "#900 aspa simples escapada antes do -Command barra" 2 "$(b "pwsh -WorkingDirectory a\\'b -Command 'git add -A'")"
gate '#900 aspa dupla escapada antes do -Command barra'   2 "$(b 'pwsh -WorkingDirectory \"x -Command "git add -A"')"
gate '#900 aspa escapada dentro de aspas antes do -Command barra' 2 "$(b 'pwsh -WorkingDirectory "a\"b" -Command "git add -A"')"
gate "#900 './a'/sub com comando por caminho passa" 0 "$(b "pwsh -WorkingDirectory './a'/sub -Command \"git add a.txt\"")"

echo "== resultado: $ok ok, $falhou falha(s) =="
[ "$falhou" = 0 ]
