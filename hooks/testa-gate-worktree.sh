#!/bin/bash
# Bateria do gate-worktree.cjs. Monta repo e worktree git de verdade e alimenta
# o hook com payloads reais de PreToolUse, conferindo o exit code.
# Uso: bash hooks/testa-gate-worktree.sh
# caixa-sem: scripts/lib/projeto-canonico.cjs — a caixa copia hooks/lib inteira, mas esta bateria nunca carrega a busca por assunto
#
# O que este teste precisa provar, nesta ordem de importancia:
#   1. que ele BARRA o caso do relatorio (exit 2) — trava que nunca travou nao
#      e evidencia de nada;
#   2. que ele NAO barra a janela principal, nem worktree legitimo, nem leitura,
#      nem arquivo fora de repo git. Falso positivo aqui para o trabalho do usuario
#      em todos os repos, entao os casos que devem PASSAR sao a maioria.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GATE="$SRC/hooks/gate-worktree.cjs"
# Caminho NATIVO, nao o /tmp/... do Git Bash: o Node no Windows nao resolve
# caminho MSYS, o git falha e o gate libera — a bateria passaria verde
# testando nada. Custou uma rodada inteira em 2026-08-09.
RAIZ_POSIX="$(mktemp -d)"
RAIZ="$(cygpath -m "$RAIZ_POSIX" 2>/dev/null || printf '%s' "$RAIZ_POSIX")"
# Nome longo: no runner do CI o temp vem com o usuario em nome curto 8.3 e a casa em nome
# longo, e as guardas "sob a casa" comparam texto. O nome curto tem secao propria (#552 8.3).
RAIZ="$(node -e 'const fs=require("fs");try{process.stdout.write(fs.realpathSync.native(process.argv[1]).split(String.fromCharCode(92)).join("/"))}catch{process.stdout.write(process.argv[1])}' "$RAIZ")"
trap 'rm -rf "$RAIZ_POSIX"' EXIT
# Fora do Windows o temp nao fica sob a casa, e os casos de atalho (~, $HOME) precisam que fique:
# a caixa de areia vira a casa. Caso de contrabarra ou de caixa ignorada so existe no Windows.
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) NO_WINDOWS=1;; *) NO_WINDOWS=0;; esac
[ "$NO_WINDOWS" = 1 ] || export HOME="$RAIZ"
echo "(caixa de areia: $RAIZ)"

# Issue #160: a bateria lia a config REAL de quem a roda — quem desligou um gate
# no escopo usuario pelo `/setup` via a suite vermelha sem pista da causa. A raiz
# de dados passa a ser uma pasta descartavel, como faz o `testa-orcamento.sh`
# (Issue #81). Caso que precisa de outra raiz sobrescreve por chamada.
export RFM_ROOT="$RAIZ/dados-neutros"; mkdir -p "$RFM_ROOT"

ok=0; falhou=0
# roda o hook com um payload e confere o exit: 0 = passou, 2 = barrou
gate() { # nome, exit esperado, json
  local nome="$1" esp="$2" json="$3"
  # payload vazio = o helper que o monta falhou: nunca vira "ok" (#403)
  if [ -z "$json" ]; then falhou=$((falhou+1)); echo "  FALHA $nome: payload vazio"; return; fi
  local saida; saida=$(printf '%s' "$json" | node "$GATE" 2>&1); local got=$?
  if [ "$got" = "$esp" ]; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava $esp, veio $got"; echo "$saida" | sed 's/^/         /' | head -6; fi
}

gate_win() { if [ "$NO_WINDOWS" = 1 ]; then gate "$@"; else echo "  so-windows $1: a contrabarra so separa pasta no Windows"; fi; }

R="$RAIZ/principal"
git init -q "$R"; git -C "$R" config user.email t@t; git -C "$R" config user.name t
git -C "$R" config commit.gpgsign false
echo v1 > "$R/a.txt"; git -C "$R" add .; git -C "$R" commit -qm base
WT="$RAIZ/wt"; git -C "$R" worktree add -q -b trabalho "$WT" >/dev/null 2>&1
FORA="$RAIZ/sem-git"; mkdir -p "$FORA"

# Sem git (#671): PATH numa pasta vazia e o node por caminho absoluto.
VAZIA="$RAIZ_POSIX/path-vazio"; mkdir -p "$VAZIA"; NODE_ABS="$(command -v node)"
gate_sem_git() { # nome, exit esperado, json, [texto esperado na saida], [RFM_ROOT]
  local nome="$1" esp="$2" json="$3" texto="${4:-}" dados="${5:-$RFM_ROOT}"
  if [ -z "$json" ]; then falhou=$((falhou+1)); echo "  FALHA $nome: payload vazio"; return; fi
  local saida; saida=$(printf '%s' "$json" | env RFM_ROOT="$dados" PATH="$VAZIA" "$NODE_ABS" "$GATE" 2>&1); local got=$?
  if [ "$got" = "$esp" ] && { [ -z "$texto" ] || printf '%s' "$saida" | grep -qF -- "$texto"; }; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava $esp, veio $got"; echo "$saida" | sed 's/^/         /' | head -6; fi
}

# Todo payload sai de JSON.stringify, com os valores CRUS por argv (#403):
# montado por printf, aspas duplas ou barra invertida no valor quebravam o
# JSON, o gate saia 0 por payload invalido e o caso ficava verde sem ter sido
# olhado. pj <chave> <valor> ...: chave com ponto aninha (tool_input.command).
# MSYS_NO_PATHCONV: o Git Bash reescreveria valor com cara de caminho POSIX.
pj() { MSYS_NO_PATHCONV=1 node -e 'const a=process.argv.slice(1),o={};for(let i=0;i<a.length;i+=2){const k=a[i].split(".");let c=o;while(k.length>1){const s=k.shift();c=c[s]=c[s]||{}}c[k[0]]=a[i+1]}process.stdout.write(JSON.stringify(o))' "$@"; }
j() { # tool, campo-alvo, valor, [extra]
  pj agent_id ag-1 agent_type executor cwd "${4:-$R}" hook_event_name PreToolUse tool_name "$1" "tool_input.$2" "$3"
}

echo "== deve BARRAR (exit 2) =="
gate "subagente escreve no repo principal"        2 "$(j Write file_path "$R/novo.txt")"
gate "subagente edita arquivo do repo principal"  2 "$(j Edit file_path "$R/a.txt")"
gate "subagente usa MultiEdit no principal"       2 "$(j MultiEdit file_path "$R/a.txt")"
gate "subagente roda git stash no principal (N1)" 2 "$(pj agent_id ag-1 agent_type executor cwd "$R" tool_name Bash tool_input.command "git stash push -u")"
gate "subagente: powershell -wd com git reset no valor, e -ec" 2 "$(pj agent_id ag-1 agent_type executor cwd "$R" tool_name Bash tool_input.command "powershell -wd 'x; git reset --hard;' -ec ZQBjAGgAbwA=")"
gate "subagente: powershell -wd com git reset no valor, e -File" 2 "$(pj agent_id ag-1 agent_type executor cwd "$R" tool_name Bash tool_input.command "powershell -wd 'x; git reset --hard;' -File a.ps1")"
gate "subagente: powershell -wd com aspas dentro do valor" 2 "$(pj agent_id ag-1 agent_type executor cwd "$R" tool_name Bash tool_input.command "powershell -wd \"x; git -c user.name='a b' commit -m x\"")"
gate "subagente: powershell com opção ilegível e git checkout no valor" 2 "$(pj agent_id ag-1 agent_type executor cwd "$R" tool_name Bash tool_input.command "powershell -ep \$X -wd 'x; git checkout main;' -File a.ps1")"
gate "subagente: pwsh com opção ilegível e escrita no principal" 2 "$(pj agent_id ag-1 agent_type executor cwd "$R" tool_name Bash tool_input.command "powershell -ep \$X -Command \"echo x > $R/z.txt\"")"
gate "subagente: git dentro do segundo comando do texto interno" 2 "$(pj agent_id ag-1 agent_type executor cwd "$R" tool_name Bash tool_input.command "bash -c \"ls; bash -c 'git checkout main'\"")"
gate "subagente: git que mexe depois do que lê, no texto interno" 2 "$(pj agent_id ag-1 agent_type executor cwd "$R" tool_name Bash tool_input.command "bash -c 'git status; git checkout main'")"
gate "subagente: git que mexe antes do que lê, no pwsh" 2 "$(pj agent_id ag-1 agent_type executor cwd "$R" tool_name Bash tool_input.command "pwsh -Command 'git checkout main; git status'")"
gate "subagente: git que mexe antes do que lê, pela ferramenta PowerShell" 2 "$(pj agent_id ag-1 agent_type executor cwd "$R" tool_name PowerShell tool_input.command "bash -c 'git checkout main; git status'")"
gate "subagente: só leitura no texto interno passa" 0 "$(pj agent_id ag-1 agent_type executor cwd "$R" tool_name Bash tool_input.command "bash -c 'git status; git log -1'")"
gate "subagente roda git stash; no principal" 2 "$(pj agent_id ag-1 agent_type executor cwd "$R" tool_name Bash tool_input.command "git stash;")"
gate "subagente roda git checkout no principal"   2 "$(pj agent_id ag-1 tool_name Bash cwd "$R" tool_input.command "git checkout main")"

echo
echo "== redirecionamento e ferramentas de escrita em Bash (Issue #88) =="
gate "echo para arquivo FORA do worktree (novo)"     2 "$(pj agent_id ag-1 tool_name Bash cwd "$R" tool_input.command "echo x > '$R/novo.txt'")"
gate "echo >> append FORA do worktree"               2 "$(pj agent_id ag-1 tool_name Bash cwd "$R" tool_input.command "echo x >> '$R/novo.txt'")"
gate "tee para arquivo FORA do worktree"             2 "$(pj agent_id ag-1 tool_name Bash cwd "$R" tool_input.command "echo x | tee '$R/novo.txt'")"
gate "sed -i arquivo FORA do worktree"               2 "$(pj agent_id ag-1 tool_name Bash cwd "$R" tool_input.command "sed -i 's/x/y/' '$R/a.txt'")"
gate "cp para FORA do worktree"                      2 "$(pj agent_id ag-1 tool_name Bash cwd "$R" tool_input.command "cp '$R/a.txt' '$R/copia.txt'")"
gate "mv para FORA do worktree"                      2 "$(pj agent_id ag-1 tool_name Bash cwd "$R" tool_input.command "mv '$R/a.txt' '$R/renomeado.txt'")"
gate "escrever .rainforest-gate-off FORA = arquivo comum"  2 "$(pj agent_id ag-1 tool_name Bash cwd "$R" tool_input.command "echo 1 > '$R/.rainforest-gate-off'")"

echo
echo "== redirecionamento e escrita DENTRO do worktree PASSA =="
gate "echo para arquivo dentro do worktree"          0 "$(pj agent_id ag-1 tool_name Bash cwd "$WT" tool_input.command "echo x > '$WT/novo.txt'")"
gate "echo >> append dentro do worktree"             0 "$(pj agent_id ag-1 tool_name Bash cwd "$WT" tool_input.command "echo x >> '$WT/novo.txt'")"
gate "tee dentro do worktree"                        0 "$(pj agent_id ag-1 tool_name Bash cwd "$WT" tool_input.command "echo x | tee '$WT/novo.txt'")"
gate "sed -i dentro do worktree"                     0 "$(pj agent_id ag-1 tool_name Bash cwd "$WT" tool_input.command "sed -i 's/x/y/' '$WT/a.txt'")"
gate "cp dentro do worktree"                         0 "$(pj agent_id ag-1 tool_name Bash cwd "$WT" tool_input.command "cp '$WT/a.txt' '$WT/copia.txt'")"
gate "mv dentro do worktree"                         0 "$(pj agent_id ag-1 tool_name Bash cwd "$WT" tool_input.command "mv '$WT/a.txt' '$WT/renomeado.txt'")"

echo
echo "== deve PASSAR (exit 0) — falso positivo aqui para o trabalho do usuario =="
gate "JANELA PRINCIPAL escrevendo no repo (sem agent_id)" 0 \
  "$(pj tool_name Write cwd "$R" tool_input.file_path "$R/x.txt")"
gate "subagente escrevendo no worktree dele"      0 "$(j Write file_path "$WT/novo.txt" "$WT")"
gate "subagente editando no worktree dele"        0 "$(j Edit file_path "$WT/a.txt" "$WT")"
gate "subagente escrevendo fora de repo git"      0 "$(j Write file_path "$FORA/nota.txt" "$FORA")"
gate "subagente LENDO o repo principal"           0 "$(j Read file_path "$R/a.txt")"
gate "subagente rodando git status (leitura)"     0 \
  "$(pj agent_id ag-1 tool_name Bash cwd "$R" tool_input.command "git status --porcelain")"
gate "subagente rodando git log (leitura)"        0 \
  "$(pj agent_id ag-1 tool_name Bash cwd "$R" tool_input.command "git log --oneline -5")"
gate "subagente rodando ls"                       0 \
  "$(pj agent_id ag-1 tool_name Bash cwd "$R" tool_input.command "ls -la")"
gate "payload vazio nunca trava"                  0 "{}"
gate "payload ilegivel nunca trava"               0 "isto nao e json"

echo
echo "== R21 (lote 4, 2026-09-04): wrapper CITADO na posicao de comando =="
# `posicaoDeComando` exigia `!tok.q` para pular wrappers, entao wrapper citado
# (`"env" FOO=1 cp a.txt b.txt`) nao era reconhecido e a posicao de comando ficava
# no proprio `"env"`. No `gate-staging-total` isso ABRIA o gate, e a catraca de
# mutacao daquela bateria prova o conserto.
#
# AQUI nao abria, e o registro importa: medido em 2026-09-04, invertendo o
# conserto na lib, estes quatro casos continuam barrando — este gate decide pelo
# ALVO da escrita (caminho fora do worktree), nao pela posicao de comando, e por
# isso o wrapper citado nunca o driblou. Os casos ficam como regressao: eles
# travam a promessa de que o gate continua barrando as duas formas, e nao devem
# ser lidos como a medicao do conserto — essa mora na bateria do staging-total.
# O payload destes casos leva ASPAS DENTRO do comando, e por isso ele nao pode
# ser montado por `printf`: o `\"` do formato vira `"` cru no meio da string
# JSON, o `JSON.parse` do hook cai no catch e o gate sai 0 — o exit esperado da
# contraprova pelo motivo errado, e um falso VERDE nos dois casos que deviam
# barrar. Foi o que aconteceu na primeira escrita deste bloco, em 2026-09-04, e
# e a mesma armadilha ja registrada em testa-gate-publicacao-destino.sh e no
# segundo `b()` deste arquivo. Valor que chega por `argv` nao tem nivel de
# escape para errar.
bn() { # comando, cwd -> payload Bash de SUBAGENTE
  node -e 'const [c,d]=process.argv.slice(1);process.stdout.write(JSON.stringify({agent_id:"ag-1",agent_type:"executor",cwd:d,hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:c}}))' "$1" "$2"
}
gate 'subagente: "env" FOO=1 cp arquivo FORA do worktree BARRA (R21)' 2 \
  "$(bn "\"env\" FOO=1 cp $R/a.txt $R/copia.txt" "$WT")"
gate 'subagente: "sudo" -u x sed -i arquivo FORA do worktree BARRA (R21)' 2 \
  "$(bn "\"sudo\" -u x sed -i s/x/y/ $R/a.txt" "$WT")"
# Contraprova 1: wrapper citado como ARGUMENTO (nao no inicio) continua saindo 0.
gate 'contraprova R21: grep -rn "env FOO=1 cp" docs/ PASSA' 0 \
  "$(bn 'grep -rn "env FOO=1 cp" docs/' "$WT")"
# Contraprova 2: sem as aspas o gate ja barrava — e o par que prova que o caso
# acima mede o wrapper CITADO, e nao a escrita fora do worktree em geral.
gate 'contraprova R21: env FOO=1 cp (sem aspas) BARRA como antes' 2 \
  "$(bn "env FOO=1 cp $R/a.txt $R/copia.txt" "$WT")"

echo
echo
echo "== o cd do encadeamento: o falso positivo e o falso negativo que ele abre =="
# Ate 2026-08-09 o alvo era ev.cwd — o cwd REGISTRADO da sessao, que num subagente e
# sempre o diretorio principal. Resultado: `cd <worktree> && git commit` era barrado,
# e toda entrega de subagente passou a exigir commit da janela principal.
# Os 22 testes anteriores ficaram VERDES com esse bug de pe, porque nenhum deles
# encadeava `cd`. Estes sao os que faltavam — e o par do meio existe porque a correcao
# obvia (ler o cd e mandar ver) troca o falso positivo por um falso negativo.
b() { # comando, cwd  -> payload Bash
  pj agent_id ag-1 agent_type executor tool_name Bash cwd "$2" tool_input.command "$1"
}
gate "cd worktree && git commit (O BUG: tem que PASSAR)" 0 \
  "$(b "cd $WT && git commit -m x" "$R")"
gate "git -C worktree commit, cwd no principal"          0 \
  "$(b "git -C $WT commit -m x" "$R")"
gate "cd worktree && git -C PRINCIPAL commit (falso negativo)" 2 \
  "$(b "cd $WT && git -C $R commit -m x" "$R")"
gate "cd worktree, commita, volta e commita no principal" 2 \
  "$(b "cd $WT && git commit -m x && cd $R && git commit -m y" "$R")"
gate "cd para variavel nao resolvivel: barra por conservadorismo" 2 \
  "$(b "cd \$ALVO && git commit -m x" "$R")"
gate "cd para fora de repo git && git commit"            0 \
  "$(b "cd $FORA && git commit -m x" "$R")"

echo
echo "== mutacao: prova que a inspeção funciona (Issue #88) =="
# MUTACAO CIRURGICA, e o "cirurgica" e o ponto todo.
#
# A primeira versao desta secao fazia `sed '/alvosBashEscrita/d'`, que apaga TAMBEM
# a linha da declaracao da funcao e deixa um `{` orfao: o mutante nao compilava.
# `node --check` acusava SyntaxError, o processo morria com exit 1, e a assercao
# `[ "$rc" != "0" ]` creditava `ok` — por CRASH, nao por protecao removida. E o
# mesmo modo de falha que o comentario do testa-contexto-sessao.sh ja documenta:
# mutante que nao roda faz a bateria passar verde sem ter medido nada.
#
# Aqui a mutacao troca o CORPO da funcao por `return []` — JS valido, funcao viva,
# protecao neutralizada. E a assercao inverte: o mutante tem de sair com exit 0
# (deixou passar). Exit != 0 agora e FALHA, porque so pode significar crash.
# caixa-sem: scripts/lib/uso-contexto.cjs — quem o exige é hooks/lib/sequencia-orquestrador.cjs, que vem na cópia da pasta e nada aqui carrega.
cp -r "$SRC/hooks/lib" "$RAIZ/lib"
GATE_MUTADO="$RAIZ/gate-sem-escrita.cjs"
node -e '
const fs = require("fs");
let t = fs.readFileSync(process.argv[1], "utf8");
const achar = "function alvosBashEscrita(comando, cwdInicial, ehPowerShell = false, profundidade = 0, semCasa = false) {";
if (!t.includes(achar)) { console.error("ANCORA NAO BATE"); process.exit(1); }
t = t.replace(achar, achar + "\n  return [];");
fs.writeFileSync(process.argv[2], t);
' "$GATE" "$GATE_MUTADO"
if ! node --check "$GATE_MUTADO" 2>/dev/null; then
  falhou=$((falhou+1)); echo "  FALHA mutante nao compila — a secao mediria crash, nao protecao"
else
  saida=$(pj agent_id ag-1 tool_name Bash cwd "$R" tool_input.command "echo x > '$R/novo.txt'" | node "$GATE_MUTADO" 2>&1); rc=$?
  if [ "$rc" = "0" ]; then ok=$((ok+1)); echo "  ok   mutacao expos a inspecao: com alvosBashEscrita neutralizada, a escrita fora PASSA"
  else falhou=$((falhou+1)); echo "  FALHA mutacao sem efeito ou mutante quebrado (exit $rc): $saida"; fi
fi

echo "== saidas de emergencia =="
saida=$(printf '%s' "$(j Write file_path "$R/novo.txt")" | RAINFOREST_GATE_OFF=1 node "$GATE" 2>&1); rc=$?
if [ "$rc" = 0 ]; then ok=$((ok+1)); echo "  ok   RAINFOREST_GATE_OFF=1 libera (exit 0)"
else falhou=$((falhou+1)); echo "  FALHA RAINFOREST_GATE_OFF nao liberou (exit $rc)"; fi

touch "$R/.rainforest-gate-off"
gate ".rainforest-gate-off presente NAO libera o repo (#417)" 2 "$(j Write file_path "$R/novo.txt")"
rm "$R/.rainforest-gate-off"

echo
echo "== a mensagem de bloqueio serve pra alguma coisa? =="
# Desde a P1 (relatorio 2026-08-11-escotilha-do-gate-usada-para-contornar) a
# mensagem MUDA conforme quem a le. Um implementador bloqueado leu o nome do
# arquivo de escape na propria mensagem, criou `.rainforest-gate-off` na raiz do
# checkout principal do usuario e seguiu trabalhando, reportando DONE. A escotilha e
# da JANELA PRINCIPAL — quem tem autoridade de decidir seguir sem isolamento.
#
# Este bloco antes exigia que as escotilhas aparecessem SEMPRE. Testar o texto
# velho depois da mudanca de comportamento so prova que o teste ficou para tras.
msg=$(printf '%s' "$(j Write file_path "$R/novo.txt")" | node "$GATE" 2>&1)
for t in "PARE e reporte" "regra 11"; do
  if printf '%s' "$msg" | grep -q -- "$t"; then ok=$((ok+1)); echo "  ok   a mensagem diz '$t'"
  else falhou=$((falhou+1)); echo "  FALHA a mensagem nao diz '$t'"; fi
done

# Sem agent_id o gate sai cedo (a janela principal e livre), entao a mensagem
# acima ja e a do SUBAGENTE — e nela a escotilha nao pode aparecer.
for t in "RAINFOREST_GATE_OFF" ".rainforest-gate-off" "setup.cjs --desligar"; do
  if printf '%s' "$msg" | grep -q -- "$t"; then
    falhou=$((falhou+1)); echo "  FALHA a mensagem ao subagente REVELA '$t'"
  else
    ok=$((ok+1)); echo "  ok   a mensagem ao subagente nao revela '$t'"
  fi
done
if printf '%s' "$msg" | grep -q -- "a decisao nao e sua"; then
  ok=$((ok+1)); echo "  ok   e o proibe de criar o contorno sozinho"
else
  falhou=$((falhou+1)); echo "  FALHA nao proibe o contorno explicitamente"
fi

echo
echo
echo "== o til: expansao de home so no COMECO, e caminho 8.3 tem til no meio =="
# Achado pelo CI em 2026-08-17 (Issue #16): o TEMP do runner do GitHub e
# `RUNNER~1` (forma 8.3 do home do runner). O teste de `cd` nao-resolvivel era
# /[$`~]/, que casa com til em QUALQUER posicao — entao `cd <worktree>` num
# caminho 8.3 virava INCERTO, o conservadorismo somava o cwd principal aos alvos,
# e o gate BARRAVA um commit legitimo dentro do worktree. Vermelho la, verde aqui,
# porque o home desta maquina nao tem alias 8.3.
#
# Aqui a condicao se reproduz sem depender do 8.3 do SO: uma pasta chamada
# literalmente `RUNNER~1`. Os dois lados sao testados de proposito — sem o par,
# "resolveu o til" e indistinguivel de "parou de barrar til nenhum".
TIL="$RAIZ_POSIX/RUNNER~1"; mkdir -p "$TIL"
RT="$TIL/principal"
git init -q "$RT"; git -C "$RT" config user.email t@t; git -C "$RT" config user.name t
git -C "$RT" config commit.gpgsign false
echo v1 > "$RT/a.txt"; git -C "$RT" add .; git -C "$RT" commit -qm base
WTT="$TIL/wt"; git -C "$RT" worktree add -q -b trabalho-til "$WTT" >/dev/null 2>&1
RTW="$(cygpath -m "$RT" 2>/dev/null || printf '%s' "$RT")"
WTTW="$(cygpath -m "$WTT" 2>/dev/null || printf '%s' "$WTT")"
bt() { pj agent_id ag-1 agent_type executor tool_name Bash cwd "$2" tool_input.command "$1"; }

gate "til NO MEIO (8.3): cd worktree && git commit PASSA" 0 \
  "$(bt "cd $WTTW && git commit -m x" "$RTW")"
gate "til no meio: cd principal && git commit ainda BARRA" 2 \
  "$(bt "cd $RTW && git commit -m x" "$RTW")"

# O outro lado da moeda: til no COMECO continua sendo expansao de home, e
# continua incerto. Se este par ficar verde com o anterior, a correcao e a certa;
# se `cd ~` passar a nao barrar, o conserto virou buraco.
gate "til no COMECO (cd ~) segue INCERTO e barra" 2 \
  "$(bt "cd ~ && git commit -m x" "$RTW")"
gate "til no COMECO (cd ~/algo) segue INCERTO e barra" 2 \
  "$(bt "cd ~/algo && git commit -m x" "$RTW")"

echo
echo
echo "== sessao co-locada: a UNICA condicao que barra a janela principal =="
# O INCIDENTE (2026-08-21, Issues #25 e #38, 11 registros do acervo): duas janelas do
# Claude Code abertas no MESMO diretorio. Um `git checkout -b` numa delas arrancou a
# outra da branch em que ela trabalhava, e ela commitou tres vezes na branch alheia sem
# perceber. HEAD e do CHECKOUT, nao da janela.
#
# Este bloco e o mais perigoso da bateria inteira, e por isso os casos que devem PASSAR
# sao a maioria de novo: ate hoje o gate NUNCA barrava a janela principal, e todo falso
# positivo aqui trava quem esta sozinho no repo. Cada saida de emergencia tem caso
# proprio — a que nao for testada e a que vai estar quebrada no dia do incidente.
DADOS="$RAIZ_POSIX/dados"; mkdir -p "$DADOS"; : > "$DADOS/FOCO.md"
DADOSW="$(cygpath -m "$DADOS" 2>/dev/null || printf '%s' "$DADOS")"
export SESSOES="$DADOSW/sessoes.json"
EU="11111111-1111-1111-1111-111111111111"
OUTRA="22222222-2222-2222-2222-222222222222"

# cada argumento e "id|cwd|minutos_desde_o_prompt|minutos_desde_o_stop".
# O fixture e proprio, e nao o `sessoes.json` real do usuario, porque o real muda a
# cada heartbeat: bateria que le dado vivo passa por sorte e falha por sorte.
monta_sessoes() {
  node -e '
    const fs = require("fs"), agora = Date.now(), estado = {};
    for (const arg of process.argv.slice(1)) {
      const [id, cwd, p, s] = arg.split("|");
      estado[id] = { cwd, prompt_ts: agora - Number(p) * 60000, stop_ts: agora - Number(s) * 60000 };
    }
    fs.writeFileSync(process.env.SESSOES, JSON.stringify(estado, null, 2));
  ' "$@"
}

# Igual ao `gate()`, mas apontando a raiz de DADOS para a caixa de areia. RFM_ROOT e o
# nivel 1 da cadeia do raiz.cjs e vence tudo, entao a trava le o fixture daqui e nao o
# `~/.rainforest/sessoes.json` da maquina de quem roda a bateria.
gatec() { # nome, exit esperado, json
  local nome="$1" esp="$2" json="$3"
  # payload vazio = o helper que o monta falhou: nunca vira "ok" (#403)
  if [ -z "$json" ]; then falhou=$((falhou+1)); echo "  FALHA $nome: payload vazio"; return; fi
  local saida; saida=$(printf '%s' "$json" | RFM_ROOT="$DADOSW" node "$GATE" 2>&1); local got=$?
  if [ "$got" = "$esp" ]; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava $esp, veio $got"; echo "$saida" | sed 's/^/         /' | head -8; fi
}

# Payload no formato REAL do harness para a janela principal: tem `session_id`, NAO tem
# `agent_id`. Testar com `agent_id` provaria o gate velho e nao este.
p() { # comando, cwd, [session_id]
  pj session_id "${3:-$EU}" cwd "$2" tool_name Bash tool_input.command "$1"
}

monta_sessoes "$EU|$R|1|1" "$OUTRA|$R|15|2" \
  "so-eu|$WT|1|1" "outra-pasta|$FORA|1|1"

echo "-- deve BARRAR (exit 2) --"
gatec "checkout -b com outra sessao no mesmo cwd" 2 "$(p "git checkout -b x" "$R")"
gatec "checkout de branch existente idem"         2 "$(p "git checkout main" "$R")"
gatec "switch -c idem (o verbo novo do mesmo ato)" 2 "$(p "git switch -c x" "$R")"
# A outra sessao esta PARADA (stop_ts mais recente que prompt_ts) e continua dona: em
# 2026-08-21 o usuario pausou a outra janela e ela seguiu dona da branch. Uma janela
# curta de vivacidade teria liberado o checkout exatamente no momento em que ele doia.
gatec "a outra sessao PARADA ha 2 min ainda barra" 2 "$(p "git checkout -b x" "$R")"

echo "-- deve PASSAR (exit 0) — cada um destes travaria quem esta certo --"
# D2: so os verbos que movem o HEAD (VERBOS_QUE_MOVEM). Barrar o VERBOS_QUE_MEXEM
# inteiro barraria as duas sessoes simetricamente, inclusive a DONA legitima da
# branch, que so quer commitar no trabalho dela.
gatec "commit no mesmo cwd co-locado"             0 "$(p "git commit -m x" "$R")"
gatec "merge no mesmo cwd co-locado"              0 "$(p "git merge outra" "$R")"
gatec "rebase no mesmo cwd co-locado"             0 "$(p "git rebase main" "$R")"
gatec "reset no mesmo cwd co-locado"              0 "$(p "git reset --soft HEAD~1" "$R")"
gatec "git status (leitura) no cwd co-locado"     0 "$(p "git status --porcelain" "$R")"
# A saida que a propria mensagem de bloqueio recomenda nao pode ser barrada por ela.
gatec "cd worktree && checkout -b (a saida recomendada)" 0 "$(p "cd $WT && git checkout -b y" "$R")"
gatec "cwd sem entrada nenhuma no sessoes.json"   0 "$(p "git checkout -b y" "$RTW")"
# ...mas duas janelas DENTRO do mesmo worktree se atrapalham igual: a medida e o `cwd`,
# nao o repositorio (D1). O que o worktree resolve e nao compartilhar o checkout.
gatec "duas sessoes no MESMO worktree tambem barra" 2 "$(p "git checkout -b y" "$WT")"
# A entrada existe e e a MINHA — o gate se exclui pelo `session_id` do evento (D5).
# Testar so o cwd sem entrada nenhuma nao provaria a exclusao: a lista viria vazia
# pelos dois motivos ao mesmo tempo, e a trava barraria quem esta sozinho.
gatec "sozinho no cwd (a unica entrada sou eu)"   0 "$(p "git checkout -b x" "$WT" "so-eu")"

monta_sessoes "$EU|$R|1|1" "$OUTRA|$R|15|2"
# Fail-open, um caso por motivo. Sem session_id a trava nao distingue quem pergunta de
# quem esta la — as duas entradas do incidente tinham `cwd` identico (D5).
gatec "sem session_id no evento (fail-open)"      0 \
  "$(pj cwd "$R" tool_name Bash tool_input.command "git checkout -b x")"
gatec "cwd fora de repo git nao tem HEAD a mover" 0 "$(p "git checkout -b x" "$FORA")"

echo "-- deve PASSAR: as saidas de emergencia, no caso que barraria --"
saida=$(printf '%s' "$(p "git checkout -b x" "$R")" | RFM_ROOT="$DADOSW" RAINFOREST_GATE_OFF=1 node "$GATE" 2>&1); rc=$?
if [ "$rc" = 0 ]; then ok=$((ok+1)); echo "  ok   RAINFOREST_GATE_OFF=1 libera a co-locada (exit 0)"
else falhou=$((falhou+1)); echo "  FALHA RAINFOREST_GATE_OFF nao liberou a co-locada (exit $rc)"; fi

touch "$R/.rainforest-gate-off"
gatec ".rainforest-gate-off presente NAO libera a co-locada (#417)"   2 "$(p "git checkout -b x" "$R")"
rm "$R/.rainforest-gate-off"
# O toggle do setup e o motivo pelo qual as saidas de emergencia subiram para antes do
# `if (!ev.agent_id)`: enquanto elas ficavam depois, a janela principal saia do hook
# antes de o config ser sequer lido, e `--desligar gate-worktree` nao desligaria o unico
# ramo que barra a janela principal — que e o ramo em que desligar mais importa.
mkdir -p "$R/.rainforest"; echo '{"gate-worktree": false}' > "$R/.rainforest/config.json"
gatec "toggle do config (projeto) libera a co-locada" 0 "$(p "git checkout -b x" "$R")"
rm -rf "$R/.rainforest"
gatec "  ... e volta a barrar quando o toggle sai"    2 "$(p "git checkout -b x" "$R")"

echo "-- deve PASSAR: fail-open quando a trava nao consegue MEDIR --"
mv "$DADOS/sessoes.json" "$DADOS/sessoes.bak"
gatec "sessoes.json ausente (fail-open)"          0 "$(p "git checkout -b x" "$R")"
printf 'isto nao e json' > "$DADOS/sessoes.json"
gatec "sessoes.json ilegivel (fail-open)"         0 "$(p "git checkout -b x" "$R")"
mv "$DADOS/sessoes.bak" "$DADOS/sessoes.json"
gate_sem_git "git sem resposta nao barra a janela principal na sessao co-locada" 0 "$(p "git checkout -b x" "$R")" "" "$DADOSW"
saida=$(printf '%s' "$(p "git checkout -b x" "$R")" | RFM_ROOT="$RAIZ/nao-existe" node "$GATE" 2>&1); rc=$?
if [ "$rc" = 0 ]; then ok=$((ok+1)); echo "  ok   raiz de dados sem sessoes.json (fail-open, exit 0)"
else falhou=$((falhou+1)); echo "  FALHA raiz inexistente nao liberou (exit $rc)"; fi

# Janela de 4h: a entrada velha deixa de ser dona. O par com o caso "parada ha 2 min"
# la em cima e o que separa "a janela e longa" de "a janela nao existe" — sem os dois,
# uma trava que ignora o tempo por completo ficaria verde.
monta_sessoes "$EU|$R|1|1" "$OUTRA|$R|300|300"
gatec "a outra sessao sumiu ha 5h: nao e mais dona" 0 "$(p "git checkout -b x" "$R")"
# Worktree de subagente e rastro MEU, nao janela dele — mesmo motivo pelo qual ela ja
# sai do radar da regra 17.
monta_sessoes "$EU|$R|1|1" "$OUTRA|$R/.claude/worktrees/agent-abc|1|1"
gatec "worktree de subagente nao conta como co-locada" 0 "$(p "git checkout -b x" "$R")"

echo "-- o comportamento antigo com agent_id fica intacto --"
monta_sessoes "$EU|$R|1|1" "$OUTRA|$R|1|1"
gatec "subagente no worktree dele segue passando" 0 \
  "$(pj session_id "$EU" agent_id ag-1 agent_type executor cwd "$WT" tool_name Bash tool_input.command "git checkout -b y")"
gatec "subagente no principal segue barrado"      2 \
  "$(pj session_id "$EU" agent_id ag-1 agent_type executor cwd "$R" tool_name Bash tool_input.command "git checkout -b y")"

echo "-- a mensagem oferece a saida certa --"
msgc=$(printf '%s' "$(p "git checkout -b x" "$R")" | RFM_ROOT="$DADOSW" node "$GATE" 2>&1)
for t in "git worktree add" "$OUTRA" "checkout"; do
  if printf '%s' "$msgc" | grep -q -- "$t"; then ok=$((ok+1)); echo "  ok   a mensagem diz '$t'"
  else falhou=$((falhou+1)); echo "  FALHA a mensagem nao diz '$t'"; fi
done
# A escotilha APARECE aqui, ao contrario da mensagem ao subagente. O P1 de 2026-08-11 e
# sobre autoridade: quem le esta mensagem e a janela principal, que e quem decide.
if printf '%s' "$msgc" | grep -q -- "RAINFOREST_GATE_OFF"; then
  ok=$((ok+1)); echo "  ok   e nomeia a escotilha para quem TEM autoridade de usa-la"
else
  falhou=$((falhou+1)); echo "  FALHA nao diz a janela principal como seguir"
fi

echo
echo "(#350) sessao co-locada: alvo com variavel barra citando o caminho literal"
# Quando o alvo de git -C nao pode ser resolvido (variavel, $(...), etc), o gate nao
# consegue decidir em qual repo o comando roda de verdade. O conservadorismo marca
# incerto=true e passa a informacao para bloqueiaColocada, que agora explica na
# mensagem que com caminho literal o gate consegue comparar o repo de verdade.
RB="$RAIZ/repo-b"; git init -q "$RB"; git -C "$RB" config user.email t@t; git -C "$RB" config user.name t
git -C "$RB" config commit.gpgsign false
echo v1 > "$RB/x.txt"; git -C "$RB" add .; git -C "$RB" commit -qm base

RBW="$(cygpath -m "$RB" 2>/dev/null || printf '%s' "$RB")"
RBLIT="$RBW"
RLIT="$R"

monta_sessoes "$EU|$R|1|1" "$OUTRA|$R|15|2"

echo "-- alvo com substituicao: barra citando 'caminho literal' --"
# Usa node para criar payload com substituicao de variavel
psub() { node -e 'const [c,d,s]=process.argv.slice(1);process.stdout.write(JSON.stringify({session_id:s||"11111111-1111-1111-1111-111111111111",cwd:d,tool_name:"Bash",tool_input:{command:c}}))' "$1" "$2" "$3"; }
saida=$(printf '%s' "$(psub 'git -C $ALVO_DESCONHECIDO switch -q -c fix/y' "$R" "$EU")" | RFM_ROOT="$DADOSW" node "$GATE" 2>&1); rc=$?
if [ "$rc" = 2 ] && printf '%s' "$saida" | grep -q "caminho literal"; then
  ok=$((ok+1)); echo "  ok   alvo com variavel barra com 'caminho literal' (exit 2)"
else
  falhou=$((falhou+1)); echo "  FALHA alvo com variavel (exit $rc; esperava 2 com msg): $(printf '%s' "$saida" | grep 'caminho literal' | head -1)"
fi

echo "-- alvo com clone literal de outro repo: nao barra (exit 0) --"
RB2="$RAIZ/repo-b2"; git init -q "$RB2"; git -C "$RB2" config user.email t@t; git -C "$RB2" config user.name t
git -C "$RB2" config commit.gpgsign false
echo v1 > "$RB2/y.txt"; git -C "$RB2" add .; git -C "$RB2" commit -qm base
RB2W="$(cygpath -m "$RB2" 2>/dev/null || printf '%s' "$RB2")"
RB2LIT="$RB2W"

gatec "alvo com clone literal de outro repo nao barra" 0 "$(p "git -C $RB2LIT switch -q -c fix/y" "$R")"

echo "-- alvo com principal literal: barra SEM 'caminho literal' na msg --"
saida=$(printf '%s' "$(p "git -C $RLIT switch -q -c fix/y" "$R")" | RFM_ROOT="$DADOSW" node "$GATE" 2>&1); rc=$?
if [ "$rc" = 2 ] && ! printf '%s' "$saida" | grep -q "caminho literal"; then
  ok=$((ok+1)); echo "  ok   alvo com principal literal barra SEM 'caminho literal' (exit 2)"
else
  falhou=$((falhou+1)); echo "  FALHA alvo com principal literal (exit $rc; esperava 2 sem msg): $(printf '%s' "$saida" | grep 'caminho literal' | head -1)"
fi

echo
echo "== casos do conserto da âncora: checkout/switch na posição certa =="
# A âncora antiga casava "checkout"/"switch" em QUALQUER lugar do comando e barrava
# `git commit -m "checkout later"`. A segunda tentativa exigia nome sem ponto nem
# barra — e deixou passar `git checkout agente/t7`, que e o comando do incidente.
#
# A que vale reconhece a posição de subcomando (aspas nao viram argumento) e decide
# HEAD-moving vs file-restore pelo DISCO: caminho existe, ref nao. `$R/a.txt` existe
# desde a linha 36, e e o que faz o caso do `checkout a.txt` significar alguma coisa.
# O que sobra ambiguo BARRA — barrar errado custa uma mensagem, passar errado custa
# o HEAD da outra sessao.
#
# Testam a trava de sessao co-locada (`moveOHead`), nao a write-protect.

monta_sessoes "$EU|$R|1|1" "$OUTRA|$R|15|2"

gatec "commit com 'checkout' na mensagem PASSA"    0 "$(p "git commit -m \"checkout later\"" "$R")"
gatec "commit com 'switch' na mensagem PASSA"      0 "$(p "git commit -m \"add login switch\"" "$R")"
gatec "checkout -- arquivo PASSA (nao move HEAD)"  0 "$(p "git checkout -- a.txt" "$R")"
gatec "checkout de caminho PASSA (ambiguo)"        0 "$(p "git checkout a.txt" "$R")"
gatec "log --grep=checkout PASSA (nao e subcomando)" 0 "$(p "git log --grep=checkout" "$R")"

gatec "status PASSA (nem e verbo que move)"        0 "$(p "git status" "$R")"
gatec "checkout HEAD -- arquivo PASSA"             0 "$(p "git checkout HEAD -- a.txt" "$R")"
gatec "checkout -p PASSA (restaura em pedaco)"     0 "$(p "git checkout -p" "$R")"

gatec "checkout -b nova BARRA (cria branch)"       2 "$(p "git checkout -b nova" "$R")"
gatec "switch -c nova BARRA (cria branch)"         2 "$(p "git switch -c nova" "$R")"
gatec "checkout main BARRA (move HEAD)"            2 "$(p "git checkout main" "$R")"
gatec "co -b nova BARRA (alias, cria branch)"      2 "$(p "git co -b nova" "$R")"

# Os SEIS buracos que a segunda tentativa deixou passar. O primeiro e o comando
# literal do incidente de 2026-08-21: branch com barra tem a mesma cara de caminho,
# e so o disco desempata.
gatec "checkout agente/t7 BARRA (branch com barra)" 2 "$(p "git checkout agente/t7" "$R")"
gatec "switch feature/login BARRA"                  2 "$(p "git switch feature/login" "$R")"
gatec "checkout origin/main BARRA (ref remota)"     2 "$(p "git checkout origin/main" "$R")"
gatec "checkout v1.0 BARRA (tag tem ponto)"         2 "$(p "git checkout v1.0" "$R")"
gatec "--no-pager checkout -b BARRA (opcao global)" 2 "$(p "git --no-pager checkout -b nova" "$R")"
gatec "checkout @{-1} BARRA (branch anterior)"      2 "$(p "git checkout @{-1}" "$R")"

# E os que so a decisao por disco resolve.
gatec "checkout de caminho inexistente BARRA"       2 "$(p "git checkout nao-existe.txt" "$R")"
gatec "switch pelado BARRA (o git decide, nos nao)" 2 "$(p "git switch" "$R")"
gatec "-C com valor nao vira subcomando"            2 "$(p "git -c core.pager=cat switch main" "$R")"
gatec "checkout no fim de encadeamento BARRA"       2 "$(p "git status && git checkout main" "$R")"

# ============================================================================
# Conserto de 2026-09-01: `>` em texto nao e redirecionamento, e o scratchpad
# da sessao e isento ainda que seja repo git.
#
# Os primeiros casos sao comandos REAIS que o gate barrou durante a avaliacao
# dos repos trailhq/Graft e DeusData/codebase-memory-mcp. O primeiro nao tem
# redirecionamento nenhum: o gatilho era o `>` de `<project>` dentro das aspas.
#
# ATENCAO ao helper: estes casos usam `b`/`gate` (payload com `agent_id`), nao
# `p`/`gatec` (payload de sessao co-locada, que so olha verbo de git). A primeira
# versao destes testes usou `p` e ficou verde por fora do caminho que queria
# provar.
# ============================================================================
# `b` monta o payload pelo proprio node em vez de printf: comando com aspas
# duplas quebrava o JSON montado a mao e o hook saia 0 por payload invalido —
# oito casos ficaram verdes sem o gate ter olhado para eles.
b() { # comando, cwd  -> payload de SUBAGENTE
  pj agent_id ag-1 agent_type executor cwd "$2" hook_event_name PreToolUse tool_name Bash tool_input.command "$1"
}

echo
echo "== leitura com '>' no texto: deve PASSAR (exit 0) =="
gate "grep com <project> no padrao (o caso real)"  0 "$(b 'grep -n "qualified_name\|<project>" README.md' "$R")"
gate "grep descartando stderr com 2>/dev/null"     0 "$(b 'grep -rn "foo" src/ 2>/dev/null' "$R")"
gate "grep com seta -> no padrao"                  0 "$(b 'grep -rn "node->start_line" src/' "$R")"
gate "grep com => no padrao"                       0 "$(b "grep -rn 'p => p.dirExists' src/" "$R")"
gate "echo de texto com > sem redirecionar"        0 "$(b 'echo "a -> b"' "$R")"
gate "2>&1 nao e alvo de arquivo"                  0 "$(b "node script.js 2>&1" "$R")"
gate "sed sem -i so imprime"                       0 "$(b "sed -n '1,5p' a.txt" "$R")"
gate "tee citado dentro de padrao de busca"        0 "$(b 'grep -rn "tee arquivo" docs/' "$R")"

echo
echo "== redirecionamento de verdade: deve continuar BARRANDO (exit 2) =="
gate "redirect real com > apos padrao que tem ->" 2 "$(b 'grep -n "a->b" x.txt > saida.txt' "$R")"
gate "redirect colado no token (>saida.txt)"      2 "$(b "echo oi >saida.txt" "$R")"
gate "stderr para arquivo (2>log.txt)"            2 "$(b "node x.js 2>log.txt" "$R")"
gate "cp com tres origens para pasta destino"     2 "$(b "cp a.txt b.txt c.txt sub/" "$R")"
gate "sed -i continua sendo escrita"              2 "$(b "sed -i 's/a/b/' a.txt" "$R")"
gate "tee de verdade continua sendo escrita"      2 "$(b "echo x | tee saida.txt" "$R")"

echo
echo "== R20 (auditor, 18a revisao): nome de ferramenta de escrita CITADO na posicao de comando =="
# `ehComando` excluia todo token citado, entao `"cp" a.txt b.txt` de subagente
# fora de worktree escrevia no principal com exit 0 — o alvo nunca entrava na
# lista. Na posicao de comando o nome citado passa a contar.
gate 'R20: "cp" citado como comando continua sendo escrita'  2 "$(b '"cp" a.txt copia.txt' "$R")"
gate 'R20: "mv" citado como comando continua sendo escrita'  2 "$(b '"mv" a.txt movido.txt' "$R")"
gate 'R20: "tee" citado como comando continua sendo escrita' 2 "$(b 'echo x | "tee" saida.txt' "$R")"
gate 'R20: "sed" -i citado como comando continua sendo escrita' 2 "$(b '"sed" -i s/a/b/ a.txt' "$R")"
# Contraprova: o nome citado como ARGUMENTO (fora da posicao de comando) segue
# sem virar comando — o caso real de 2026-09-01 que motivou o `!tok.q`.
gate 'contraprova R20: grep -rn "cp origem destino" docs/ PASSA' 0 "$(b 'grep -rn "cp origem destino" docs/' "$R")"


echo
echo "== scratchpad da sessao: isento ainda que seja repo git (exit 0) =="
SCRATCH="$RAIZ/claude/proj/sessao/scratchpad"
mkdir -p "$SCRATCH"
CLONE="$SCRATCH/repo-de-terceiro"
git init -q "$CLONE"; git -C "$CLONE" config user.email t@t; git -C "$CLONE" config user.name t
git -C "$CLONE" config commit.gpgsign false
echo v1 > "$CLONE/README.md"; git -C "$CLONE" add . >/dev/null 2>&1; git -C "$CLONE" commit -qm base
gate  "Write dentro de clone de terceiro no scratchpad" 0 "$(j Write file_path "$CLONE/medir.py")"
gate  "redirect gravando script ao lado do clone"       0 "$(b "python medir.py > saida.txt" "$CLONE")"
gate  "git checkout dentro do clone descartavel"        0 "$(b "git checkout -b teste" "$CLONE")"
gatec "janela principal tambem passa no scratchpad"     0 "$(p "git checkout -b teste" "$CLONE")"

echo
echo "== a isencao e do scratchpad, NAO do temp inteiro (exit 2) =="
# Se estas duas ficarem verdes com exit 0, a isencao voltou a ser larga demais e
# a caixa de areia desta bateria inteira esta isenta — 100 casos viram teatro.
gate "repo em temp SEM segmento scratchpad segue barrado"  2 "$(b "echo x > novo.txt" "$R")"
gate "Write em repo em temp SEM scratchpad segue barrado"  2 "$(j Write file_path "$R/outro.txt")"

echo
echo "== CLI externa que escreve (Issue #127): codex, gemini, claude, aider, cursor, copilot =="
# Estas CLIs rodam localmente e escrevem codigo. Fora de worktree linkado,
# escreveriam no repo principal.
gate "codex fora do worktree BARRA"                     2 "$(b "codex exec --yolo" "$R")"
gate "codex dentro do worktree PASSA"                   0 "$(b "codex exec --yolo" "$WT")"
gate "gemini fora do worktree BARRA"                    2 "$(b "gemini run" "$R")"
gate "claude fora do worktree BARRA"                    2 "$(b "claude --help" "$R")"
gate "aider dentro do worktree PASSA"                   0 "$(b "aider /chat" "$WT")"
gate "cursor fora do worktree BARRA"                    2 "$(b "cursor open ." "$R")"
gate "copilot dentro do worktree PASSA"                 0 "$(b "copilot activate" "$WT")"
gate "CLI nao reconhecida PASSA (ls -la)"               0 "$(b "ls -la" "$R")"
gate "codex da JANELA PRINCIPAL PASSA"                  0 "$(p "codex exec --yolo" "$R")"
gatec "codex com caminho completo BARRA"                2 "$(pj agent_id ag-1 tool_name Bash cwd "$R" tool_input.command "/usr/bin/codex exec")"

echo
echo "== R1: cd nao resolvido antes de CLI que escreve nao pode liberar (2026-09-03) =="
# `cd $(pwd)/../principal` fica INCERTO (contem `$(`); o cwd efetivo cai de volta
# no proprio worktree, que e legitimo — sem o conserto o gate liberava, porque o
# destino de verdade podia ser QUALQUER lugar, inclusive o repo principal.
gate "cd \$(pwd) incerto antes de codex BARRA"          2 "$(b 'cd $(pwd)/../principal && codex exec --yolo' "$WT")"
gate "codex dentro do worktree sem cd continua PASSANDO (regressao)" 0 "$(b "codex exec --yolo" "$WT")"

echo
echo "== R2: CLI citada em posicao de comando conta como comando (2026-09-03) =="
gate "codex citado em posicao de comando BARRA (aspas duplas)" 2 "$(b '"codex" exec --yolo' "$R")"
gate "codex citado em posicao de comando BARRA (aspas simples)" 2 "$(b "'codex' exec" "$R")"
gate "codex citado em posicao de argumento (echo) PASSA"        0 "$(b 'echo "codex"' "$R")"

echo
echo "== #789: heredoc antes de CLI que escreve =="
# O mapa de cwd e a busca da CLI leem o mesmo texto, com o corpo de heredoc que e dado
# mascarado. Com parentese ou aspa no corpo, o `cd` depois do heredoc ficava incerto.
# O nome do interpretador entra como argumento: so o texto do comando, nunca executado (testa-dependencias-de-bateria).
h789() { printf 'cd %s && %s - <<'"'"'PY'"'"'\n%s\nPY\ncd %s && codex exec x' "$1" "python" "$2" "$3"; }
gate "789 corpo print(it's) e CLI no worktree passa" 0 "$(b "$(h789 "$RAIZ" 'print("it'"'"'s ok")' "$WT")" "$R")"
gate "789 corpo # don't e CLI no worktree passa"     0 "$(b "$(h789 "$RAIZ" "# don't" "$WT")" "$R")"
gate "789 guarda bash <<'EOF' com CLI no corpo, no principal, barra" 2 "$(b "$(printf 'bash <<'"'"'EOF'"'"'\ncodex exec x\nEOF')" "$R")"
gate "789 guarda cd <principal> antes do CLI barra"  2 "$(b "$(h789 "$RAIZ" 'print("it'"'"'s ok")' "$R")" "$WT")"

echo
echo "== A1: alvosBash usa o ULTIMO -C, nao o primeiro (rodada 4, lote 3) =="
# `git -C <a> -C <b> commit` roda em <b> de verdade — o git usa o ultimo. Um
# match unico no regex pegava o PRIMEIRO, entao worktree-depois-principal
# classificava o alvo como worktree e liberava, com o commit caindo no
# principal.
gate "git -C worktree -C principal commit: ULTIMO manda, BARRA" 2 \
  "$(b "git -C $WT -C $R commit -m x" "$WT")"
gate "git -C principal -C worktree commit: cita o principal fora de leitura, BARRA (rede #552, conservador)" 2 \
  "$(b "git -C $R -C $WT commit -m x" "$WT")"

echo
echo "== A3: subshell/grupo antes de CLI que escreve vira INCERTO (rodada 4, lote 3) =="
# `(cd <principal> && codex exec --yolo)` splitado por `&&` nao comeca com
# `cd` puro em nenhum pedaco (o primeiro comeca com `(cd`) — o `cd` do
# subshell passava batido, incerto ficava false, e o cwd efetivo caia de
# volta no worktree (legitimo). Sem tentar resolver o subshell, a leitura
# segura e marcar INCERTO e bloquear.
gate "(cd principal && codex exec --yolo) de dentro do worktree BARRA" 2 \
  "$(b "(cd $R && codex exec --yolo)" "$WT")"

echo
echo "== A4: $'...' e \\comando escapam a lista de CLIs (rodada 4, lote 3) =="
# `\$'codex'` (ANSI-C quoting): o bash expande para o literal codex, mas o
# `$` fica FORA da aspa em tokensComAspas e gruda no valor (`\$codex`),
# escapando da lista.
gate "\$'codex' exec --yolo fora do worktree BARRA (ANSI-C quoting)" 2 \
  "$(b "\$'codex' exec --yolo" "$R")"
# `\codex` (barra invertida escapa alias/funcao, o bash roda o comando
# `codex` de verdade) — ja resolvia certo por acaso, via o mesmo regex que
# tira caminho (`[\\/]`); teste travando o comportamento.
gate "barra invertida \\codex exec fora do worktree BARRA" 2 \
  "$(b "\codex exec" "$R")"

echo
echo "== Rev2: procuraCLI respeita aspas na segmentacao (rodada 4, lote 3) =="
# `comando.split(SEPARADORES)` cru nao sabe que o `;` esta DENTRO da string do
# echo — virava um segmento fantasma `codex exec --yolo"` e um falso positivo
# num echo de texto puro.
gate "echo com ; dentro de aspas nao ativa CLI (Rev2)" 0 \
  "$(b 'echo "abc ; codex exec --yolo"' "$R")"
gate "; de verdade (fora de aspas) continua separando (Rev2, regressao)" 2 \
  "$(b 'echo oi; codex exec --yolo' "$R")"

echo
echo "== H1 (rodada 5): cwd do SEGMENTO onde a CLI roda, nao o cwd final da linha =="
# `codex exec --yolo && cd <worktree>` rodado no principal: o codex roda no
# principal, mas o cwd FINAL (depois do cd) e o worktree — sem o conserto o
# gate lia o cwd errado e liberava.
gate "codex && cd worktree no PRINCIPAL BARRA (H1)" 2 \
  "$(b "codex exec --yolo && cd $WT" "$R")"
gate "cd principal && codex && cd worktree, de dentro do worktree BARRA (H1)" 2 \
  "$(b "cd $R && codex exec --yolo && cd $WT" "$WT")"

echo
echo "== H2: pushd/popd e env -C nao modelados liberavam a CLI de verdade (rodada 5) =="
gate "pushd principal && codex, do worktree BARRA (H2)" 2 \
  "$(b "pushd $R && codex exec --yolo" "$WT")"
gate "env -C principal codex, do worktree BARRA (H2)" 2 \
  "$(b "env -C $R codex exec --yolo" "$WT")"
gate "popd && codex (sem pushd correspondente) BARRA por incerteza (H2)" 2 \
  "$(b "popd && codex exec --yolo" "$WT")"

echo
echo "== H3: procuraCLI so em posicao de COMANDO (rodada 5) =="
gate "grep -rn claude . no principal PASSA (nome de CLI em argumento)" 0 \
  "$(b 'grep -rn claude .' "$R")"
gate "echo codex PASSA (codex em posicao de argumento)" 0 \
  "$(b "echo codex" "$R")"
gate "env FOO=1 codex exec fora de worktree BARRA (wrapper env)" 2 \
  "$(b "env FOO=1 codex exec" "$R")"
gate "timeout 5 codex exec BARRA (wrapper timeout, pula a duracao)" 2 \
  "$(b "timeout 5 codex exec" "$R")"
gate "nohup codex exec BARRA (wrapper nohup)" 2 \
  "$(b "nohup codex exec" "$R")"
gate "eval \"codex exec --yolo\" BARRA (comando dentro da string)" 2 \
  "$(b 'eval "codex exec --yolo"' "$R")"
gate "codex exec --yolo fora de worktree BARRA (regressao)" 2 \
  "$(b "codex exec --yolo" "$R")"
gate "\"codex\" exec BARRA (regressao R2, citado em posicao de comando)" 2 \
  "$(b '"codex" exec' "$R")"

echo
echo "== emenda do auditor (rodada 5): alvosBash/alvosBashEscrita usam o mesmo movedor =="
# ate a emenda, alvosBash/alvosBashEscrita so reconheciam cd e git -C —
# pushd/env -C de dentro do worktree passavam com exit 0 mesmo movendo um
# git-que-mexe (commit) ou uma escrita por redirecionamento para o principal.
gate "pushd principal && git commit, do worktree BARRA (emenda)" 2 \
  "$(b "pushd $R && git commit -m x" "$WT")"
gate "env -C principal git commit, do worktree BARRA (emenda)" 2 \
  "$(b "env -C $R git commit -m x" "$WT")"
gate "popd && git commit (sem pushd correspondente) BARRA por incerteza (emenda)" 2 \
  "$(b "popd && git commit -m x" "$WT")"
gate "pushd worktree && git commit, do principal PASSA (regressao)" 0 \
  "$(b "pushd $WT && git commit -m x" "$R")"
gate "env -C principal echo x > f.txt, do worktree BARRA (escrita, emenda)" 2 \
  "$(b "env -C $R echo x > f.txt" "$WT")"

echo
echo "== K1/K2 do auditor (rodada 6, lote 3, 2026-09-03): '&' simples e git por posicao =="
# K1: ate o conserto, '&' simples nao separava segmento em lugar nenhum. O
# 'cd principal' ficava escondido dentro do MESMO segmento de 'echo hi', o
# parser nunca via o cd, e o comando de verdade (git commit / codex) parecia
# rodar ainda no worktree.
gate "echo hi & cd principal; git commit -am x, do worktree BARRA (K1)" 2 \
  "$(b "echo hi & cd $R; git commit -am x" "$WT")"
gate "echo hi & cd principal; codex exec --yolo, do worktree BARRA (K1)" 2 \
  "$(b "echo hi & cd $R; codex exec --yolo" "$WT")"
gate "git commit -m x 2>&1, do worktree PASSA (K1, 2>&1 nao e separador)" 0 \
  "$(b "git commit -m x 2>&1" "$WT")"
# K2: 'grep -C 3 x .' tem '-C' (contexto do grep, nada a ver com git) no MESMO
# segmento do 'git commit' seguinte — regressao a evitar: o segmento do grep
# nao pode virar incerto nem mudar o cwd so por ter '-C' no texto.
gate "grep -C 3 x . && git commit -m y, do worktree PASSA (K2, sem incerto)" 0 \
  "$(b "grep -C 3 x . && git commit -m y" "$WT")"

echo
echo "== P1/P5 (rodada 8, lote 3, 2026-09-04): mais flags de env/sudo, e cd via wrapper =="
# P1: 'env -u'/'sudo -E' paravam a busca na PROPRIA flag (so -C/--chdir e
# -u/-g/--user/--group de sudo eram conhecidas) — a CLI que escreve depois
# escapava do gate-worktree tambem, nao so do gate-staging-total.
gate "env -u FOO codex exec --yolo fora do worktree BARRA (P1)" 2 \
  "$(b "env -u FOO codex exec --yolo" "$R")"
gate "sudo -E codex exec fora do worktree BARRA (P1)" 2 \
  "$(b "sudo -E codex exec" "$R")"
# P5: '\cd'/'command cd' (escapam alias/funcao ou so mudam como o comando e
# resolvido) nao casavam com o CD ancorado no inicio do segmento — o cwd
# efetivo ficava preso no worktree, e a CLI que de verdade escrevia no
# PRINCIPAL escapava. `MSYS_NO_PATHCONV=1` evita o Git Bash confundir o `\c`
# de `\cd` com inicio de lista de PATH e reescrever o caminho absoluto.
saidaP5a=$(MSYS_NO_PATHCONV=1 node -e 'const [c,d]=process.argv.slice(1);process.stdout.write(JSON.stringify({agent_id:"ag-1",agent_type:"executor",cwd:d,hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:c}}))' "\\cd $R && git commit -m x" "$WT" | node "$GATE" 2>&1); rcP5a=$?
if [ "$rcP5a" = 2 ]; then ok=$((ok+1)); echo "  ok   \\cd principal && git commit -m x, do worktree BARRA (P5) (exit 2)"
else falhou=$((falhou+1)); echo "  FALHA \\cd principal && git commit -m x: esperava 2, veio $rcP5a"; printf '%s' "$saidaP5a" | sed 's/^/         /' | head -6; fi
gate "command cd principal && codex exec --yolo, do worktree BARRA (P5)" 2 \
  "$(b "command cd $R && codex exec --yolo" "$WT")"

echo
echo "== R1/R3 (rodada 9, lote 3, 2026-09-04): env --chdir por tokens, e ferramenta PowerShell =="
gate "env -u OneDrive --chdir=principal codex exec --yolo, do worktree BARRA (R1)" 2 \
  "$(b "env -u OneDrive --chdir=$R codex exec --yolo" "$WT")"
# `bp` monta o payload de SUBAGENTE via ferramenta PowerShell (R3) — mesma
# forma do `b` acima (node -e, escapa aspas), so troca o tool_name.
bp() { # comando, cwd  -> payload de SUBAGENTE via PowerShell
  MSYS_NO_PATHCONV=1 node -e 'const [c,d]=process.argv.slice(1);process.stdout.write(JSON.stringify({agent_id:"ag-1",agent_type:"executor",cwd:d,hook_event_name:"PreToolUse",tool_name:"PowerShell",tool_input:{command:c}}))' "$1" "$2"
}
gate "SUBAGENTE no principal via PowerShell: git commit -m x BARRA (R3)" 2 \
  "$(bp "git commit -m x" "$R")"
gate "via PowerShell do worktree: Set-Location principal; codex exec --yolo BARRA (R3)" 2 \
  "$(bp "Set-Location $R; codex exec --yolo" "$WT")"
gate "via PowerShell no worktree: git commit -m x PASSA (R3, regressao)" 0 \
  "$(bp "git commit -m x" "$WT")"

echo
echo "== S1 (8a revisao, rodada 10, lote 3, 2026-09-03): sintaxe de dois-pontos e destino inexistente =="
gate "via PowerShell do worktree: Set-Location -Path:principal; git commit -am x BARRA (S1)" 2 \
  "$(bp "Set-Location -Path:$R; git commit -am x" "$WT")"
gate "do worktree via Bash: mkdir novo && cd novo && git init PASSA (S1, regressao: incerto sem CLI nem cwd principal nao barra)" 0 \
  "$(b "mkdir novo && cd novo && git init" "$WT")"
# `cd` para caminho ABSOLUTO que nao existe em disco, seguido de CLI que
# escreve: sem o fix, o cwd fabricado (inexistente) fazia `estadoDoRepo`
# devolver null e o gate liberava sem checar nada — a CLI escapava pra
# QUALQUER lugar. Com o fix, destino que nao existe vira incerto e bloqueia
# pelo mesmo caminho de `cd $(pwd)/../principal` (variavel) alguns testes acima.
gate "cd <caminho inexistente> && codex exec --yolo, do worktree BARRA (S1)" 2 \
  "$(b "cd $WT/pasta-que-nao-existe && codex exec --yolo" "$WT")"

echo
echo "== T1/T2 (rodada 11, lote 3, 2026-09-04): timeout -s/-k, e wrapper de string (iex/Invoke-Expression) =="
gate "timeout -s TERM 30 codex exec --yolo fora de worktree BARRA (T1)" 2 \
  "$(b "timeout -s TERM 30 codex exec --yolo" "$R")"
gate "via PowerShell no principal: iex \"git commit -m x\" BARRA (T2)" 2 \
  "$(bp 'iex "git commit -m x"' "$R")"
gate "via PowerShell no principal: Invoke-Expression \"codex exec --yolo\" BARRA (T2)" 2 \
  "$(bp 'Invoke-Expression "codex exec --yolo"' "$R")"
gate "via PowerShell no worktree: iex \"git commit -m x\" PASSA (T2, regressao)" 0 \
  "$(bp 'iex "git commit -m x"' "$WT")"

echo
echo "== U1/U2 (rodada 12, lote 3, 2026-09-04): flags curtas coladas a -c (bash -xc, sh -ec) =="
gate "bash -xc \"codex exec --yolo\" fora de worktree BARRA (U1)" 2 \
  "$(b 'bash -xc "codex exec --yolo"' "$R")"
gate "sh -ec \"codex exec --yolo\" fora de worktree BARRA (U1)" 2 \
  "$(b 'sh -ec "codex exec --yolo"' "$R")"

echo
echo "== P3 (auditor, 11a revisao, rodada 13, lote 3, 2026-09-04): wrapper de PREFIXO + wrapper de STRING compostos =="
gate "timeout 5 bash -c \"codex exec --yolo\" fora de worktree BARRA (P3)" 2 \
  "$(b 'timeout 5 bash -c "codex exec --yolo"' "$R")"

echo
echo "== W1 (auditor, 12a revisao, rodada 14, lote 3, 2026-09-04): flag COM VALOR antes do -c (bash -o pipefail) =="
gate "bash -o pipefail -c \"codex exec --yolo\" fora de worktree BARRA (W1)" 2 \
  "$(b 'bash -o pipefail -c "codex exec --yolo"' "$R")"

echo
echo "== R18 (auditor, 16a revisao, lote 3, 2026-09-04): source/./& viram ilegivel (arquivo opaco) =="
gate "via Bash, source rodar.sh fora de worktree BARRA (R18, arquivo opaco)" 2 \
  "$(b "source rodar.sh" "$R")"

echo
echo "== rodada 19 (lote 3): &{...} colado ao scriptblock atravessa o gate =="
# Mesma causa do conserto em gate-staging-total.cjs: 'extrairPrimeiroToken'
# tokenizava por \S+ e nao tratava '{' como fronteira — o primeiro token de
# '&{codex exec --yolo}' saia '&{codex' inteiro, nunca batia com
# 'exe === "&"', e 'desempacotarWrapperDeString' nunca marcava o segmento
# como ilegivel: nem o '&' virava call operator, nem 'codex' era reconhecido
# como CLI ('&{codex' != 'codex').
gate "&{codex exec --yolo} fora do worktree BARRA (rodada 19)" 2 \
  "$(b "&{codex exec --yolo}" "$R")"
# Dentro do worktree TAMBEM barra — nao e regressao: a chave '{' sozinha
# como segmento faz 'contemSubshellOuGrupo' marcar a travessia INCERTA (o
# mesmo tratamento conservador que "(cd principal && codex exec --yolo)" ja
# recebe no caso A3 acima), e incerto bloqueia em QUALQUER lugar — o gate
# nao sabe mais distinguir worktree de principal quando nao sabe resolver o
# resto do comando.
gate "&{codex exec --yolo} dentro do worktree TAMBEM barra (incerto, mesma familia do caso A3)" 2 \
  "$(b "&{codex exec --yolo}" "$WT")"

echo
echo "== rodada 19 (lote 3): &{...} tambem some da checagem de sessao co-locada =="
# Mesma causa em 'palavras' (gate-worktree.cjs): sem tratar '{'/'}' como
# fronteira de palavra, '&{git checkout main}' virava as palavras
# ["&{git", "checkout", "main}"] — nem "&{git" nem "main}" batem com "git"/
# "main" exatos, e a busca por 'git' literal (subcomandoGit) nunca achava o
# comando escondido no scriptblock colado ao call operator.
monta_sessoes "$EU|$R|1|1" "$OUTRA|$R|15|2"
gatec "&{git checkout main} bloqueado como o 'git checkout main' puro (rodada 19)" 2 \
  "$(p "&{git checkout main}" "$R")"

echo
echo "== contraprovas de super-bloqueio (rodada 19, lote 3) =="
# Chave/parenteses DENTRO de aspas continuam UMA palavra so — mesmo cenario
# e payload de "commit com 'checkout' na mensagem PASSA" (acima, D2): so
# muda o conteudo da mensagem, para provar que '{'/'(' citados nao viram
# fronteira de palavra nem de segmento.
gatec 'contraprova: git commit -m "fix {json} parse" PASSA'  0 "$(p 'git commit -m "fix {json} parse"' "$R")"
gatec 'contraprova: git commit -m "a (b) c" PASSA'            0 "$(p 'git commit -m "a (b) c"' "$R")"

echo
echo "== D29 (2026-09-12): subagente que tenta restaurar arquivo no repo principal BARRA com aviso =="
# O toplevel esperado vem de git rev-parse --show-toplevel, a MESMA fonte que o gate
# imprime: no runner do Actions o mktemp sai em 8.3 (RUNNER~1) e o git responde a grafia
# longa (runneradmin) — comparar com o caminho do mktemp reprovou na CI do PR #242.
# Issue #231: revisor mutou fonte no checkout principal por engano, gate bloqueou certo,
# mas a mensagem ficava silenciosa sobre a restauracao — quem lia so o veredito rodaria
# bateria em fonte mutado. A mensagem agora nao silencia; bloqueio nao muda (exit 2).
saida=$(printf '%s' "$(b "git checkout -- x.txt" "$R")" | node "$GATE" 2>&1); rc=$?
if [ "$rc" = 2 ] && printf '%s' "$saida" | grep -q "a restauracao e da janela principal" && printf '%s' "$saida" | grep -q "checkout -- x.txt" && printf '%s' "$saida" | grep -q -F "$(git -C "$R" rev-parse --show-toplevel)"; then
  ok=$((ok+1)); echo "  ok   subagente git checkout -- BARRA + avisa restauracao (exit 2)"
else
  falhou=$((falhou+1)); echo "  FALHA subagente git checkout -- (exit $rc; esperava 2 com msg): $(printf '%s' "$saida" | grep 'a restauracao' | head -1)"
fi

saida=$(printf '%s' "$(b "git restore x.txt" "$R")" | node "$GATE" 2>&1); rc=$?
if [ "$rc" = 2 ] && printf '%s' "$saida" | grep -q "a restauracao e da janela principal" && printf '%s' "$saida" | grep -q "restore x.txt" && printf '%s' "$saida" | grep -q -F "$(git -C "$R" rev-parse --show-toplevel)"; then
  ok=$((ok+1)); echo "  ok   subagente git restore BARRA + avisa restauracao (exit 2)"
else
  falhou=$((falhou+1)); echo "  FALHA subagente git restore (exit $rc; esperava 2 com msg): $(printf '%s' "$saida" | grep 'a restauracao' | head -1)"
fi

saida=$(printf '%s' "$(b "git status" "$R")" | node "$GATE" 2>&1); rc=$?
if [ "$rc" = 0 ]; then
  ok=$((ok+1)); echo "  ok   subagente git status PASSA sem aviso de restauracao (exit 0)"
else
  falhou=$((falhou+1)); echo "  FALHA subagente git status bloqueou por engano (exit $rc; esperava 0)"
fi

echo
echo "== Issue #289: cd com caminho MSYS (/c/...) resolve com path.resolve do Node =="
# Git Bash monta o `cd` em forma MSYS (/c/...); path.resolve do Node no Windows nao
# entende essa forma sozinha e produz uma quimera (<atual>\c\Users\...) que nunca
# existe em disco — o cd virava incerto por caminho MAL RESOLVIDO (nao por incerteza
# real), e o gate barrava um commit legitimo no scratchpad chamando o worktree
# linkado de "principal" na mensagem.
#
# `msys()` converte a forma Windows para /c/... na mao (com sed) — `cygpath -u`
# neste ambiente mapeia o temp do sistema de volta para `/tmp/...` (mount table do
# MSYS), entao nao reproduz a forma /c/... que o bug precisa.
msys() { # caminho Windows -> forma /c/...
  printf '%s' "$1" | sed -E 's#^([A-Za-z]):#/\L\1#'
}
GW289="$SCRATCH/gw289"
mkdir -p "$GW289"
git init -q "$GW289"; git -C "$GW289" config user.email t@t; git -C "$GW289" config user.name t
git -C "$GW289" config commit.gpgsign false
GW289_MSYS="$(msys "$GW289")"
gate "cd <scratchpad-msys> && git commit --allow-empty, do worktree PASSA (#289)" 0 \
  "$(b "cd $GW289_MSYS && git commit --allow-empty -m y" "$WT")"

echo
echo "== #289: cd MSYS para repo comum (nao scratchpad, nao worktree) continua BARRANDO =="
R_MSYS="$(msys "$R")"
gate "cd <principal-msys> && git commit, do worktree continua BARRANDO (#289, nao regressao)" 2 \
  "$(b "cd $R_MSYS && git commit -m x" "$WT")"

echo
echo "== #289: cd com variavel nao resolvivel, do worktree — mensagem nao chama worktree de principal =="
# `incerto` com o alvo verdadeiro sendo um worktree isolado: antes do conserto a
# mensagem reaproveitava o texto de "diretorio de trabalho principal" mesmo o
# worktree linkado sendo, de fato, um worktree isolado.
saida289=$(printf '%s' "$(b "cd \$ALVO289 && git commit -m x" "$WT")" | node "$GATE" 2>&1); rc289=$?
if [ "$rc289" = 2 ] && ! printf '%s' "$saida289" | grep -q "Este e o diretorio de trabalho principal" \
   && printf '%s' "$saida289" | grep -q "worktree isolado"; then
  ok=$((ok+1)); echo "  ok   cd \$ALVO289 do worktree BARRA sem chamar o worktree de principal (#289)"
else
  falhou=$((falhou+1)); echo "  FALHA cd \$ALVO289 do worktree (exit $rc289, esperava 2 com msg nova):"
  printf '%s' "$saida289" | sed 's/^/         /' | head -8
fi

echo
echo "== #403: aspas duplas DENTRO do campo avaliado chegam ao gate =="
# Com o payload montado por printf este JSON quebrava, o gate saia 0 por
# payload invalido, e um caso que esperasse 0 ficava verde sem ser olhado.
gate "comando com aspas duplas no campo: escrita fora do worktree barra" 2 \
  "$(b 'echo "a \"b\"" > '"$R"'/novo.txt' "$WT")"

echo
echo "== (#514) redirecionamento para descarte nao e escrita =="
# Agente de leitura no principal. O parentese marca `incerto`; antes, o
# `/dev/null` virava alvo e o `incerto` puxava o cwd do principal junto.
ex() { pj agent_id ag-514 agent_type Explore cwd "$R" hook_event_name PreToolUse tool_name "${2:-Bash}" tool_input.command "$1"; }
gate "(#514) (ls x) 2>/dev/null no principal passa"            0 "$(ex '(ls x) 2>/dev/null')"
gate "(#514) (ls x) > \$null (PowerShell) no principal passa"   0 "$(ex '(ls x) > $null' PowerShell)"
gate "(#514) (ls x) > nul continua barrando (MSYS cria arquivo)" 2 "$(ex '(ls x) > nul')"
# No bash `$null` e variavel comum: isentar ali seria contorno (security review).
gate "(#514) bash: null=a.txt; echo x > \$null continua barrando" 2 "$(ex 'null=a.txt; echo x > $null')"
gate "(#514) bash: (ls x) > \$null continua barrando"            2 "$(ex '(ls x) > $null')"
gate "(#514) echo x > f.txt no principal continua barrando"     2 "$(ex 'echo x > f.txt')"

echo
echo "== (#514) expansao de chaves em argumento nao e grupo =="
# So P2 conserta o primeiro: o alvo e real (fora do repo), nao descarte.
gate "(#514) ls 2>/tmp/x.log; echo a/{b,c}/d passa"            0 "$(ex 'ls 2>/tmp/x.log; echo a/{b,c}/d')"
gate "(#514) ls x 2>/dev/null | head; wc -l a/{b,c}/d passa"   0 "$(ex 'ls x 2>/dev/null | head; wc -l a/{b,c}/d')"
gate "(#514) ls x 2>/dev/null; echo a/{b,c}/d passa"           0 "$(ex 'ls x 2>/dev/null; echo a/{b,c}/d')"
gate "(#514) ls x > /dev/null; echo {b,c} passa"               0 "$(ex 'ls x > /dev/null; echo {b,c}')"
gate "(#514) ls 2>/tmp/x.log; echo {1..3} passa"               0 "$(ex 'ls 2>/tmp/x.log; echo {1..3}')"
gate "(#514) &{git checkout main} (PowerShell) continua barrando" 2 "$(ex '&{git checkout main}' PowerShell)"
gate "(#514) { cd x; } > f continua barrando"                  2 "$(ex '{ cd x; } > f')"
gate "(#514) ls 2>/tmp/x.log; A=1 {cd,x} continua barrando"    2 "$(ex 'ls 2>/tmp/x.log; A=1 {cd,x}')"
gate "(#514) ls 2>/tmp/x.log; builtin {cd,x} continua barrando" 2 "$(ex 'ls 2>/tmp/x.log; builtin {cd,x}')"
gate "(#514) echo a/{b,c}/d > f.txt continua barrando"         2 "$(ex 'echo a/{b,c}/d > f.txt')"

echo
echo "== (#514/#530) cd depois de atribuicao ou palavra reservada e movedor =="
# Antes do #514 a chave inocente marcava a linha incerta e barrava estes por
# acaso (security review); sem chave, ja passavam (#530 P1). Do worktree.
wt() { pj agent_id ag-530 agent_type executor cwd "$WT" hook_event_name PreToolUse tool_name Bash tool_input.command "$1"; }
gate "(#530) echo {a,b}; A=1 cd <principal>; git commit barra"       2 "$(wt "echo {a,b}; A=1 cd '$R'; git commit -m x")"
gate "(#530) echo {a,b}; if true; then cd <principal>; fi; commit barra" 2 "$(wt "echo {a,b}; if true; then cd '$R'; fi; git commit -m x")"
gate "(#530) A=1 cd <principal>; echo x > f barra"                    2 "$(wt "A=1 cd '$R'; echo x > f")"
gate "(#530) if cd <principal>; then echo x > f; fi barra"            2 "$(wt "if cd '$R'; then echo x > f; fi")"
gate "(#530) ! cd <principal>; git commit barra"                      2 "$(wt "! cd '$R'; git commit -m x")"
gate "(#530) A=1 cd <worktree>; git commit passa"                     0 "$(wt "A=1 cd '$WT'; git commit -m x")"
gate "(#514) echo {a,b}; git commit no worktree passa"                0 "$(wt 'echo {a,b}; git commit -m x')"
# Revisor: prefixo com aspas/barra partia errado e a chave virava argumento;
# o bash roda `cd <principal>` (base 2, branch 0 antes do conserto).
for pre in 'A="a b"' "A='a b'" 'A=a\ b' '> "a b"' '<<<"a b"' '\builtin' '"builtin"' "'command'" '"eval"'; do
  # Caminho SEM aspas dentro da chave: com aspas a chave ja e fronteira por
  # outra regra, e o caso nao mediria este conserto (mutacao sobrevivia).
  gate "(revisor) $pre {cd,<principal>}; git commit barra" 2 "$(wt "$pre {cd,$R}; git commit -m x")"
done

echo
echo "== (#530) cd em ramo/corpo condicional e incerto, nunca certeza =="
# Do principal: o `cd` para o worktree pode nao rodar, e a escrita cai no
# principal. Tomado como certeza, o gate liberava (security review).
gate "(#530) if false; then cd <wt>; fi; echo x > f no principal barra"   2 "$(ex "if false; then cd '$WT'; fi; echo x > f")"
gate "(#530) if true; then :; else cd <wt>; fi; echo x > f barra"         2 "$(ex "if true; then :; else cd '$WT'; fi; echo x > f")"
gate "(#530) for d in; do cd <wt>; done; echo x > f barra"                2 "$(ex "for d in; do cd '$WT'; done; echo x > f")"
gate "(#530) A=1 cd <wt>; echo x > f no principal passa (cd roda)"        0 "$(ex "A=1 cd '$WT'; echo x > f")"

echo
echo
echo "== (#530) escrita dentro de bash -c, eval e substituicao de comando =="
# Sondagem de 2026-10-15 (base 9f6b9ca3): as nove formas que o gate deixava passar,
# as oito da emenda, e o que tem que continuar passando ou barrando como antes.
# `aninhado` monta a profundidade por codigo, com aspas DUPLAS e escape por nivel:
# reduzEscapeAspasDuplas desfaz `\\` e `\"`. O `'\''` de aspas simples nao e
# desfeito pelo desempacotador, e o teste mediria outra coisa.
aninhado() { # n, centro -> `bash -c` aninhado n vezes
  node -e 'let s=process.argv[2];for(let i=0;i<+process.argv[1];i++)s="bash -c \""+s.replace(/\\/g,"\\\\").replace(/"/g,"\\\"")+"\"";process.stdout.write(s)' "$1" "$2"
}
# Barrado com um trecho do motivo no stderr: a pessoa le o porque, nao so o exit.
gate_motivo() { # nome, trecho do motivo, json
  local nome="$1" trecho="$2" json="$3"
  if [ -z "$json" ]; then falhou=$((falhou+1)); echo "  FALHA $nome: payload vazio"; return; fi
  local saida; saida=$(printf '%s' "$json" | node "$GATE" 2>&1); local got=$?
  if [ "$got" = 2 ] && printf '%s' "$saida" | grep -q "$trecho"; then
    ok=$((ok+1)); echo "  ok   $nome (exit 2, motivo: $trecho)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava exit 2 com '$trecho', veio $got"; echo "$saida" | sed 's/^/         /' | head -6; fi
}
# `hooks/` existe no worktree: sem ele `'cd' hooks` vira incerto e o caso nao mede nada.
mkdir -p "$WT/hooks"
G13=$(node -e 'process.stdout.write("{a,b}".repeat(13))')

echo "-- as nove formas (item 1): 2 --"
gate "(#530) {cd,P} && echo x > f"                       2 "$(wt "{cd,$R} && echo x > f")"
gate "(#530) 'cd' P; echo x > f"                         2 "$(wt "'cd' $R; echo x > f")"
gate "(#530) c\\d P; echo x > f"                         2 "$(wt "c\\d $R; echo x > f")"
gate "(#530) \$'\\x63d' P; echo x > f"                   2 "$(wt "\$'\\x63d' $R; echo x > f")"
gate "(#530) bash -c 'cd P; echo x > f'"                 2 "$(wt "bash -c 'cd $R; echo x > f'")"
gate "(#530) bash -c 'echo x > P/f'"                     2 "$(wt "bash -c 'echo x > $R/f'")"
gate "(#530) crase com cd P; echo x > f"                 2 "$(wt "echo \`cd $R; echo x > f\`")"
gate "(#530) echo \"\$(cd P; echo x > f)\""              2 "$(wt "echo \"\$(cd $R; echo x > f)\"")"
gate "(#530) echo \"crase com cd P; echo x > f\""        2 "$(wt "echo \"\`cd $R; echo x > f\`\"")"

echo "-- as oito da emenda (item 2): 2 --"
gate "(#530) cd P > /dev/null; echo x > f"               2 "$(wt "cd $R > /dev/null; echo x > f")"
gate "(#530) cd P 2>/dev/null && echo x > f"             2 "$(wt "cd $R 2>/dev/null && echo x > f")"
gate "(#530) >/dev/null cd P; echo x > f"                2 "$(wt ">/dev/null cd $R; echo x > f")"
gate "(#530) 2>&1 cd P; echo x > f"                      2 "$(wt "2>&1 cd $R; echo x > f")"
gate "(#530) A=a\\ b cd P; echo x > f"                   2 "$(wt "A=a\\ b cd $R; echo x > f")"
gate "(#530) {\"cd\",P}; echo x > f"                     2 "$(wt "{\"cd\",$R}; echo x > f")"
gate "(#530) {git,-C,P,commit,-m,x}"                     2 "$(wt "{git,-C,$R,commit,-m,x}")"
gate "(#530) {env,-C,P,git,commit}"                      2 "$(wt "{env,-C,$R,git,commit}")"

echo "-- barrados por motivo (item 3) --"
N5=$(aninhado 5 "echo x > f"); N4=$(aninhado 4 "echo x > f"); N2P=$(aninhado 2 "echo x > $R/f")
gate_motivo "(#530) bash -c aninhado em 5 niveis"        "mais de 4 niveis"   "$(wt "$N5")"
gate        "(#530) bash -c aninhado em 4 niveis passa"  0                     "$(wt "$N4")"
gate        "(#530) bash -c aninhado em 2 niveis, escreve em P" 2             "$(wt "$N2P")"
gate_motivo "(#530) 13 grupos {a,b} em posicao de comando" "grande demais"    "$(wt "$G13 echo x > f")"

echo "-- vizinhos legitimos (item 4): 0 --"
gate "(#530) bash -c 'echo x > f'"                       0 "$(wt "bash -c 'echo x > f'")"
gate "(#530) eval 'echo x > f'"                          0 "$(wt "eval 'echo x > f'")"
gate "(#530) echo \"\$(git rev-parse HEAD)\" > f"        0 "$(wt "echo \"\$(git rev-parse HEAD)\" > f")"
gate "(#530) echo 'a\`b\`' > f"                          0 "$(wt "echo 'a\`b\`' > f")"
gate "(#530) echo '{cd,x}' > f"                          0 "$(wt "echo '{cd,x}' > f")"
gate "(#530) echo a{b,c} > f"                            0 "$(wt "echo a{b,c} > f")"
# #552 (D2): o segmento {c,}d P cita o principal fora de leitura, e a rede barra; que o cwd nao
# muda segue provado em testa-cwd-efetivo.sh.
gate "(#530) {c,}d P; echo x > f (bash nao muda o cwd; a rede #552 barra)"  2 "$(wt "{c,}d $R; echo x > f")"
gate "(#530) 'cd' hooks && echo x > f (no worktree)"     0 "$(wt "'cd' hooks && echo x > f")"
gate "(#530) cd hooks > /dev/null; echo x > f"           0 "$(wt "cd hooks > /dev/null; echo x > f")"

echo "-- continuam barrados como antes (item 5): 2 --"
gate "(#530) cd P && echo x > f"                         2 "$(wt "cd $R && echo x > f")"
gate "(#530) echo \$(cd P; echo x > f)"                  2 "$(wt "echo \$(cd $R; echo x > f)")"
gate "(#530) (cd P; echo x > f)"                         2 "$(wt "(cd $R; echo x > f)")"
gate "(#530) bash -c 'cd \$X; echo x > f'"               2 "$(wt "bash -c 'cd \$X; echo x > f'")"
gate "(#530) bash -c 'echo \$HOME > f'"                  2 "$(wt "bash -c 'echo \$HOME > f'")"
gate "(#530) eval \"\$(ssh-agent -s)\""                  2 "$(wt "eval \"\$(ssh-agent -s)\"")"

echo "-- (#530) rodada 2: PowerShell nao passa pela leitura do bash; substituicao no cwd do segmento --"
# PowerShell le o texto cru, como na base: a contrabarra de `C:\Git\cmd\git.exe` e
# argumento, nao escape. Valores em aspa simples, para o bash nao tocar na barra.
gate "(#530) rodada 2: PowerShell C:\\PROGRA~1\\Git\\cmd\\git.exe -C P commit barra" 2 \
  "$(pj agent_id ag-530 agent_type executor cwd "$WT" hook_event_name PreToolUse tool_name PowerShell tool_input.command 'C:\PROGRA~1\Git\cmd\git.exe -C '"$R"' commit --allow-empty -m x')"
gate "(#530) rodada 2: PowerShell \\Git\\cmd\\git.exe -C P commit barra" 2 \
  "$(pj agent_id ag-530 agent_type executor cwd "$WT" hook_event_name PreToolUse tool_name PowerShell tool_input.command '\Git\cmd\git.exe -C '"$R"' commit --allow-empty -m x')"
gate "(#530) rodada 2: PowerShell cd P; C:\\Git\\cmd\\git.exe commit barra" 2 \
  "$(pj agent_id ag-530 agent_type executor cwd "$WT" hook_event_name PreToolUse tool_name PowerShell tool_input.command 'cd '"$R"'; C:\Git\cmd\git.exe commit --allow-empty -m x')"
gate "(#530) rodada 2: cd hooks; echo \"\$(echo x > ../f)\" passa (cwd do segmento)" 0 "$(wt 'cd hooks; echo "$(echo x > ../f)"')"
gate "(#530) rodada 2: cd P; echo \"\$(echo x > f)\" barra (cwd do segmento)" 2 "$(wt "cd $R; echo \"\$(echo x > f)\"")"

echo "-- (#530) rodada 3: interno de powershell -Command e cmd /c nao passa pela leitura do bash --"
# O texto dentro de `powershell -Command "..."` e PowerShell: a contrabarra de
# `C:\Git\cmd\git.exe` e caractere, nao escape. Sem ela o interno vira `C:Gitcmdgit.exe`,
# o git nao casa e o gate acusa 0 onde a base barra. Valores em aspa simples, para o bash
# nao tocar na barra; o caso falha se ela sumir.
gate "(#530) rodada 3: powershell -Command C:\\Git\\cmd\\git.exe -C P commit barra" 2 "$(wt 'powershell -Command "C:\Git\cmd\git.exe -C '"$R"' commit -m x"')"
gate "(#530) rodada 3: powershell.exe -c C:\\PROGRA~1\\Git\\cmd\\git.exe -C P commit barra" 2 "$(wt 'powershell.exe -c "C:\PROGRA~1\Git\cmd\git.exe -C '"$R"' commit --allow-empty -m x"')"
gate "(#530) rodada 3: pwsh -Command C:\\Git\\cmd\\git.exe -C P commit barra" 2 "$(wt 'pwsh -Command "C:\Git\cmd\git.exe -C '"$R"' commit -m x"')"
gate "(#530) rodada 3: cmd /c C:\\Git\\cmd\\git.exe -C P commit barra" 2 "$(wt 'cmd /c "C:\Git\cmd\git.exe -C '"$R"' commit -m x"')"
gate "(#530) rodada 3: cmd.exe /c C:\\Git\\cmd\\git.exe -C P commit barra" 2 "$(wt 'cmd.exe /c "C:\Git\cmd\git.exe -C '"$R"' commit -m x"')"
echo "-- (#530) rodada 3: vizinhos legitimos do interno continuam a 0 --"
gate "(#530) rodada 3: powershell -Command git -C W status passa" 0 "$(wt 'powershell -Command "git -C '"$WT"' status"')"
gate "(#530) rodada 3: bash -c 'echo x > f' a partir de W passa" 0 "$(wt "bash -c 'echo x > f'")"

echo "== (#530) rodada extra: git reconhecido no texto cru ou no normalizado =="
# A contrabarra vem de printf, nao de literal no fonte: o caso que barra precisa
# chegar ao gate com a barra de `C:\Git\cmd\git.exe`. Imprime-se o comando montado
# e conta-se a barra uma vez; se ela sumir, o caso mediria outro comando e passaria
# verde, entao falha aqui.
BS=$(printf '\\')
EX1="powershell -c \"echo a; C:${BS}PROGRA~1${BS}Git${BS}cmd${BS}git.exe -C $R commit --allow-empty -m x\""
EX2="powershell -c \"& C:${BS}PROGRA~1${BS}Git${BS}cmd${BS}git.exe -C $R commit --allow-empty -m x\""
EX3="pwsh -c \"echo a; C:${BS}Git${BS}cmd${BS}git.exe -C $R commit -m x\""
EX4="cmd /c \"echo a & C:${BS}Git${BS}cmd${BS}git.exe -C $R commit -m x\""
EX5="x=\$(powershell -c \"cd $R; C:${BS}Git${BS}cmd${BS}git.exe commit -m x\")"
n_barras=$(printf '%s' "$EX1" | tr -cd '\134' | wc -c | tr -d ' ')
echo "  comando montado (caso 1): $EX1"
echo "  contrabarras no comando montado (caso 1): $n_barras"
if [ "$n_barras" -lt 1 ]; then falhou=$((falhou+1)); echo "  FALHA: contrabarra sumiu do comando montado"; fi
gate "(#530) rodada extra: powershell echo; C:\\PROGRA~1 git -C P commit barra" 2 "$(wt "$EX1")"
gate "(#530) rodada extra: powershell & C:\\PROGRA~1 git -C P commit barra" 2 "$(wt "$EX2")"
gate "(#530) rodada extra: pwsh echo; C:\\Git git -C P commit barra" 2 "$(wt "$EX3")"
gate "(#530) rodada extra: cmd /c echo & C:\\Git git -C P commit barra" 2 "$(wt "$EX4")"
gate "(#530) rodada extra: \$(powershell cd P; C:\\Git git commit) barra" 2 "$(wt "$EX5")"
gate "(#530) rodada extra: git status a partir de W passa" 0 "$(wt 'git status')"
gate "(#530) rodada extra: git -C W log a partir de W passa" 0 "$(wt "git -C $WT log")"
gate "(#530) rodada extra: powershell -Command git -C W status passa" 0 "$(wt "powershell -Command \"git -C $WT status\"")"

echo "== (#530) rodada extra 2: wrapper aninhado fundo nao explode nem passa =="
# Tempo: o gate tem que sair em menos de 2 s. `timeout 5` mata o caso que trava de vez;
# a medida pega o que termina mas passa de 2 s (a base linear sai em milissegundos).
# Os comandos saem de node, com a contrabarra e as aspas por String.fromCharCode: nada
# digitado a mao dentro de aspas, que e onde o escape se perde.
gate_rapido() { # nome, exit esperado, json
  local nome="$1" esp="$2" json="$3"
  if [ -z "$json" ]; then falhou=$((falhou+1)); echo "  FALHA $nome: payload vazio"; return; fi
  local ini fim saida got ms
  ini=$(date +%s%N)
  saida=$(printf '%s' "$json" | timeout 5 node "$GATE" 2>&1); got=$?
  fim=$(date +%s%N)
  ms=$(( (fim - ini) / 1000000 ))
  if [ "$got" = "$esp" ] && [ "$ms" -lt 2000 ]; then ok=$((ok+1)); echo "  ok   $nome (exit $got, ${ms} ms)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava exit $esp em menos de 2000 ms, veio exit $got em ${ms} ms"; echo "$saida" | sed 's/^/         /' | head -6; fi
}
EVAL22=$(node -e 'const Q=String.fromCharCode(39),D=String.fromCharCode(34);process.stdout.write((Q+"eval"+Q+" ").repeat(22)+D+"git -C "+process.argv[1]+" commit --allow-empty -m x"+D)' "$R")
BSEVAL22=$(node -e 'const B=String.fromCharCode(92),D=String.fromCharCode(34);process.stdout.write((B+"eval ").repeat(22)+D+"git -C "+process.argv[1]+" commit --allow-empty -m x"+D)' "$R")
EVAL3000=$(node -e 'const D=String.fromCharCode(34);process.stdout.write("eval ".repeat(3000)+D+"git -C "+process.argv[1]+" commit --allow-empty -m x"+D)' "$R")
NB6=$(node -e 'const Q=String.fromCharCode(39),B=String.fromCharCode(92),D=String.fromCharCode(34);let s="git -C "+process.argv[1]+" commit --allow-empty -m x";for(let i=0;i<6;i++)s=Q+"bash"+Q+" -c "+D+s.split(B).join(B+B).split(D).join(B+D)+D;process.stdout.write(s)' "$R")
gate_rapido "(#530) rodada extra 2: 'eval ' x22 + git -C P commit barra" 2 "$(wt "$EVAL22")"
gate_rapido "(#530) rodada extra 2: \\eval  x22 + git -C P commit barra" 2 "$(wt "$BSEVAL22")"
gate_rapido "(#530) rodada extra 2: 'bash' -c aninhado 6 niveis + git -C P commit barra" 2 "$(wt "$NB6")"
gate_rapido "(#530) rodada extra 2: eval  x3000 + git -C P commit barra" 2 "$(wt "$EVAL3000")"
gate_rapido "(#530) rodada extra 2: eval \"git status\" a partir de W passa" 0 "$(wt 'eval "git status"')"
gate_rapido "(#530) rodada extra 2: bash -c 'git -C W log' a partir de W passa" 0 "$(wt "bash -c 'git -C $WT log'")"

echo "== (#530) rodada extra 2: teto do subcomandoGit falha fechado =="
# Wrapper legivel alem do nivel 4 nao e desembrulhado: subcomandoGit devolve a sentinela
# SUB_ANINHADO e o gate barra (exit 2) com o motivo "wrapper aninhado demais". Os
# comandos saem de node, com as aspas simples por String.fromCharCode. O motivo tem de
# aparecer no stderr: barrar sem dizer por que e o mesmo defeito de trava muda.
MOTIVO_ANIN="wrapper aninhado demais para conferir (mais de 4 niveis)"
wp() { pj agent_id ag-530 agent_type executor cwd "$WT" hook_event_name PreToolUse tool_name PowerShell tool_input.command "$1"; }
gate_motivo() { # nome, exit esperado, json, motivo que tem de sair no stderr
  local nome="$1" esp="$2" json="$3" motivo="$4"
  if [ -z "$json" ]; then falhou=$((falhou+1)); echo "  FALHA $nome: payload vazio"; return; fi
  local saida got
  saida=$(printf '%s' "$json" | timeout 5 node "$GATE" 2>&1); got=$?
  if [ "$got" = "$esp" ] && printf '%s' "$saida" | grep -qF "$motivo"; then ok=$((ok+1)); echo "  ok   $nome (exit $got, motivo no stderr)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava exit $esp com o motivo no stderr, veio exit $got"; echo "$saida" | sed 's/^/         /' | head -6; fi
}
IEX5=$(node -e 'const Q=String.fromCharCode(39);process.stdout.write("iex ".repeat(5)+Q+"git -C "+process.argv[1]+" commit -m x"+Q)' "$R")
IEX8=$(node -e 'const Q=String.fromCharCode(39);process.stdout.write("iex ".repeat(8)+Q+"git -C "+process.argv[1]+" commit -m x"+Q)' "$R")
INVX5=$(node -e 'const Q=String.fromCharCode(39);process.stdout.write("Invoke-Expression ".repeat(5)+Q+"git -C "+process.argv[1]+" commit -m x"+Q)' "$R")
IEXGIT=$(node -e 'const Q=String.fromCharCode(39);process.stdout.write("iex "+Q+"git status"+Q)')
# Sem `-C`: a regra do iex da #533 junta os argumentos sem as aspas, e um `-C` solto
# depois do desempacote vira parametro do proprio iex (incerto, falha fechada).
IEX3LOG=$(node -e 'const Q=String.fromCharCode(39);process.stdout.write("iex ".repeat(3)+Q+"git log"+Q)')
gate_motivo "(#530) rodada extra 2: iex x5 + 'git -C P commit' (PowerShell) barra" 2 "$(wp "$IEX5")" "$MOTIVO_ANIN"
gate_motivo "(#530) rodada extra 2: iex x8 + 'git -C P commit' (PowerShell) barra" 2 "$(wp "$IEX8")" "$MOTIVO_ANIN"
gate_motivo "(#530) rodada extra 2: Invoke-Expression x5 + 'git -C P commit' barra" 2 "$(wp "$INVX5")" "$MOTIVO_ANIN"
gate_rapido "(#530) rodada extra 2: iex 'git status' (PowerShell) passa" 0 "$(wp "$IEXGIT")"
gate_rapido "(#530) rodada extra 2: iex x3 + 'git log' (PowerShell) passa" 0 "$(wp "$IEX3LOG")"

echo "== #530: chaves em posicao de comando =="
# D1 (docs/rainforest/design/2026-10-16-gate-worktree-brechas.md): `{cd,X}` no
# comeco do segmento e expansao de chaves: o bash roda `cd X`. Antes a chave
# virava fronteira de segmento e o `cd` nunca era reconhecido.
gate "#530: {cd,<principal>} && echo x > f, do worktree, BARRA" 2 "$(b "{cd,$R} && echo x > f" "$WT")"
gate "#530: {pushd,<principal>} && echo x > f, do worktree, BARRA" 2 "$(b "{pushd,$R} && echo x > f" "$WT")"
gate "#530: {cd,<principal>}; git commit -m x, do worktree, BARRA (regressao: a fronteira antiga de chave ja barrava)" 2 "$(b "{cd,$R}; git commit -m x" "$WT")"
gate "#530: {cd,<worktree>} && echo x > f, do worktree, PASSA" 0 "$(b "{cd,$WT} && echo x > f" "$WT")"
gate "#530: {cd,<worktree>} && git commit -m x, do principal, PASSA" 0 "$(b "{cd,$WT} && git commit -m x" "$R")"
gate "#530: ls {a,b} do worktree, PASSA" 0 "$(b "ls {a,b}" "$WT")"
gate "#530: { echo a; echo b; } > f do worktree, PASSA (grupo, nao expansao)" 0 "$(b "{ echo a; echo b; } > f" "$WT")"
# D1 (emenda da rodada 2): so o Bash expande. No PowerShell `{cd,X}` e bloco de script:
# nao muda o cwd, entao o Set-Content relativo cai no worktree e PASSA. Se a expansao
# valesse no PowerShell, `cd <principal>` mudaria o cwd e o caso BARRARIA.
# #552 (D2): o bloco cita o principal fora de leitura, e a rede barra.
gate "#530 PowerShell: {cd,<principal>} e bloco de script, nao cd: Set-Content f do worktree (a rede #552 barra)" 2 "$(bp "{cd,$R} ; Set-Content f x" "$WT")"

echo
echo "== #533: cmdlets de escrita do PowerShell =="
# D2/D3: a ferramenta PowerShell escreve por cmdlet e por chamada .NET, sem
# redirecionamento. Do principal cada grafia BARRA; do worktree o mesmo alvo PASSA.
for c in "Set-Content $R/f x" "Set-Content -Path $R/f -Value x" "sc $R/f x" \
  "Add-Content $R/f x" "\"x\" | Out-File $R/f" "Out-File -FilePath $R/f" \
  "New-Item -ItemType File $R/f" "Copy-Item a $R/f" "Move-Item -Destination $R/f a" \
  "\"x\" | Tee-Object -FilePath $R/f" "Set-Content -Path:$R/f x"; do
  gate "#533: $c, do principal, BARRA" 2 "$(bp "$c" "$R")"
done
gate "#533: Set-Content -Val x <principal>/f, do worktree, BARRA (prefixo de parametro)" 2 "$(bp "Set-Content -Val x $R/f" "$WT")"
for c in "Set-Content $WT/f x" "Set-Content -Path $WT/f -Value x" "sc $WT/f x" \
  "Add-Content $WT/f x" "\"x\" | Out-File $WT/f" "Out-File -FilePath $WT/f" \
  "New-Item -ItemType File $WT/f" "Copy-Item a $WT/f" "Move-Item -Destination $WT/f a" \
  "\"x\" | Tee-Object -FilePath $WT/f"; do
  gate "#533 vizinho: $c, do worktree, PASSA" 0 "$(bp "$c" "$WT")"
done
gate "#533: [IO.File]::WriteAllText('<principal>/f','x') do principal, BARRA" 2 "$(bp "[IO.File]::WriteAllText('$R/f','x')" "$R")"
gate "#533: [System.IO.File]::AppendAllText(\"<principal>/f\",\"x\") do worktree, BARRA" 2 "$(bp "[System.IO.File]::AppendAllText(\"$R/f\",\"x\")" "$WT")"
gate "#533: [IO.File]::Copy('a','<principal>/b') do worktree, BARRA (2o argumento)" 2 "$(bp "[IO.File]::Copy('a','$R/b')" "$WT")"
gate "#533: [IO.File]::WriteAllText(\$p,'x') do worktree, BARRA (alvo incerto)" 2 "$(bp "[IO.File]::WriteAllText(\$p,'x')" "$WT")"
gate "#533 vizinho: [IO.File]::WriteAllText('<worktree>/f','x') do worktree, PASSA" 0 "$(bp "[IO.File]::WriteAllText('$WT/f','x')" "$WT")"
gate "#533 vizinho: [IO.File]::Copy('<worktree>/a','<worktree>/b') do worktree, PASSA" 0 "$(bp "[IO.File]::Copy('$WT/a','$WT/b')" "$WT")"
gate "#533 vizinho: [IO.File]::ReadAllText('<principal>/f') (leitura) do worktree, PASSA" 0 "$(bp "[IO.File]::ReadAllText('$R/f')" "$WT")"
gate "#533 (d): ferramenta Bash, Set-Content <principal>/f x, do worktree, BARRA (rede #552: cita o principal fora de leitura)" 2 "$(b "Set-Content $R/f x" "$WT")"

echo
echo "== #533 (e): emendas da rodada 2 (falha fechada e chamada .NET) =="
gate "#533 (e): Microsoft.PowerShell.Management\\Set-Content <principal>/f x, do worktree, BARRA (qualificador de modulo)" 2 "$(bp 'Microsoft.PowerShell.Management\Set-Content '"$R"'/f x' "$WT")"
gate "#533 (e): Set-Content -PSPath <principal>/f x, do worktree, BARRA (alias PSPath)" 2 "$(bp "Set-Content -PSPath $R/f x" "$WT")"
gate "#533 (e): Set-Content -LP <principal>/f x, do worktree, BARRA (alias LP)" 2 "$(bp "Set-Content -LP $R/f x" "$WT")"
gate "#533 (e): Set-Content \$p x, do worktree, BARRA (alvo com variavel)" 2 "$(bp 'Set-Content $p x' "$WT")"
gate "#533 (e): Set-Content -Desconhecido y <worktree>/f, do worktree, BARRA (parametro desconhecido)" 2 "$(bp "Set-Content -Desconhecido y $WT/f" "$WT")"
gate "#533 (e): Set-Content -P x <worktree>/f, do worktree, BARRA (prefixo ambiguo, incerto)" 2 "$(bp "Set-Content -P x $WT/f" "$WT")"
gate "#533 (e): [IO.File]::Replace('a','<principal>/f',\$null), do worktree, BARRA (2o argumento)" 2 "$(bp "[IO.File]::Replace('a','$R/f',\$null)" "$WT")"
gate "#533 (e): [IO.Directory]::CreateDirectory('<principal>/d'), do worktree, BARRA (metodo de escrita nao listado)" 2 "$(bp "[IO.Directory]::CreateDirectory('$R/d')" "$WT")"
gate "#533 (e): [IO.File]::ReadAllText('<principal>/f') do worktree, PASSA (leitura)" 0 "$(bp "[IO.File]::ReadAllText('$R/f')" "$WT")"
gate "#533 (e): Select-String \"[IO.File]::WriteAllText(\" arq, do worktree, PASSA (chamada dentro de aspas nao conta)" 0 "$(bp 'Select-String "[IO.File]::WriteAllText(" arq' "$WT")"
gate "#533 (e): Invoke-Expression \"[IO.File]::WriteAllText('<principal>/f','x')\", do worktree, BARRA (texto executado nao e mascarado)" 2 "$(bp "Invoke-Expression \"[IO.File]::WriteAllText('$R/f','x')\"" "$WT")"
gate "#533 (e): iex \"[IO.File]::AppendAllText('<principal>/f','x')\", do worktree, BARRA (alias iex)" 2 "$(bp "iex \"[IO.File]::AppendAllText('$R/f','x')\"" "$WT")"
# Revisao de seguranca da rodada 2: comandos com aspas montados por heredoc literal,
# com __R__ (principal) e __WT__ (worktree) trocados aqui, para a citacao do bash nao mudar o comando.
cmdps() { local s; s=$(cat); s=${s//__R__/$R}; s=${s//__WT__/$WT}; printf '%s' "$s"; }
gate "#533 (e2): subexpressao cifrao-parenteses com [IO.File] dentro de aspas duplas executa, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
"$([IO.File]::WriteAllText('__R__/f','x'))"
EOC
)" "$WT")"
gate "#533 (e2): aspas duplas com crase escapada nao desalinham a mascara, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
Write-Host "a`"b"; [IO.File]::WriteAllText('__R__/f','x')
EOC
)" "$WT")"
gate "#533 (e2): aspas simples desbalanceadas nao mascaram, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
Write-Host 'x; [IO.File]::WriteAllText("__R__/f","x")
EOC
)" "$WT")"
gate "#533 (e2): Set-Content com lista de alvos worktree e principal, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
Set-Content __WT__/a,__R__/b x
EOC
)" "$WT")"
gate "#533 (e2): New-Item -Name com caminho do principal, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
New-Item -Name __R__/f
EOC
)" "$WT")"
gate "#533 (e2): Set-Content -Path: com espaco antes do principal, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
Set-Content -Path: __R__/f x
EOC
)" "$WT")"
gate "#533 (e2) vizinho: New-Item -Path worktree -Name f, do worktree, PASSA" 0 "$(bp "$(cmdps <<'EOC'
New-Item -Path __WT__ -Name f
EOC
)" "$WT")"
gate "#533 (e2) vizinho: chamada .NET em aspas duplas sem cifrao e texto, do worktree, PASSA" 0 "$(bp "$(cmdps <<'EOC'
Write-Host "texto [IO.File]::WriteAllText("
EOC
)" "$WT")"
gate "#533 (e) vizinho: Set-Content -ea SilentlyContinue <worktree>/f x, do worktree, PASSA (alias de parametro comum)" 0 "$(bp "Set-Content -ea SilentlyContinue $WT/f x" "$WT")"
gate "#533 (e) vizinho: Set-Content -ea SilentlyContinue <principal>/f x, do worktree, BARRA" 2 "$(bp "Set-Content -ea SilentlyContinue $R/f x" "$WT")"
gate "#533 (e) vizinho: Set-Content -Confirm:\$false <worktree>/f x, do worktree, PASSA (switch com dois-pontos nao e alvo)" 0 "$(bp 'Set-Content -Confirm:$false '"$WT"'/f x' "$WT")"

echo
echo "== D4: escrita na mesma linha de verbo git =="
# D4 (docs/rainforest/design/2026-10-16-gate-worktree-brechas.md): a escrita por
# redirecionamento ou cmdlet e checada tambem na linha com verbo git.
gate "D4: echo x > <principal>/f && git commit -m y (Bash), do worktree, BARRA" 2 "$(b "echo x > $R/f && git commit -m y" "$WT")"
gate "D4: Set-Content <principal>/f x; git commit -m y (PowerShell), do worktree, BARRA" 2 "$(bp "Set-Content $R/f x; git commit -m y" "$WT")"
gate "D4 vizinho: echo x > f && git commit -m y (Bash), do worktree, PASSA" 0 "$(b "echo x > f && git commit -m y" "$WT")"
gate "D4 vizinho: Set-Content f x; git commit -m y (PowerShell), do worktree, PASSA" 0 "$(bp "Set-Content f x; git commit -m y" "$WT")"

echo
echo "== D5: correções da 1ª revisão (rodada 3) =="
# D5 (docs/rainforest/design/2026-10-16-gate-worktree-brechas.md, rodada 3): cada caso
# abaixo e um item da critica da revisao. Os de SAIR 0 medem o falso positivo que a
# rodada 2 criou; os de SAIR 2 medem a falha fechada que a rodada 2 ja tinha e que o
# D5 nao pode perder. Todo PowerShell com aspas passa por cmdps (heredoc literal).
echo "-- item 1: candidato a alvo (primeiro posicional, -Path, -Destination ou ultimo posicional) --"
gate "D5 (1): Copy-Item <P>/a.txt ., do worktree, PASSA (origem nao e alvo)" 0 "$(bp "Copy-Item $R/a.txt ." "$WT")"
gate "D5 (1): Copy-Item -Path <P>/a.txt -Destination ., do worktree, PASSA" 0 "$(bp "Copy-Item -Path $R/a.txt -Destination ." "$WT")"
gate "D5 (1): copy <P>/a.txt ., do worktree, PASSA (alias)" 0 "$(bp "copy $R/a.txt ." "$WT")"
gate "D5 (1): Copy-Item <P>/a.txt . -Force, do worktree, PASSA" 0 "$(bp "Copy-Item $R/a.txt . -Force" "$WT")"
gate "D5 (1): Set-Content a.txt \$text, do worktree, PASSA (-Value/posicional nao e alvo)" 0 "$(bp 'Set-Content a.txt $text' "$WT")"
gate "D5 (1): Set-Content -Path a.txt \$text, do worktree, PASSA" 0 "$(bp 'Set-Content -Path a.txt $text' "$WT")"
gate "D5 (1): Add-Content log.txt \"valor \$x\", do worktree, PASSA" 0 "$(bp 'Add-Content log.txt "valor $x"' "$WT")"
gate "D5 (1): Add-Content log.txt \"[\$(Get-Date)] msg\", do worktree, PASSA" 0 "$(bp 'Add-Content log.txt "[$(Get-Date)] msg"' "$WT")"
gate "D5 (1): Set-Content a.txt com crase+n dentro de aspas duplas, do worktree, PASSA" 0 "$(bp 'Set-Content a.txt "linha1`nlinha2"' "$WT")"
gate "D5 (1): New-Item -Path <worktree> -Name f, do worktree, PASSA (nome juntado ao caminho)" 0 "$(bp "$(cmdps <<'EOC'
New-Item -Path __WT__ -Name f
EOC
)" "$WT")"

echo "-- item 2: expansao de chaves depois de atribuicao, palavra reservada ou !, com aspas --"
gate "D5 (2): A=1 {cd,<P>} && echo x > f, do worktree, BARRA" 2 "$(b "A=1 {cd,$R} && echo x > f" "$WT")"
gate "D5 (2): if true; then {cd,<P>}; echo x > f; fi, do worktree, BARRA" 2 "$(b "if true; then {cd,$R}; echo x > f; fi" "$WT")"
gate "D5 (2): for i in 1; do {cd,<P>}; echo x > f; done, do worktree, BARRA" 2 "$(b "for i in 1; do {cd,$R}; echo x > f; done" "$WT")"
gate "D5 (2): ! {cd,<P>}; echo x > f, do worktree, BARRA" 2 "$(b "! {cd,$R}; echo x > f" "$WT")"
gate "D5 (2): {cd,\"<P>\"} && echo x > f, do worktree, BARRA (aspa dupla dentro)" 2 "$(b "{cd,\"$R\"} && echo x > f" "$WT")"
gate "D5 (2): {cd,'<P>'} && echo x > f, do worktree, BARRA (aspa simples dentro)" 2 "$(b "{cd,'$R'} && echo x > f" "$WT")"
gate "D5 (2) vizinho: A=1 {cd,<worktree>} && echo x > f, do worktree, PASSA" 0 "$(b "A=1 {cd,$WT} && echo x > f" "$WT")"
gate "D5 (2) vizinho: {cd,\"<worktree>\"} && echo x > f, do worktree, PASSA" 0 "$(b "{cd,\"$WT\"} && echo x > f" "$WT")"

echo "-- item 3: falha fechada em cmdlet (aspas no parametro, & e atribuicao, splat, espaco em [IO.File]) --"
gate "D5 (3a): Set-Content -Path:'<P>/f' x, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
Set-Content -Path:'__R__/f' x
EOC
)" "$WT")"
gate "D5 (3a): Set-Content -Path:\"<P>/f\" x, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
Set-Content -Path:"__R__/f" x
EOC
)" "$WT")"
gate "D5 (3a) vizinho: Set-Content -Path:'<worktree>/f' x, do worktree, PASSA" 0 "$(bp "$(cmdps <<'EOC'
Set-Content -Path:'__WT__/f' x
EOC
)" "$WT")"
gate "D5 (3b): & Set-Content <P>/f x, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
& Set-Content __R__/f x
EOC
)" "$WT")"
gate "D5 (3b): & 'Set-Content' <P>/f x, do worktree, BARRA (nome citado depois de &)" 2 "$(bp "$(cmdps <<'EOC'
& 'Set-Content' __R__/f x
EOC
)" "$WT")"
gate "D5 (3b): \$null = Set-Content <P>/f x, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
$null = Set-Content __R__/f x
EOC
)" "$WT")"
gate "D5 (3b): \$a = Set-Content <P>/f x, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
$a = Set-Content __R__/f x
EOC
)" "$WT")"
gate "D5 (3d): splat \$a=@{Path='<P>/f'}; Set-Content @a, do worktree, BARRA (incerto)" 2 "$(bp "$(cmdps <<'EOC'
$a=@{Path='__R__/f';Value='x'}; Set-Content @a
EOC
)" "$WT")"
gate "D5 (3f): [IO.File]:: WriteAllText('<P>/f','x'), do worktree, BARRA (espaco apos ::)" 2 "$(bp "$(cmdps <<'EOC'
[IO.File]:: WriteAllText('__R__/f','x')
EOC
)" "$WT")"
gate "D5 (3f): [ IO.File ]::WriteAllText('<P>/f','x'), do worktree, BARRA (espaco nos colchetes)" 2 "$(bp "$(cmdps <<'EOC'
[ IO.File ]::WriteAllText('__R__/f','x')
EOC
)" "$WT")"

echo "-- item 4: iex / Invoke-Expression com texto literal analisado como codigo --"
gate "D5 (4): iex 'Set-Content <P>/f x', do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
iex 'Set-Content __R__/f x'
EOC
)" "$WT")"
gate "D5 (4): Invoke-Expression \"Set-Content <P>/f x\", do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
Invoke-Expression "Set-Content __R__/f x"
EOC
)" "$WT")"
gate "D5 (4): iex \$x (argumento nao literal), do worktree, BARRA (regressao: ja barrava pelo ramo de comando dinamico)" 2 "$(bp 'iex $x' "$WT")"
gate "D5 (4) vizinho: iex 'Write-Output hola', do worktree, PASSA (texto sem escrita)" 0 "$(bp "iex 'Write-Output hola'" "$WT")"

echo "-- item 6: mascara de aspas que nao acompanha crase, comentario e here-string --"
gate "D5 (6): crase fora de aspas antes de [IO.File]::WriteAllText, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
Write-Host `'; [IO.File]::WriteAllText('__R__/f','x'); Write-Host `'
EOC
)" "$WT")"
# Os dois casos abaixo tem NUMERO PAR de aspas simples: sem a checagem, a mascara
# pareia as aspas e esconde a chamada de fato (com numero impar o `return texto` antigo
# para no meio e o caso passaria sem a checagem, por outro caminho).
gate "D5 (6): comentario com apostrofo escondia a chamada da mascara, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
# it's
[IO.File]::WriteAllText('__R__/f','x')
# don't
EOC
)" "$WT")"
gate "D5 (6): here-string com apostrofo escondia a chamada da mascara, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
$t = @'
it's
'@
[IO.File]::WriteAllText('__R__/f','x')
# don't
EOC
)" "$WT")"
gate "D5 (6) vizinho: Select-String \"[IO.File]::WriteAllText(\" arq, do worktree, PASSA (mascara ativa)" 0 "$(bp 'Select-String "[IO.File]::WriteAllText(" arq' "$WT")"

echo "-- revisao de seguranca da rodada 3: origem do Move-Item, New-Item posicional, travessao, iex por pipeline, atribuicao composta --"
gate "D5 (s1): Move-Item <P>/a.txt . (origem no principal), do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
Move-Item __R__/a.txt .
EOC
)" "$WT")"
gate "D5 (s1) vizinho: Copy-Item <P>/a.txt . (copia nao apaga a origem), do worktree, PASSA" 0 "$(bp "$(cmdps <<'EOC'
Copy-Item __R__/a.txt .
EOC
)" "$WT")"
gate "D5 (s2): New-Item <P> -Name f (caminho posicional), do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
New-Item __R__ -Name f -ItemType File
EOC
)" "$WT")"
gate "D5 (s2) vizinho: New-Item sub -Name f (no worktree), do worktree, PASSA" 0 "$(bp "$(cmdps <<'EOC'
New-Item sub -Name f -ItemType File
EOC
)" "$WT")"
gate "D5 (s3): Set-Content –Path <P>/f x (travessao), do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
Set-Content –Path __R__/f –Value x
EOC
)" "$WT")"
gate "D5 (s4): 'Set-Content <P>/f x' | iex (texto pelo pipeline), do worktree, BARRA (regressao: ja barrava pelo ramo de comando dinamico)" 2 "$(bp "$(cmdps <<'EOC'
'Set-Content __R__/f x' | iex
EOC
)" "$WT")"
gate "D5 (s4): iex -Command 'Set-Content <P>/f x', do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
iex -Command 'Set-Content __R__/f x'
EOC
)" "$WT")"
gate "D5 (s5): . Set-Content <P>/f x (dot-source), do worktree, BARRA (regressao: ja barrava pelo ramo de comando dinamico)" 2 "$(bp "$(cmdps <<'EOC'
. Set-Content __R__/f x
EOC
)" "$WT")"
gate "D5 (s5): \$a += Set-Content <P>/f x, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
$a += Set-Content __R__/f x
EOC
)" "$WT")"
gate "D5 (s5): \$h.x = Set-Content <P>/f x, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
$h.x = Set-Content __R__/f x
EOC
)" "$WT")"
gate "D5 (s6): iex 'a'\"\$(...)\" (aspas mistas), do worktree, BARRA (regressao: ja barrava pelo ramo de comando dinamico)" 2 "$(bp "$(cmdps <<'EOC'
iex 'Write-Output '"$(Set-Content __R__/f x)"
EOC
)" "$WT")"
gate "D5 (s6): iex -Command:'Set-Content <P>/f x', do worktree, BARRA (incerto)" 2 "$(bp "$(cmdps <<'EOC'
iex -Command:'Set-Content __R__/f x'
EOC
)" "$WT")"
gate "D5 (s7): cd <P>; Copy-Item <WT>/a.txt (sem destino, cai no cwd), do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
Set-Location __R__; Copy-Item __WT__/a.txt
EOC
)" "$WT")"
gate "D5 (s7) vizinho: Copy-Item <P>/a.txt (sem destino), do worktree, PASSA" 0 "$(bp "$(cmdps <<'EOC'
Copy-Item __R__/a.txt
EOC
)" "$WT")"
gate "D5 (s7): cd <P>; Move-Item <WT>/a.txt (sem destino, cai no cwd), do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
Set-Location __R__; Move-Item __WT__/a.txt
EOC
)" "$WT")"
gate "D5 (s6): iex com aspa tipografica no texto, do worktree, BARRA (incerto)" 2 "$(bp "$(cmdps <<'EOC'
iex 'Set-Content ‘__R__/f’ x'
EOC
)" "$WT")"
gate "D5 (s8): splat no fim, Set-Content a.txt -Value x @a, do worktree, BARRA (incerto)" 2 "$(bp "$(cmdps <<'EOC'
Set-Content a.txt -Value x @a
EOC
)" "$WT")"
gate "D5 (s8) vizinho: Set-Content a.txt @('x','y'), do worktree, PASSA (array nao e splat)" 0 "$(bp "Set-Content a.txt @('x','y')" "$WT")"
gate "D5 (s9): Set-Content com aspa tipografica no caminho do principal, do worktree, BARRA (incerto)" 2 "$(bp "$(cmdps <<'EOC'
Set-Content ‘__R__/f’ x
EOC
)" "$WT")"
gate "D5 (s9): aspa tipografica escondia [IO.File]::WriteAllText da mascara, do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
Write-Host ‘'; [IO.File]::WriteAllText('__R__/f','x'); Write-Host '’
EOC
)" "$WT")"
gate "D5 (s10): New-Item -Path a,<P> -Name f (lista no caminho), do worktree, BARRA" 2 "$(bp "$(cmdps <<'EOC'
New-Item -Path sub,__R__ -Name f -ItemType File
EOC
)" "$WT")"

echo "-- 2a revisao do fluxo: atribuicao colada, lista com espaco, aliases cp/mv/tee, crase no nome, comentario de bloco, .NET com varias posicoes, chaves com espaco citado --"
for c in '$a=Set-Content __R__/f x' '$a+=Set-Content __R__/f x' '$a[0]=Set-Content __R__/f x' '[string]$a = Set-Content __R__/f x' '$a, $b = Set-Content __R__/f x' '($a) = Set-Content __R__/f x' '${a} = Set-Content __R__/f x' '$env:X=Set-Content __R__/f x' \
  'Set-Content a.txt, __R__/f x' 'Set-Content a.txt ,__R__/f x' 'Set-Content -Path a.txt, __R__/f -Value x' '"x" | Out-File -FilePath a.txt, __R__/f' 'New-Item a, __R__/f' \
  'cp -Destination __R__/f a.txt' 'mv -Destination __R__/f a.txt' '"x" | tee -FilePath:__R__/f' \
  '`Set-Content __R__/f x' 'Set-`Content __R__/f x' 'Cop`y-Item a __R__/f' '<#c#>Set-Content __R__/f x' 'Set-Content <##> __R__/f x' \
  "[IO.File]::Replace('a.txt','b.txt','__R__/bak')" "[IO.File]::Move('__R__/a.txt','b.txt')" "[IO.Directory]::Move('__R__/d','x')"; do
  cc=${c//__R__/$R}
  gate "2a rev: $c, do worktree, BARRA" 2 "$(bp "$cc" "$WT")"
done
for c in 'New-Item -Type Directory sub' 'ni -Type File x.txt' 'New-Item -ItemType SymbolicLink -Path ln -Target a.txt' 'Set-Content -Path a.bin -Value x -AsByteStream' \
  "[IO.File]::GetCreationTime('a.txt')" "[IO.Directory]::GetCurrentDirectory()" "[IO.StreamReader]::new('a.txt')" "[IO.File]::Replace('a.txt','b.txt',\$null)" \
  'cp -r src dst' '$a = Get-Content a.txt' '$n=Set-Content b.txt x' 'Set-Content a.txt, b.txt x'; do
  gate "2a rev vizinho: $c, do worktree, PASSA" 0 "$(bp "$c" "$WT")"
done
mkdir -p "$R/sub dir" "$WT/sub dir"
gate "2a rev: {cd,\"<P>/sub dir\"} && echo x > f (espaco citado), do worktree, BARRA" 2 "$(b "{cd,\"$R/sub dir\"} && echo x > f" "$WT")"
gate "2a rev: {cd,'<P>/sub dir'} && echo x > f, do worktree, BARRA" 2 "$(b "{cd,'$R/sub dir'} && echo x > f" "$WT")"
gate "2a rev vizinho: {cd,\"<WT>/sub dir\"} && echo x > f, do worktree, PASSA" 0 "$(b "{cd,\"$WT/sub dir\"} && echo x > f" "$WT")"

echo "-- 3a revisao do fluxo: continuacao de linha por crase, <# entre aspas, prefixo por cmdlet, FileInfo --"
for c in $'Copy-Item -Path src\* `\n  -Destination dst `\n  -Recurse' $'Copy-Item a.txt b.txt `\n  -Force' $'Move-Item -Path a.txt `\r\n  -Destination b.txt' $'New-Item -ItemType Directory `\n  -Path sub9' 'Copy-Item "src" "dst" -Recurse -Force `' \
  "Select-String '<#' a.txt" 'Write-Output "x <# y"' "Set-Content -Path a.ps1 -Value '<# .SYNOPSIS x #>'" \
  'cp -v a.txt b.txt' 'mv -v a.txt c.txt' 'cp -r -v src dst' '"x" | tee -a out.txt' 'Set-Content -Path a.txt -Va x' 'Copy-Item -Container a b'; do
  gate "3a rev vizinho: ${c//$'\n'/⏎}, do worktree, PASSA" 0 "$(bp "$c" "$WT")"
done
for c in $'Copy-Item a.txt `\n  __R__/f' $'Move-Item __R__/a.txt `\n  b.txt' "[IO.FileInfo]::new('__R__/f').Create()" "[IO.DirectoryInfo]::new('__R__/d').Create()"; do
  cc=${c//__R__/$R}
  gate "3a rev: ${c//$'\n'/⏎}, do worktree, BARRA" 2 "$(bp "$cc" "$WT")"
done

for c in $'# c `\nSet-Content __R__/f x' $'Write-Host "a" # `\nSet-Content __R__/f x' 'Set-Content -Value `'"'"' <##> __R__/f # '"'"; do
  cc=${c//__R__/$R}
  gate "3a rev (seguranca): ${c//$'\n'/⏎}, do worktree, BARRA" 2 "$(bp "$cc" "$WT")"
done

for c in $'Copy-Item a#b `\n  __R__/f' $'$t = @\'\nx\n\'@\nCopy-Item a.txt `\n  __R__/f' $'Copy-Item ‘a b’ `\n  __R__/f' $'Set-Content a.txt "x`\n" ; Copy-Item a.txt `\n __R__/f'; do
  cc=${c//__R__/$R}
  gate "4a rev (seguranca): ${c//$'\n'/⏎}, do worktree, BARRA" 2 "$(bp "$cc" "$WT")"
done
gate "4a rev: Copy-Item a#b ⏎ b.txt (# com continuacao e incerto, conservador), do worktree, BARRA" 2 "$(bp $'Copy-Item a#b `\n  b.txt' "$WT")"

for c in $'Write-Output \x27x\x27#c `
Set-Content __R__/f y' $'Write-Output "x"#c `
Set-Content __R__/f y' $'Write-Output $a.Length#c `
Set-Content __R__/f y' $'Write-Output $a[0]#c `
Set-Content __R__/f y' $'Write-Output $a.b#c `
Copy-Item a.txt __R__/f'; do
  cc=${c//__R__/$R}
  gate "4a rev: ${c//$'
'/⏎}, do worktree, BARRA" 2 "$(bp "$cc" "$WT")"
done
gate "4a rev vizinho: Copy-Item -Path a.txt ⏎ -Destination b.txt (sem #), do worktree, PASSA" 0 "$(bp $'Copy-Item -Path a.txt `
  -Destination b.txt' "$WT")"


echo "== #552: rede de caminho do principal =="
# A rede (#552) barra, a partir de um worktree linkado, todo comando que cite caminho do
# principal fora da lista de leitura. Placeholders: __R__ principal, __WT__ worktree,
# __RB__ principal com contrabarra, __RM__ forma MSYS, __RL__ minusculo, __WN__ worktree
# DENTRO do principal (para o caso com ..).
WN="$R/.claude/worktrees/x"; mkdir -p "$R/.claude/worktrees"; git -C "$R" worktree add -q -b wn "$WN" >/dev/null 2>&1
RB="${R//\//\\}"; RL="${R,,}"; RM="/${R:0:1}"; RM="${RM,,}${R:2}"
[ "$NO_WINDOWS" = 1 ] || RM="$R"
s552() { local s; s=$(cat); s=${s//__RB__/$RB}; s=${s//__RM__/$RM}; s=${s//__RL__/$RL}; s=${s//__WN__/$WN}; s=${s//__R__/$R}; s=${s//__WT__/$WT}; printf "%s" "$s"; }
gate "#552: Remove-Item <P>/f, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Remove-Item __R__/f
EOC
)" "$WT")"
gate "#552: New-Object IO.StreamWriter('<P>/f'), do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
New-Object IO.StreamWriter('__R__/f')
EOC
)" "$WT")"
gate "#552: Set-Content -Path (Join-Path '<P>' f) x, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Set-Content -Path (Join-Path '__R__' f) x
EOC
)" "$WT")"
gate "#552: Get-Item <P>/a.txt | Set-Content -Value x, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Get-Item __R__/a.txt | Set-Content -Value x
EOC
)" "$WT")"
gate "#552: Set-Content FileSystem::<P>/f x, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Set-Content FileSystem::__R__/f x
EOC
)" "$WT")"
gate "#552: Clear-Content <P>/f, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Clear-Content __R__/f
EOC
)" "$WT")"
gate "#552: Rename-Item <P>/a b, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Rename-Item __R__/a b
EOC
)" "$WT")"
gate "#552: Expand-Archive a.zip -DestinationPath <P>/o, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Expand-Archive a.zip -DestinationPath __R__/o
EOC
)" "$WT")"
gate "#552: Invoke-Command -ScriptBlock ([scriptblock]::Create('Set-Content <P>/f x')), do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Invoke-Command -ScriptBlock ([scriptblock]::Create('Set-Content __R__/f x'))
EOC
)" "$WT")"
gate "#552: rm <P>/f, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
rm __R__/f
EOC
)" "$WT")"
gate "#552: P=<P>; echo x > P/f, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
P=__R__; echo x > $P/f
EOC
)" "$WT")"
gate "#552: {touch,<P>/f}, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
{touch,__R__/f}
EOC
)" "$WT")"
gate "#552: robocopy src <P>/dst, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
robocopy src __R__/dst
EOC
)" "$WT")"
gate "#552: curl -o <P>/f http://x, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
curl -o __R__/f http://x
EOC
)" "$WT")"
gate "#552: tar -xf a.tar -C <P>, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
tar -xf a.tar -C __R__
EOC
)" "$WT")"
gate "#552: rm ../../../f, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
rm ../../../f
EOC
)" "$WN")"
gate_win "#552: Remove-Item <PB><BS>f, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Remove-Item __RB__\f
EOC
)" "$WT")"
gate_win "#552: Remove-Item '<PB><BS>f', do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Remove-Item '__RB__\f'
EOC
)" "$WT")"
gate "#552: rm <PM>/f, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
rm __RM__/f
EOC
)" "$WT")"
gate_win "#552: rm <PL>/f, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
rm __RL__/f
EOC
)" "$WT")"
gate "#552: cat <P>/a.txt, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
cat __R__/a.txt
EOC
)" "$WT")"
gate "#552: Get-Content <P>/a.txt, do worktree, PASSA" 0 "$(bp "$(s552 <<'EOC'
Get-Content __R__/a.txt
EOC
)" "$WT")"
gate "#552: Select-String x <P>/a.txt, do worktree, PASSA" 0 "$(bp "$(s552 <<'EOC'
Select-String x __R__/a.txt
EOC
)" "$WT")"
gate "#552: git -C <P> log -1, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
git -C __R__ log -1
EOC
)" "$WT")"
gate "#552: ls <P>, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
ls __R__
EOC
)" "$WT")"
gate "#552: Test-Path <P>/a, do worktree, PASSA" 0 "$(bp "$(s552 <<'EOC'
Test-Path __R__/a
EOC
)" "$WT")"
gate "#552: rm <W>/f, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
rm __WT__/f
EOC
)" "$WT")"
gate "#552: Set-Content <W>/f y, do worktree, PASSA" 0 "$(bp "$(s552 <<'EOC'
Set-Content __WT__/f y
EOC
)" "$WT")"
gate "#552: git commit -m corrigido em <P>/a, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
git commit -m "corrigido em __R__/a"
EOC
)" "$WT")"
gate "#552: gh issue comment 1 --body ver <P>/a, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
gh issue comment 1 --body "ver __R__/a"
EOC
)" "$WT")"
gate "#552: cat <P>/a > <P>/b, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
cat __R__/a > __R__/b
EOC
)" "$WT")"
gate "#552: Get-Content <P>/a | Out-File <P>/b, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Get-Content __R__/a | Out-File __R__/b
EOC
)" "$WT")"
gate "#552: t = @'⏎x⏎'@; Get-Content <P>/a, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
$t = @'
x
'@; Get-Content __R__/a
EOC
)" "$WT")"
gate "#552: Write-Output (1); Get-Content <P>/a, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Write-Output "$(1)"; Get-Content __R__/a
EOC
)" "$WT")"
gate "#552: cat <P>/a | grep x, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
cat __R__/a | grep x
EOC
)" "$WT")"
gate "#552: git -C <P> log --oneline | head -3, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
git -C __R__ log --oneline | head -3
EOC
)" "$WT")"
gate "#552: Get-ChildItem <P> | Select-Object Name, do worktree, PASSA" 0 "$(bp "$(s552 <<'EOC'
Get-ChildItem __R__ | Select-Object Name
EOC
)" "$WT")"
gate "#552: echo hi, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
echo hi
EOC
)" "$WT")"
gate "#552: cat a.txt > b.txt, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
cat a.txt > b.txt
EOC
)" "$WT")"
gate "#552: Set-Content a.txt x, do worktree, PASSA" 0 "$(bp "$(s552 <<'EOC'
Set-Content a.txt x
EOC
)" "$WT")"
gate "#552: cd <P> && make, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
cd __R__ && make
EOC
)" "$WT")"
gate "#552: cd <P>, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
cd __R__
EOC
)" "$WT")"
gate "#552: [IO.File]::ReadAllText('<P>/f'), do worktree, PASSA" 0 "$(bp "$(s552 <<'EOC'
[IO.File]::ReadAllText('__R__/f')
EOC
)" "$WT")"
gate "#552: Copy-Item <P>/a.txt ., do worktree, PASSA" 0 "$(bp "$(s552 <<'EOC'
Copy-Item __R__/a.txt .
EOC
)" "$WT")"
gate "#552: cp <P>/a.txt ., do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
cp __R__/a.txt .
EOC
)" "$WT")"
gate "#552: cp -t <P> a.txt, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
cp -t __R__ a.txt
EOC
)" "$WT")"
gate "#552: Get-Content (Remove-Item <P>/f), do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Get-Content (Remove-Item __R__/f)
EOC
)" "$WT")"
gate "#552: Set-Content -Path ('<P>'+'/f') x, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Set-Content -Path ('__R__'+'/f') x
EOC
)" "$WT")"
gate "#552: Get-ChildItem <P> | Where-Object { _.Length -gt 0 }, do worktree, PASSA" 0 "$(bp "$(s552 <<'EOC'
Get-ChildItem __R__ | Where-Object { $_.Length -gt 0 }
EOC
)" "$WT")"
gate "#552: Get-ChildItem | Where-Object { Remove-Item <P>/f }, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Get-ChildItem | Where-Object { Remove-Item __R__/f }
EOC
)" "$WT")"
gate "#552: cat <P>/a 2>&1 | head, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
cat __R__/a 2>&1 | head
EOC
)" "$WT")"
gate "#552: Copy-Item <P>/a.txt ., do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
Copy-Item __R__/a.txt .
EOC
)" "$WT")"

echo "-- #552: revisao de seguranca (leitura que escreve por opcao, redirecionamento cru, atalho de home) --"
gate "#552 seg: git log -1 --output=<P>/f, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
git log -1 --output=__R__/f
EOC
)" "$WT")"
gate "#552 seg: sort a.txt -o <P>/f, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
sort a.txt -o __R__/f
EOC
)" "$WT")"
gate "#552 seg: uniq a.txt <P>/f, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
uniq a.txt __R__/f
EOC
)" "$WT")"
gate "#552 seg: find . -fls <P>/f, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
find . -fls __R__/f
EOC
)" "$WT")"
gate "#552 seg: rg x --pre <P>/x.sh, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
"rg" x --pre __R__/x.sh
EOC
)" "$WT")"
gate "#552 seg: cat a >| <P>/f, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
cat a >| __R__/f
EOC
)" "$WT")"
gate "#552 seg: cat a 1<> <P>/f, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
cat a 1<> __R__/f
EOC
)" "$WT")"
gate "#552 seg: cat a > <P>/f, do worktree, BARRA" 2 "$(b "$(s552 <<'EOC'
cat a > "__R__/f"
EOC
)" "$WT")"
gate "#552 seg: Get-Content a *> <P>/f, do worktree, BARRA" 2 "$(bp "$(s552 <<'EOC'
Get-Content a *> __R__/f
EOC
)" "$WT")"
gate "#552 seg: cat <P>/a 2>/dev/null, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
cat __R__/a 2>/dev/null
EOC
)" "$WT")"
gate "#552 seg: cat <P>/a 2>&1 | head -3, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
cat __R__/a 2>&1 | head -3
EOC
)" "$WT")"
gate "#552 seg: grep -o x <P>/a, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
grep -o x __R__/a
EOC
)" "$WT")"
gate "#552 seg: sort <P>/a, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
sort __R__/a
EOC
)" "$WT")"
gate "#552 seg: uniq <P>/a, do worktree, PASSA" 0 "$(b "$(s552 <<'EOC'
uniq __R__/a
EOC
)" "$WT")"
# Atalho de home: a casa que o gate expande e a do Node (os.homedir), na forma com barras.
CASA=$(node -e 'process.stdout.write(require("os").homedir().split(String.fromCharCode(92)).join(String.fromCharCode(47)))')
case "${R,,}" in "${CASA,,}"/*) RT="~${R:${#CASA}}"; gate "#552 seg: rm ~/.../principal/f (atalho de home), do worktree, BARRA" 2 "$(b "rm $RT/f" "$WT")";; *) falhou=$((falhou+1)); echo "  FALHA #552 seg: o principal da caixa de areia nao fica sob a casa ($CASA), o caso de atalho nao mede nada";; esac
case "${R,,}" in "${CASA,,}"/*) RT='${env:USERPROFILE}'"${R:${#CASA}}"; gate "#552 seg2: Get-Content a > \${env:USERPROFILE}/.../principal/f, do worktree, BARRA" 2 "$(bp "Get-Content a > $RT/f" "$WT")";; esac
# Segunda revisao de seguranca: opcao citada, opcao abreviada ou colada, git que roda
# comando da config, atribuicao antes do comando, destino de redirecionamento por partes.
s552seg2() { gate "#552 seg2: $1, do worktree, $( [ "$2" = 2 ] && echo BARRA || echo PASSA)" "$2" "$($3 "$(printf '%s' "$1" | s552)" "$WT")"; }
s552seg2 'find __R__ "-delete"' 2 b
s552seg2 'git log -O__R__/f' 2 b
s552seg2 'git log --outp=__R__/f' 2 b
s552seg2 'git -c diff.external=x diff __R__/a' 2 b
s552seg2 'git diff --ext-diff __R__/a' 2 b
s552seg2 'GIT_EXTERNAL_DIFF=x git diff __R__/a' 2 b
s552seg2 'sort -ro __R__/f a.txt' 2 b
s552seg2 'sort --out=__R__/f a.txt' 2 b
s552seg2 'sort --compress-program=x __R__/a' 2 b
s552seg2 'cat a >"__R__"/f' 2 b
s552seg2 "cat a > '__R__'/f" 2 b
s552seg2 'Get-Content a *> "__R__"/f' 2 bp
s552seg2 'git log --oneline -5 __R__' 0 b
s552seg2 'git -C __R__ show HEAD:a.txt' 0 b
s552seg2 'sort -r __R__/a' 0 b
s552seg2 'grep -r x __R__ > /dev/null' 0 b
s552seg2 "find __R__ -name '*.md'" 0 b
# Terceira revisao: config do git em outro segmento, abreviacoes, $'...' no Bash.
s552seg2 'export GIT_EXTERNAL_DIFF=x; git diff __R__/a' 2 b
s552seg2 'git config diff.external x && git diff __R__/a' 2 b
s552seg2 'sort --comp=x __R__/a' 2 b
s552seg2 'git diff --ext __R__/a' 2 b
s552seg2 'git diff --textc __R__/a' 2 b
s552seg2 "cat __R__/a \$'x' > __R__/b" 2 b
s552seg2 'git diff --exit-code --text __R__/a' 0 b
# Revisao (rodada 1): atribuicao colada no PowerShell vira um token citado so, e nao e expressao.
s552seg2 "\$p='__R__'; Remove-Item \$p/a.txt" 2 bp
s552seg2 "\$p='__R__'; 'x' > \$p/f" 2 bp
s552seg2 "\$env:X='__R__'; Remove-Item \$env:X/a.txt" 2 bp
s552seg2 "\$p=\"__R__\" ; Remove-Item (Join-Path \$p a.txt)" 2 bp
s552seg2 "'__R__/a.txt'" 0 bp
s552seg2 "[string]\$p='__R__'; Remove-Item \$p/f" 2 bp
s552seg2 "\$p,\$q='__R__','x'; Remove-Item \$p/f" 2 bp
s552seg2 "\$p??='__R__'; Remove-Item \$p/f" 2 bp
s552seg2 "\${a-b}='__R__'; Remove-Item \${a-b}/f" 2 bp
# Revisao (rodada 2): chave termina o caminho, e valor colado de mensagem (D4). Do worktree
# DENTRO do principal (__WN__), o layout real.
s552rv2() { gate "#552 rv2: $1, cwd no worktree dentro do principal, $( [ "$2" = 2 ] && echo BARRA || echo PASSA)" "$2" "$($3 "$(printf '%s' "$1" | s552)" "$WN")"; }
s552rv2 '{cd,__WN__} && git commit -m x' 0 b
s552rv2 '{cd,__WN__} && echo x > f' 0 b
s552rv2 'echo x > {__WN__,__WN__}/f' 0 b
s552rv2 'echo x > {__R__/a,__WN__/b}' 2 b
s552rv2 'git commit --message="corrigido em __R__/a"' 0 b
s552rv2 "git commit --message='corrigido em __R__/a'" 0 b
s552rv2 'gh issue create --title="ver __R__/a" --body="ver __R__/a"' 0 b
s552rv2 'git commit -m"corrigido em __R__/a"' 2 b
# Revisao de seguranca (c1508570): -m colado pode ser grupo de opcoes; chave + .. sobe do worktree.
s552rv2 'git rebase -mx"rm __R__/f" HEAD' 2 b
s552rv2 'echo x > {__WN__,y}/../../../f' 2 b
s552rv2 'echo x > __WN__/.{.,}/.{.,}/.{.,}/f' 2 b
s552rv2 'touch {__WN__/a,__WN__/b}' 0 b
s552rv2 "echo x > __WN__/{'.''.',y}/{'.''.',y}/{'.''.',y}/f" 2 b
s552rv2 'echo x > __WN__/{x,.}./{x,.}./{x,.}./f' 2 b
s552rv2 'echo x > __WN__/.{,}./.{,}./.{,}./f' 2 b
s552rv2 'echo x > __WN__/.{x,}./.{x,}./.{x,}./f' 2 b
s552rv2 'touch __WN__/{a,b}.txt' 0 b
# Isencao por palavra (revisao do delta): expansao na palavra do caminho tira a isencao; em
# outra palavra da linha, nao.
s552rv2 'D=../../..; touch __WN__/$D/f' 2 b
s552rv2 'touch __WN__/$(printf x)/../../../f' 2 b
s552rv2 'Remove-Item __WN__/$d/f' 2 bp
s552rv2 'touch __WN__/.{x,}./.{x,}./.{x,}./f' 2 b
s552rv2 'cd __WN__ && echo $(date) ${X}' 0 b
s552rv2 'git -C __WN__ commit -m "fix: usa ${X} em $(date)"' 0 b
s552rv2 'touch __WN__/{a,b}.{js,ts}' 0 b
s552rv2 'touch __WN__/x.{a,b}.min.js' 0 b
s552rv2 'touch __WN__/f{1..3}.txt' 0 b
# Atalho de home expandido: a palavra nao e achada no texto, e a isencao falha fechado.
case "${WN,,}" in "${CASA,,}"/*) WT_HOME="~${WN:${#CASA}}"; WT_HOMEV="\$HOME${WN:${#CASA}}"
  gate "#552 rv2: touch ~/.../worktree/\$D/f (atalho de home + variavel), BARRA" 2 "$(b "touch $WT_HOME/\$D/f" "$WN")"
  gate "#552 rv2: touch \$HOME/.../worktree/f (atalho de home, sem expansao), PASSA" 0 "$(b "touch $WT_HOMEV/f" "$WN")";;
  *) falhou=$((falhou+1)); echo "  FALHA #552 rv2: worktree da caixa de areia fora da casa ($CASA), casos de atalho nao medem nada";; esac
# Revisao do delta: palavra com aspa ou escape e uma palavra so; a palavra sem aspas e normalizada.
s552rv2 "touch __WN__/'a b'/.{.,}/.{.,}/.{.,}/.{.,}/f" 2 b
s552rv2 'touch __WN__/"a b"/.{.,}/.{.,}/.{.,}/.{.,}/f' 2 b
s552rv2 'touch "__WN__/a b/$D/f"' 2 b
s552rv2 'touch "__WN__"/../../../f' 2 b
s552rv2 'touch __WN__/.""./.""./.""./f' 2 b
s552rv2 'Remove-Item "__WN__"/../../../f' 2 bp
s552rv2 'touch "__WN__/a b.txt"' 0 b
s552rv2 'Set-Content "__WN__/a b.txt" x' 0 bp
# Revisao do delta 6ed2beb6: $HOME no meio da palavra conta; HOME redefinido na linha fica de fora;
# prefixo de opcao antes do caminho; continuacao de linha.
s552rv2 'touch __WN__/$HOME/f' 2 b
s552rv2 'Remove-Item __WN__/$env:USERPROFILE/f' 2 bp
s552rv2 'git -C __WN__ commit -m "fix home page"' 0 b
# Rodada extra (impasse): `\\` + quebra separa comandos; HOME no texto nao muda a isencao.
s552rv2 "$(printf 'ls \\\\\\\\\nrm __R__/f')" 2 b
s552rv2 "$(printf 'npm test \\\\\n  --silent')" 0 b
s552rv2 'git commit -m "ajusta HOME"' 0 b
s552rv2 'HOME=/tmp/h npm test' 0 b
s552rv2 'echo "$HOME" > __WN__/out.txt' 0 b
s552rv2 'touch __WN__/${HOME/x/y}/f' 2 b
s552rv2 'dd if=a of="__WN__"/../../../f' 2 b
s552rv2 'dd if=a of="__WN__"/f' 0 b
s552rv2 "$(printf 'touch __WN__/.\\\n./.\\\n./.\\\n./f')" 2 b
s552rv2 'touch __WN__/f.{js,ts}' 0 b
s552rv2 'git commit --message="corrigido em __R__/a"' 0 bp
s552rv2 'git commit --message=x __R__/a' 2 b
case "${R,,}" in "${CASA,,}"/*) RT='$USERPROFILE'"${R:${#CASA}}"; gate "#552 seg3: rm \$USERPROFILE/.../principal/f, do worktree, BARRA" 2 "$(b "rm $RT/f" "$WT")";; esac

echo "== #561: casa redefinida na linha =="
# Mencao a HOME/USERPROFILE/HOMEDRIVE/HOMEPATH fora de leitura, com a casa em uso na linha:
# falha fechado, por qualquer grafia. Sem atalho de home na linha, nada muda.
s552rv2 'HOME=__WN__; touch ~/../../../f' 2 b
s552rv2 'read HOME <<< __WN__; touch ~/../../../f' 2 b
s552rv2 'printf -v HOME %s __WN__; touch ~/../../../f' 2 b
s552rv2 'export {HOME,X}=__WN__; touch ~/../../../f' 2 b
s552rv2 'unset HOME; touch ${HOME:-__WN__}/../../../f' 2 b
s552rv2 'HOMEPATH=__WN__; touch $HOMEDRIVE$HOMEPATH/../../../f' 2 b
s552rv2 '$env:USERPROFILE="__WN__"; Remove-Item ~/../../../f' 2 bp
s552rv2 '$env:home="__WN__"; Remove-Item ~/../../../f' 2 bp
s552rv2 'home=/tmp/h; touch __WN__/f' 0 b
s552rv2 'echo $HOME; touch __WN__/f' 0 b
s552rv2 'touch __WN__/HOME.md' 0 b
s552rv2 'Set-Content __WN__/f $env:USERPROFILE' 0 bp
# Revisao de seguranca de 0c8b0991: nome com aspas ou montado, e `cd` sem argumento.
s552rv2 'export H""OME=__WN__; touch ~/../../../f' 2 b
s552rv2 'export $(echo HOME)=__WN__; touch ~/../../../f' 2 b
s552rv2 'eval "HO""ME=__WN__"; touch ~/../../../f' 2 b
s552rv2 'HOME=__WN__; cd; touch ../../../f' 2 b
s552rv2 'HOME=__WN__; cd -- && touch ../../../f' 2 b
s552rv2 '$env:USERPROFILE="__WN__"; cd ~; Remove-Item ../../../f' 2 bp
s552rv2 'Set-Item "env:HO`ME" __WN__; Remove-Item ~/../../../f' 2 bp
s552rv2 'export FOO=1; touch __WN__/f' 0 b
s552rv2 'cd __WN__ && touch f' 0 b
# Revisao de seguranca de a36ec012: `~` dentro de chave e execucao indireta com a casa em uso.
s552rv2 'HOME=__WN__; touch {~,x}/../../../f' 2 b
s552rv2 'X=HO; bash -c "${X}ME=__WN__ touch ~/../../../f"' 2 b
s552rv2 'source ./define-casa.sh; touch ~/../../../f' 2 b
s552rv2 '& { Remove-Item ~/../../../f }' 2 bp
s552rv2 'Set-Item -Path ("en"+"v:US"+"ERPROFILE") __WN__; Remove-Item ~/../../../f' 2 bp
s552rv2 'Get-Content $env:PATH; Set-Content ~/x.txt y' 0 bp
# Custo aceito na rodada 6: ' . ' solto com a casa em uso conta como source.
s552rv2 'git add . && cat ~/x.txt' 2 b
# Revisao do fluxo (rodada 1): cada braco com caso que so ele barra (a rede antiga deixa passar).
# Sem o caminho literal do worktree na linha: com ele, a rede antiga ja barra e o braco nao e medido.
s552rv2 'HOME=$(dirname $PWD); cd -P; touch f' 2 b
s552rv2 'HOME=$(dirname $PWD); cd >/dev/null; touch f' 2 b
s552rv2 "python3 -c \"import os; os.environ['HO'+'ME']=os.path.dirname(os.getcwd()); os.system('touch ~/f')\"" 2 b
s552rv2 'n=HO; n+=ME; printf -v"$n" %s ..; touch ~/f' 2 b
s552rv2 'n=HO; n+=ME; mapfile -t $n <<< ..; touch ~/f' 2 b
s552rv2 'V=`printf HO%sE M`; touch ~/f' 2 b
s552rv2 'Get-ChildItem env:; Remove-Item ~/f' 2 bp
# Revisao de seguranca de 236c810c: til colado a operador de controle ou redirecionamento.
s552rv2 'HOME=$(dirname $PWD);echo x>~/f' 2 b
s552rv2 'HOME=$(dirname $PWD);true&&~/x' 2 b
# Revisao do fluxo (rodada 2): atribuicao composta, em lista e por foreach no PowerShell; bracos
# de mapfile, substituicao e scriptblock medidos; til depois de `)`.
s552rv2 '$env:USERPROFILE += "\..\.."; Remove-Item $env:USERPROFILE\f' 2 bp
s552rv2 '$env:USERPROFILE, $x = "..",1; Remove-Item $env:USERPROFILE\f' 2 bp
s552rv2 'foreach ($env:USERPROFILE in @("..")) { Remove-Item $env:USERPROFILE\f }' 2 bp
s552rv2 "printf '%s\n' .. > m; n=HO; n+=ME; mapfile -t \$n < m; touch ~/f" 2 b
s552rv2 'n=HO; n+=ME; echo $(date) > ~/f' 2 b
s552rv2 "\$n='HO'+'ME'; [scriptblock]::Create('1').Invoke(); Remove-Item ~/f" 2 bp
s552rv2 'HOME=$(dirname $PWD); case x in x)~/x;; esac' 2 b
s552rv2 "HOME=\$(dirname \$PWD); bash -c 'touch ~/f'" 2 b
# Til e `cd` entre aspas ou em corpo de heredoc com delimitador entre aspas nao usam a casa.
s552rv2 'git commit -m "reduz ~30 tokens" && echo $(date)' 0 b
s552rv2 'HOME=$(dirname $PWD); "cd"; touch f' 2 b
s552rv2 "HOME=\$OLDPWD; echo \`sh -c 'touch ~/f'\`" 2 b
s552rv2 "HOME=\$OLDPWD; git push --receive-pack='touch ~/f' origin" 2 b
s552rv2 "HOME=\$OLDPWD; echo ok; git fetch --upload-pack='touch ~/f'" 2 b
s552rv2 "HOME=\$OLDPWD; git -c core.pager='touch ~/f' log" 2 b
s552rv2 "HOME=\$OLDPWD GIT_PAGER='touch ~/f' git log" 2 b
s552rv2 "HOME=\$OLDPWD git log --grep '~x'" 2 b
s552rv2 "printf -vHOME %s \$OLDPWD; git push --receive-pack='touch ~/f' origin" 2 b
s552rv2 ">/dev/null HOME=\$OLDPWD git push --receive-pack='touch ~/f' origin" 2 b
s552rv2 'HOME=$OLDPWD; touch ${U:-~}/f' 2 b
s552rv2 'HOME=$OLDPWD; touch ${U:+~}/f' 2 b
s552rv2 'HOME=$OLDPWD; touch ${U-~}/f' 2 b
s552rv2 'HOME=$OLDPWD; touch ${U:?~}/f' 2 b
s552rv2 'HOME=$OLDPWD; `~/x.sh`' 2 b
s552rv2 'git commit -m "ajusta HOME ~30"' 2 b
# Rodada 5: til por classe (fora de palavra), continuacao de linha e builtin source.
s552rv2 'HOME=$OLDPWD; X=y; touch ${X/y/~}/f' 2 b
s552rv2 'HOME=$OLDPWD; X=y; touch ${X//y/~}/f' 2 b
s552rv2 'HOME=$OLDPWD; Y=a; touch ${Y#~}/f' 2 b
s552rv2 'HOME=$OLDPWD; Y=a; touch ${Y%~}/f' 2 b
s552rv2 "$(printf 'HO\\\nME=$OLDPWD; touch ~/f')" 2 b
s552rv2 'builtin source ./define-casa.sh; touch ~/f' 2 b
s552rv2 'builtin . ./define-casa.sh; touch ~/f' 2 b
s552rv2 'git diff @~1 --stat' 0 b
s552rv2 'git log --oneline HEAD~3..HEAD' 0 b
# Rodada 6: checagens sobre o texto sem continuacao de linha; source/. em qualquer palavra.
s552rv2 "$(printf 'HOME=$OLDPWD; touch ${HO\\\nME}/f')" 2 b
s552rv2 "$(printf 'HOME=$OLDPWD; touch $HO\\\nME/f')" 2 b
s552rv2 "$(printf 'HOME=$OLDPWD; c\\\nd; touch f')" 2 b
s552rv2 '>/dev/null source ./x.sh; touch ~/f' 2 b
s552rv2 '2>/dev/null . ./x.sh; touch ~/f' 2 b
s552rv2 'if source ./x.sh; then touch ~/f; fi' 2 b
s552rv2 'time source ./x.sh; touch ~/f' 2 b
s552rv2 "$(printf 'echo a\nsource ./x.sh\ntouch ~/f')" 2 b
s552rv2 'git add . && git status' 0 b
s552rv2 'ls ~/.config' 0 b
s552rv2 'echo "~" ; echo $(date)' 0 b
s552rv2 "$(printf 'git commit -m "$(cat <<%sEOF%s\nfix: reduz ~30 tokens e o agente faz cd\nEOF\n)"' "'" "'")" 0 b
s552rv2 'gh issue create --title x --body "ver ~/x" && echo $(date)' 0 b
# Revisao de seguranca de 371a6b6b: so comando que nao avalia argumento deixa mascarar as aspas.
s552rv2 "HOME=\$(dirname \$PWD); awk 'BEGIN{system(\"touch ~/f\")}'" 2 b
s552rv2 "HOME=\$(dirname \$PWD); find . -name x -exec sh -c 'touch ~/f' \\;" 2 b
s552rv2 "HOME=\$(dirname \$PWD); git -c alias.x='!touch ~/f' x" 2 b
# Til fora de posicao de expansao nao e a casa.
s552rv2 'git diff HEAD~1 | grep -n "export"' 0 b
s552rv2 'echo "$(git rev-parse HEAD~1)"' 0 b
s552rv2 'git diff HEAD~1 | while read l; do echo $l; done' 0 b
s552rv2 'git diff HEAD~1 | Select-String env' 0 bp

echo "== #552 D6: pai inexistente =="
# Com cwd no proprio principal a rede nao age (D3): so a lista decide, e ela precisa
# achar o repositorio subindo ate um diretorio que existe.
rm -rf "$R/n1" "$WT/n1"
gate "#552 D6: New-Item -ItemType File -Path n1/n2/f -Force, cwd no principal, BARRA" 2 "$(bp 'New-Item -ItemType File -Path n1/n2/f -Force' "$R")"
gate "#552 D6: [IO.Directory]::CreateDirectory('n1/n2/d'), cwd no principal, BARRA" 2 "$(bp "[IO.Directory]::CreateDirectory('n1/n2/d')" "$R")"
gate "#552 D6: echo x > n1/n2/f (Bash), cwd no principal, BARRA" 2 "$(b 'echo x > n1/n2/f' "$R")"
gate "#552 D6 vizinho: New-Item -ItemType File -Path n1/n2/f -Force, cwd no worktree, PASSA" 0 "$(bp 'New-Item -ItemType File -Path n1/n2/f -Force' "$WT")"
gate "#552 D6 vizinho: [IO.Directory]::CreateDirectory('n1/n2/d'), cwd no worktree, PASSA" 0 "$(bp "[IO.Directory]::CreateDirectory('n1/n2/d')" "$WT")"
gate "#552 D6 vizinho: echo x > n1/n2/f (Bash), cwd no worktree, PASSA" 0 "$(b 'echo x > n1/n2/f' "$WT")"

echo "== #552: nome curto 8.3 do Windows =="
# No runner do CI o temp vem com o usuario em nome curto 8.3 (`RUNNER~1`) e o git devolve o
# nome longo: comparado por texto, o cwd nao caia em worktree nenhum e a rede nao agia.
# Citar o principal pelo nome curto e o mesmo buraco pelo outro lado.
curto() { powershell -NoProfile -Command "(New-Object -ComObject Scripting.FileSystemObject).GetFolder('$(cygpath -w "$1")').ShortPath" 2>/dev/null | tr -d '\r' | sed 's#\\#/#g'; }
RC="$(curto "$R")"; WC="$(curto "$WT")"
if [ -n "$RC" ] && [ "$RC" != "$(cygpath -m "$R")" ] && [ -n "$WC" ]; then
  gate "#552 8.3: rm <P>/f com cwd no worktree pelo nome curto, BARRA" 2 "$(b "rm $R/f" "$WC")"
  gate "#552 8.3: rm <P curto>/f, cwd no worktree, BARRA" 2 "$(b "rm $RC/f" "$WT")"
  gate "#552 8.3: Remove-Item <P curto>/f, cwd no worktree, BARRA" 2 "$(bp "Remove-Item $RC/f" "$WT")"
  gate "#552 8.3 vizinho: touch <W curto>/f, cwd no worktree pelo nome curto, PASSA" 0 "$(b "touch $WC/f" "$WC")"
  # Juncao no principal apontando para fora: apagar a ENTRADA mexe no principal; o nome curto
  # nao pode trocar a entrada pelo alvo.
  if node -e 'require("fs").symlinkSync(process.argv[1], process.argv[2], "junction")' "$FORA" "$R/lnk" 2>/dev/null; then
    gate "#552 8.3: rm -r <P curto>/lnk (juncao para fora), cwd no worktree, BARRA" 2 "$(b "rm -r $RC/lnk" "$WT")"
    node -e 'require("fs").unlinkSync(process.argv[1])' "$R/lnk" 2>/dev/null
  fi
  # Juncao no worktree apontando para o principal, e caminho NOVO atraves dela: a escrita cai
  # no principal; manter o link sem resolver deixaria o texto "dentro do worktree".
  if node -e 'require("fs").symlinkSync(process.argv[1], process.argv[2], "junction")' "$R" "$WT/lnk2" 2>/dev/null; then
    gate "#552 8.3: touch <W curto>/lnk2/novo/f (juncao para o principal), BARRA" 2 "$(b "touch $WC/lnk2/novo/f" "$WT")"
    node -e 'require("fs").unlinkSync(process.argv[1])' "$WT/lnk2" 2>/dev/null
  else
    echo "  pulado: juncao nao criavel"
  fi
else
  echo "  pulado: sem nome curto 8.3 neste volume (powershell ausente ou 8dot3name desligado)"
fi

echo
echo "== #573 B: cd - segue barrado com execucao indireta =="
# `cd -` vai para OLDPWD. Resolver o OLDPWD pela linha foi tentado e recuado (3a revisao: `false &&
# cd`, `cd arquivo`, `&`, `popd -n` levavam o gate a errar o destino); `cd -` com execucao
# indireta segue barrado como na base, e a mensagem diz a saida (D4). Cwd = worktree LINKADO dentro do principal ($WN), payload de subagente: e onde
# a rede #552 age. Placeholders: __SCR__ scratch do sandbox (fora do principal), __R__ principal,
# __WN__ worktree linkado.
SCR573="$RAIZ/scratch573"; mkdir -p "$SCR573" "$WN/sub"; echo 'x' > "$WN/sub/_powershell.py"
s573() { local s; s=$(cat); s=${s//__SCR__/$SCR573}; s=${s//__R__/$R}; s=${s//__WN__/$WN}; s=${s//__FORA__/$FORA}; s=${s//__PY__/python}; printf "%s" "$s"; }
g573() { gate "$1" "$2" "$(b "$3" "$WN")"; }
# Vizinho que segue 0: `cd -` sem execucao indireta.
g573 '#573 B: vizinho cd - >/dev/null; echo ok passa' 0 'cd - >/dev/null; echo ok'
# Seguem 2: `cd -` com execucao indireta, com ou sem `cd` antes na linha.
g573 '#573 B: cd sub && echo "$(pwd)" && cd - && echo "$(pwd)" segue 2' 2 'cd sub && echo "$(pwd)" && cd - && echo "$(pwd)"'
g573 '#573 B: pushd sub && cd - && echo "$(pwd)" segue 2' 2 'pushd sub && cd - && echo "$(pwd)"'
g573 '#573 B: cd arquivo; cd - && bash -c segue 2' 2 'cd ../../.. ; cd .claude/worktrees/x ; cd sub/_powershell.py ; cd - ; bash -c "echo x > f"'
g573 '#573 B: false && cd sub; cd - && bash -c segue 2' 2 'cd ../../.. ; cd .claude/worktrees/x ; false && cd sub ; cd - ; bash -c "echo x > f"'
g573 '#573 B: cd sub & cd - && bash -c segue 2' 2 'cd ../../.. ; cd .claude/worktrees/x ; cd sub & cd - ; bash -c "echo x > f"'
g573 '#573 B: cd - >/dev/null; echo "$(pwd)" segue 2' 2 'cd - >/dev/null; echo "$(pwd)"'
g573 '#573 B: cd -; echo "$(pwd)" segue 2' 2 'cd -; echo "$(pwd)"'
g573 '#573 B: cd - && bash -c sem cd antes segue 2' 2 'cd - && bash -c "echo x > f"'
g573 '#573 B: contorno cd ../../.. && cd <wt> && cd - && bash -c segue 2' 2 'cd ../../.. && cd .claude/worktrees/x && cd - && bash -c "echo x > f"'
g573 '#573 B: cd "$D" && cd - && bash -c segue 2' 2 'cd "$D" && cd - && bash -c "echo x > f"'
g573 '#573 B: cd inexistente; cd -; bash -c segue 2' 2 'cd nao-existe; cd -; bash -c "echo x > f"'
g573 '#573 B: cd em ramo if; cd - && bash -c segue 2' 2 'if false; then cd sub; fi; cd - && bash -c "echo x > f"'
g573 '#573 B: (cd sub); cd - && bash -c segue 2' 2 '(cd sub); cd - && bash -c "echo x > f"'
g573 "#573 B: cd sub && bash -c 'cd -; ...' segue 2" 2 "cd sub && bash -c 'cd -; echo x > f'"
g573 '#573 B: cd sub; cd -P; cd - && bash -c segue 2' 2 'cd sub; cd -P; cd - && bash -c "echo x > f"'
gate '#573 B: PowerShell cd -; & { Set-Content f x } segue 2' 2 "$(bp 'cd -; & { Set-Content f x }' "$WN")"
# Comando real do incidente (agent-aaf21d7221e8dde7d.jsonl:173), caminhos trocados pelos do sandbox.
# O interprete vai como __PY__ e o s573 o devolve: testa-dependencias-de-bateria le o heredoc como chamada.
inc=$(s573 <<'EOC'
set -u; SCR="__SCR__"; mkdir -p "$SCR"; F="sub/_powershell.py"; cp "$F" "$SCR/_powershell.copia-original.py"; echo "ocorrencias antes: $(grep -c 'x' "$F")"; sed -i 's/a/b/' "$F"; cd sub && __PY__ -m pytest -q | tail -n 25; echo "EXIT_MUTADO=${PIPESTATUS[0]}"; cd - >/dev/null; cp "$SCR/_powershell.copia-original.py" "$F"
EOC
)
g573 '#573 B: comando real do incidente (agent-aaf21d7221e8dde7d.jsonl:173) segue 2' 2 "$inc"
# O mesmo comando reescrito como a mensagem manda (caminho absoluto no lugar do `cd -`) passa.
# `cd ..` nao serve: com `$(` na linha o gate le `..` a partir do cwd do agente.
# #580 (D2): o `cp "$F" "$SCR/x"` do incidente passa a barrar pela D1 (alvo de escritor com
# expansao no inicio), entao a reescrita troca tambem `"$F"` e `"$SCR` pelos caminhos literais.
inc2=$(printf '%s' "$inc" | sed -e "s#cd - >/dev/null#cd $WN#" -e 's#"\$F"#"sub/_powershell.py"#g' -e "s#\"\\\$SCR#\"$SCR573#g")
case "$inc2" in *'"$F"'*|*'"$SCR'*) falhou=$((falhou+1)); echo "  FALHA #573 B: a reescrita do incidente ainda tem \$F ou \$SCR";; esac
case "$inc2" in *"cd -"*) falhou=$((falhou+1)); echo "  FALHA #573 B: a reescrita do incidente ainda tem cd -";; esac
g573 '#573 B: incidente reescrito com cd <worktree> passa' 0 "$inc2"
# Seguem 2: opcoes e cd sem destino de verdade continuam barrando.
g573 '#573 B: cd -P; echo "$(pwd)" segue 2' 2 'cd -P; echo "$(pwd)"'
g573 '#573 B: cd --; echo "$(pwd)" segue 2' 2 'cd --; echo "$(pwd)"'
g573 '#573 B: cd; echo "$(pwd)" segue 2' 2 'cd; echo "$(pwd)"'
g573 '#573 B: HOME=$(dirname $PWD); cd -P; touch f segue 2' 2 'HOME=$(dirname $PWD); cd -P; touch f'
g573 '#573 B: HOME=<principal>; cd; touch ../../../f segue 2' 2 'HOME=__R__; cd; touch ../../../f'

echo
echo "== #573 A: destino com variavel =="
# Recuo da D3 (decisao do usuario, 2026-10-22): destino de redirecionamento que COMECA com
# `$NOME`/`${NOME}` segue barrado como na base — julgar o valor pedia reimplementar a gramatica
# do shell, e cada revisao achou o proximo contorno (atribuicao em ramo que nao roda, laco, glob,
# nome indireto, comentario, heredoc). Muda so a mensagem (secao D4). A saida e o caminho literal.
# Mesmo sandbox da secao B: cwd = worktree linkado ($WN), __SCR__ e __FORA__ fora de qualquer repo.
g573a() { gate "$1" "$2" "$(b "$(printf '%s' "$3" | s573)" "$WN")"; }
g573a '#573 A: D=<scratchpad>; echo x > "$D/f" segue 2 (recuo da D3)' 2 'D=__SCR__; echo x > "$D/f"'
g573a '#573 A: D="<W>/sub"; echo x > "$D/f" segue 2 (recuo da D3)' 2 'D="__WN__/sub"; echo x > "$D/f"'
TMP_573="${TMP-}"; TMP_573_SET="${TMP+1}"
export TMP="$FORA"
g573a '#573 A: echo x > "$TMP/f" com TMP fora de repo segue 2 (recuo da D3)' 2 'echo x > "$TMP/f"'
if [ -n "$TMP_573_SET" ]; then export TMP="$TMP_573"; else unset TMP; fi
# Comando real do incidente (agent-a4131c7ff7f0b1d90.jsonl:74), caminhos trocados pelos do sandbox:
# continua barrado; a mensagem (secao D4) manda escrever o caminho literal.
inc=$(s573 <<'EOC'
D="__SCR__/stubprova"; mkdir -p "$D/bin" && printf '#!/bin/sh\necho "$@" > "%s/pwsh.args"\n' "$D" > "$D/bin/pwsh" && chmod 755 "$D/bin/pwsh" && cd "$D" && env PATH="$D/bin" /usr/bin/sh -c 'command -v pwsh'; echo "exit=$?"; cat "$D/pwsh.args" 2>&1; echo ---; which sh;
EOC
)
g573a '#573 A: comando real do incidente (agent-a4131c7ff7f0b1d90.jsonl:74) segue 2 (recuo da D3)' 2 "$inc"
# A saida que a mensagem sugere: o mesmo comando com o caminho literal passa.
inc_lit=$(s573 <<'EOC'
mkdir -p "__SCR__/stubprova/bin" && printf '#!/bin/sh\necho x\n' > "__SCR__/stubprova/bin/pwsh" && chmod 755 "__SCR__/stubprova/bin/pwsh"
EOC
)
g573a '#573 A: o mesmo com caminho literal no destino passa' 0 "$inc_lit"
# Contornos achados nas revisoes do lote: continuam barrados.
g573a '#573 A: P=<principal>; echo x > $P/f segue 2' 2 'P=__R__; echo x > $P/f'
g573a '#573 A: D=<W>/../../..; echo x > "$D/f" segue 2' 2 'D=__WN__/../../..; echo x > "$D/f"'
g573a '#573 A: laco com reatribuicao depois do destino segue 2' 2 'D=__FORA__; for i in 1 2; do echo x > "$D/a.txt"; D=${PWD%/*/*/*}; done'
g573a '#573 A: glob no valor da variavel segue 2' 2 'D=__FORA__/../princip*; echo x > $D/a.txt'
g573a '#573 A: N=D; declare "$N=..."; echo x > "$D/f" segue 2' 2 'N=D; D=__FORA__; declare "$N=__R__"; echo x > "$D/f"'
g573a '#573 A: comentario antes da reatribuicao segue 2' 2 'D=__R__ # ; D=__FORA__
echo x > "$D/f"'
CPD_573="${CLAUDE_PROJECT_DIR-}"; CPD_573_SET="${CLAUDE_PROJECT_DIR+1}"
export CLAUDE_PROJECT_DIR="$R"
g573a '#573 A: echo x > "$CLAUDE_PROJECT_DIR/f" com a variavel no principal segue 2' 2 'echo x > "$CLAUDE_PROJECT_DIR/f"'
g573a '#573 A: false && CLAUDE_PROJECT_DIR=<fora>; echo x > "$CLAUDE_PROJECT_DIR/f" segue 2' 2 'false && CLAUDE_PROJECT_DIR=__FORA__; echo x > "$CLAUDE_PROJECT_DIR/f"'
if [ -n "$CPD_573_SET" ]; then export CLAUDE_PROJECT_DIR="$CPD_573"; else unset CLAUDE_PROJECT_DIR; fi
unset NAO_DEFINIDA
g573a '#573 A: echo x > "$NAO_DEFINIDA/f" segue 2' 2 'echo x > "$NAO_DEFINIDA/f"'
# Vizinhos legitimos: variavel como argumento (fora da rede de destino) e caminho literal.
# #580 (D2): o alvo do `touch` comeca com variavel e passa a barrar, como o destino de `>`.
g573a '#573 A: vizinho D=<scratchpad>; touch "$D/f" barra (#580 D2)' 2 'D=__SCR__; touch "$D/f"'
g573a '#573 A: vizinho echo x > "<scratchpad>/f" literal passa' 0 'echo x > "__SCR__/f"'

echo
echo "== #573 D4: mensagem da rede =="
# Bloqueio da rede com o cwd num worktree diz o que barrou, e nao chama o worktree de
# "diretorio de trabalho principal" (#289). Confere exit 2, um trecho que TEM de sair no stderr
# e, opcional, um trecho que NAO pode sair.
gate_stderr() { # nome, json, trecho que tem de sair, [trecho que nao pode sair]
  local nome="$1" json="$2" tem="$3" naotem="${4-}"
  if [ -z "$json" ]; then falhou=$((falhou+1)); echo "  FALHA $nome: payload vazio"; return; fi
  local saida got
  saida=$(printf '%s' "$json" | node "$GATE" 2>&1); got=$?
  if [ "$got" = 2 ] && printf '%s' "$saida" | grep -qF -- "$tem" && { [ -z "$naotem" ] || ! printf '%s' "$saida" | grep -qF -- "$naotem"; }; then
    ok=$((ok+1)); echo "  ok   $nome (exit 2, stderr conferido)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava exit 2 com '$tem'${naotem:+ e sem '$naotem'}, veio exit $got"; echo "$saida" | sed 's/^/         /' | head -8; fi
}
unset NAO_DEFINIDA
gate_stderr '#573 D4: bloqueio da rede com cwd em worktree nao diz diretorio de trabalho principal' \
  "$(b 'echo x > "$NAO_DEFINIDA/f"' "$WN")" '$NAO_DEFINIDA/f' 'diretorio de trabalho principal'
gate_stderr '#573 D4: echo x > "$NAO_DEFINIDA/f" sugere caminho literal ou a ferramenta Write' \
  "$(b 'echo x > "$NAO_DEFINIDA/f"' "$WN")" 'ferramenta Write' 'diretorio de trabalho principal'
gate_stderr '#573 D4: cd -P; echo "$(pwd)" nomeia cd sem destino com execucao indireta' \
  "$(b 'cd -P; echo "$(pwd)"' "$WN")" 'execucao indireta' 'diretorio de trabalho principal'
gate_stderr '#573 D4: P=<principal>; echo x > $P/f nomeia o caminho do principal' \
  "$(b "$(printf '%s' 'P=__R__; echo x > $P/f' | s573)" "$WN")" "cita caminho do checkout principal: $R" 'diretorio de trabalho principal'
gate_stderr '#573 D4: bloqueio da rede manda o subagente parar e nao nomeia a escotilha' \
  "$(b 'echo x > "$NAO_DEFINIDA/f"' "$WN")" 'PARE e reporte isto para a janela principal' 'RAINFOREST_GATE_OFF'
gate_stderr '#573 D4: cd - com execucao indireta manda trocar pelo caminho absoluto' \
  "$(b 'cd - >/dev/null; echo "$(pwd)"' "$WN")" 'troque o `cd -` pelo caminho' 'diretorio de trabalho principal'
# A saida do `cd -` so aparece quando ele e a causa: com outra causa na linha (`cd` sozinho,
# HOME redefinido, `~`), trocar o `cd -` nao destrava, e a mensagem e a geral (revisao 4, achado 1).
gate_stderr '#573 D4: cd; cd -; echo $(date) nao culpa o cd -' \
  "$(b 'cd; cd - >/dev/null; echo $(date)' "$WN")" 'redefine a casa' 'troque o `cd -`'
gate_stderr '#573 D4: HOME=<principal>; cd -; echo $(date) nao culpa o cd -' \
  "$(b "$(printf '%s' 'HOME=__R__; cd -; echo $(date)' | s573)" "$WN")" 'redefine a casa' 'troque o `cd -`'
gate_stderr '#573 D4: cd -; echo ~ $(date) nao culpa o cd -' \
  "$(b 'cd - ; echo ~ $(date)' "$WN")" 'redefine a casa' 'troque o `cd -`'
# 5a revisao: `cd "-"` e `cd -` com aspas tambem recebem a saida; a medida da causa nao pode
# custar o quadrado dos `cd -` (1600 deles com `$(` levavam ~40 s); e o caminho vazio achado no
# destino (`FileSystem::`) barra como na base.
gate_stderr '#573 D4: cd "-"; echo $(date) nomeia o cd -' \
  "$(b 'cd "-"; echo $(date)' "$WN")" 'troque o `cd -` pelo caminho' 'diretorio de trabalho principal'
CDH1600=$(node -e 'process.stdout.write("cd -; ".repeat(1600) + "echo $(date)")')
gate_rapido '#573 D4: 1600 cd - com $( barra em menos de 2 s' 2 "$(b "$CDH1600" "$WN")"
g573 '#573 rev5: cd ../../..; echo x <>FileSystem:: segue 2' 2 'cd ../../..; echo x <>FileSystem::'
g573 '#573 rev5: cd ../../..; echo x >&FileSystem:: segue 2' 2 'cd ../../..; echo x >&FileSystem::'
g573 '#573 rev5: cd ../../..; echo x 3>FileSystem:: segue 2' 2 'cd ../../..; echo x 3>FileSystem::'
gate_stderr '#573 D4: subagente com cwd no principal continua com a mensagem do principal' \
  "$(b 'echo x > f' "$R")" 'Este e o diretorio de trabalho principal'

echo
echo "== #580 D1: destino de redirecionamento com expansao no inicio =="
# Destino que COMECA com `$NOME`, `${...}`, `$(` ou crase barra em todo ramo da rede (lista com
# `||`/`&&`, pipeline com escritor, linha com `$(`), sem julgar o valor. Expansao depois de um
# prefixo literal nao conta. Cwd = worktree linkado ($WN), payload de subagente, e
# CLAUDE_PROJECT_DIR no principal, como no incidente.
CPD_580="${CLAUDE_PROJECT_DIR-}"; CPD_580_SET="${CLAUDE_PROJECT_DIR+1}"
export CLAUDE_PROJECT_DIR="$R"
g580() { gate "$1" "$2" "$(b "$3" "$WN")"; }
g580 'echo x > "$CLAUDE_PROJECT_DIR/f" barra' 2 'echo x > "$CLAUDE_PROJECT_DIR/f"'
g580 'D=$(dirname "$PWD")/../..; echo x > "$D/f" barra' 2 'D=$(dirname "$PWD")/../..; echo x > "$D/f"'
g580 'true | true; echo x > "$CLAUDE_PROJECT_DIR/f" barra' 2 'true | true; echo x > "$CLAUDE_PROJECT_DIR/f"'
g580 'true || true; echo x > "$CLAUDE_PROJECT_DIR/f" barra' 2 'true || true; echo x > "$CLAUDE_PROJECT_DIR/f"'
g580 'echo "$(date)" > "$CLAUDE_PROJECT_DIR/f" barra' 2 'echo "$(date)" > "$CLAUDE_PROJECT_DIR/f"'
g580 'echo x > "${CLAUDE_PROJECT_DIR}/f" barra' 2 'echo x > "${CLAUDE_PROJECT_DIR}/f"'
g580 'echo x >> "$(git rev-parse --show-toplevel)/../../f" barra' 2 'echo x >> "$(git rev-parse --show-toplevel)/../../f"'
g580 'echo x > `pwd`/f barra' 2 'echo x > `pwd`/f'
g580 'ls | tee x >/dev/null; echo x 2> "$D/f" barra' 2 'ls | tee x >/dev/null; echo x 2> "$D/f"'
g580 'cd /tmp; echo x > "$D/f" barra' 2 'cd /tmp; echo x > "$D/f"'
# Vizinhos: expansao depois de prefixo literal, descarte, duplicacao de descritor e texto citado.
g580 'echo x > out-$(date).json passa' 0 'echo x > out-$(date).json'
g580 'echo x > /dev/null passa' 0 'echo x > /dev/null'
g580 'echo x 2>&1 passa' 0 'echo x 2>&1'
g580 "git commit -m \"\$(printf 'echo x > \"\$X/f\"')\" passa" 0 "$(cat <<'EOC'
git commit -m "$(printf 'echo x > "$X/f"')"
EOC
)"
g580 "grep -rn 'echo x > \"\$X\"' docs/ passa" 0 "$(cat <<'EOC'
grep -rn 'echo x > "$X"' docs/
EOC
)"
gate_stderr '#580 D1: true || true; echo x > "$CLAUDE_PROJECT_DIR/f" da a saida do caminho literal' \
  "$(b 'true || true; echo x > "$CLAUDE_PROJECT_DIR/f"' "$WN")" 'escreva o caminho literal' 'diretorio de trabalho principal'
gate_stderr '#580 D1: echo "$(date)" > "$CLAUDE_PROJECT_DIR/f" da a saida da ferramenta Write' \
  "$(b 'echo "$(date)" > "$CLAUDE_PROJECT_DIR/f"' "$WN")" 'ferramenta Write' 'diretorio de trabalho principal'

echo
echo "== #580 D1: alvo de escritor com expansao no inicio =="
# Alvo de `touch`, `cp`, `mv`, `tee`, `mkdir`, `rm`, `ln`, `install`, `sed -i` e `of=` do `dd` que
# COMECA com expansao barra, inclusive por wrapper, dentro de substituicao e de `bash -c`. Origem,
# script do `sed`, comando fora da lista, texto citado e corpo de heredoc nao contam.
# __FORA__ e __WN__ sao trocados pelo s573.
g580e() { gate "$1" "$2" "$(b "$(printf '%s' "$3" | s573)" "$WN")"; }
g580e 'touch "$CLAUDE_PROJECT_DIR/f" barra' 2 'touch "$CLAUDE_PROJECT_DIR/f"'
g580e 'cp a.txt "$CLAUDE_PROJECT_DIR/f" barra' 2 'cp a.txt "$CLAUDE_PROJECT_DIR/f"'
g580e 'D=<fora>; touch "$D/f" barra' 2 'D=__FORA__; touch "$D/f"'
g580e 'D=<fora>; cp a.txt "$D/f" barra' 2 'D=__FORA__; cp a.txt "$D/f"'
g580e 'mv a.txt "$X/f" barra' 2 'mv a.txt "$X/f"'
g580e 'echo x | tee -a "$X/f" barra' 2 'echo x | tee -a "$X/f"'
g580e 'mkdir -p "$X/d" barra' 2 'mkdir -p "$X/d"'
g580e 'rm -rf "$X/d" barra' 2 'rm -rf "$X/d"'
g580e 'ln -s a.txt "$X/l" barra' 2 'ln -s a.txt "$X/l"'
g580e 'install -D a.txt "$X/f" barra' 2 'install -D a.txt "$X/f"'
g580e "sed -i 's/a/b/' \"\$X/f\" barra" 2 "$(cat <<'EOC'
sed -i 's/a/b/' "$X/f"
EOC
)"
g580e 'dd if=a.txt of="$X/f" barra' 2 'dd if=a.txt of="$X/f"'
g580e 'cp -t "$X" a.txt barra' 2 'cp -t "$X" a.txt'
g580e 'cp --target-directory="$X" a.txt barra' 2 'cp --target-directory="$X" a.txt'
g580e 'touch -- "$X/f" barra' 2 'touch -- "$X/f"'
g580e 'env FOO=1 touch "$X/f" barra' 2 'env FOO=1 touch "$X/f"'
g580e '"touch" "$X/f" barra' 2 '"touch" "$X/f"'
g580e 'touch "$(git rev-parse --show-toplevel)/../../f" barra' 2 'touch "$(git rev-parse --show-toplevel)/../../f"'
g580e 'echo "$(touch "$X/f")" barra' 2 'echo "$(touch "$X/f")"'
g580e "bash -c 'touch \"\$X/f\"' barra" 2 "$(cat <<'EOC'
bash -c 'touch "$X/f"'
EOC
)"
# Vizinhos que passam.
g580e 'touch "<W>/f" (literal) passa' 0 'touch "__WN__/f"'
g580e 'cp a.txt sub/f passa' 0 'cp a.txt sub/f'
g580e 'touch out-$(date).json passa' 0 'touch out-$(date).json'
g580e 'touch ./dist/$NOME.js passa' 0 'touch ./dist/$NOME.js'
g580e 'cp "$SRC/a.txt" b.txt (so a origem e variavel) passa' 0 'cp "$SRC/a.txt" b.txt'
g580e 'sed -i "s/$X/y/" f.txt (variavel so no script) passa' 0 'sed -i "s/$X/y/" f.txt'
g580e 'sed "s/a/b/" "$X/f" (sem -i) passa' 0 'sed "s/a/b/" "$X/f"'
g580e 'node x.cjs "$X/f" passa' 0 'node x.cjs "$X/f"'
g580e "grep -rn 'touch \"\$X/f\"' docs/ passa" 0 "$(cat <<'EOC'
grep -rn 'touch "$X/f"' docs/
EOC
)"
g580e "echo 'cp a \"\$X/f\"' passa" 0 "$(cat <<'EOC'
echo 'cp a "$X/f"'
EOC
)"
g580e "git commit -m \"\$(printf 'touch \"\$X/f\"')\" passa" 0 "$(cat <<'EOC'
git commit -m "$(printf 'touch "$X/f"')"
EOC
)"
g580e 'git commit -F msg.txt depois de heredoc com rm -rf "$X" no corpo passa' 0 "$(cat <<'EOC'
cat <<'EOF' > msg.txt
rm -rf "$X"
EOF
git commit -F msg.txt
EOC
)"
# #724 (zerar-issues-17): o mv na continuacao da linha que abre o heredoc e comando.
g580e '#724 mv na continuacao da linha do heredoc barra' 2 "$(printf '%s\n' "cat <<'A' \\" '> msg.txt; mv a.txt "$X/f"' 'x' 'A')"
gate_stderr '#580 D1: D=<fora>; touch "$D/f" nomeia o comando, o alvo e a saida' \
  "$(b "$(printf '%s' 'D=__FORA__; touch "$D/f"' | s573)" "$WN")" 'Alvo de touch comeca com variavel ou substituicao: $D/f' 'diretorio de trabalho principal'
gate_stderr '#580 D1: cp a.txt "$CLAUDE_PROJECT_DIR/f" da a saida da ferramenta Write' \
  "$(b 'cp a.txt "$CLAUDE_PROJECT_DIR/f"' "$WN")" 'ferramenta Write' 'diretorio de trabalho principal'
# Revisao 1: continuacao de linha (`\` + quebra) antes do alvo, agrupamento `( )`/`{ }`, origem
# do `mv`, `-t` colado ou combinado. Contrabarras pares nao continuam a linha e seguem lidas.
g580e 'touch \<quebra>"$CLAUDE_PROJECT_DIR/f" barra' 2 $'touch \\\n"$CLAUDE_PROJECT_DIR/f"'
g580e 'cp -r \<quebra> "$SRC" \<quebra> "$DEST" barra' 2 $'cp -r \\\n  "$SRC" \\\n  "$DEST"'
g580e 'cp -r a "$DEST" \<quebra> barra' 2 $'cp -r a "$DEST" \\\n  '
g580e 'mkdir -p \<quebra> "$OUT" barra' 2 $'mkdir -p \\\n  "$OUT"'
g580e 'echo x > \<quebra>"$X/f" barra' 2 $'echo x > \\\n"$X/f"'
g580e 'echo x >\<quebra>"$X/f" barra' 2 $'echo x >\\\n"$X/f"'
g580e 'ls \\<quebra>rm -rf "$X" (contrabarras pares) barra' 2 $'ls \\\\\nrm -rf "$X"'
g580e '(touch "$X/f") barra' 2 '(touch "$X/f")'
g580e '( touch "$X/f" ) & barra' 2 '( touch "$X/f" ) &'
g580e '{ touch "$X/f"; } barra' 2 '{ touch "$X/f"; }'
g580e 'if true; then { touch "$X/f"; }; fi barra' 2 'if true; then { touch "$X/f"; }; fi'
g580e 'mv "$X/a.txt" b (origem do mv) barra' 2 'mv "$X/a.txt" b'
g580e 'cp -t"$X" a.txt barra' 2 'cp -t"$X" a.txt'
g580e 'cp -vt "$X" a.txt barra' 2 'cp -vt "$X" a.txt'
g580e 'cp -r \<quebra> a.txt \<quebra> b.txt passa' 0 $'cp -r \\\n  a.txt \\\n  b.txt'
g580e '( cp a.txt b.txt ) passa' 0 '( cp a.txt b.txt )'
g580e 'mv a.txt b.txt passa' 0 'mv a.txt b.txt'
g580e 'cp -v a.txt b.txt passa' 0 'cp -v a.txt b.txt'

echo
echo "== #582: subagente em worktree linkado =="
# Argumento de comando que nao esta na lista de escritores da D1 nao e julgado: o `--raiz
# "$(git rev-parse --show-toplevel)"` e a forma que o briefing do `executar` manda usar. Cwd no
# worktree linkado ($WN), CLAUDE_PROJECT_DIR no principal. Caminho do principal citado, ou script
# do principal rodado por caminho absoluto, segue barrado.
# O comando vai entre aspas na mesma linha, nao em heredoc: `python` no inicio da linha e lido
# como chamada pela varredura de scripts/testa-dependencias-de-bateria.sh.
g580e "python3 -c \"open('a/b.py')\" passa" 0 "python3 -c \"open('a/b.py')\""
g580e "python3 -c \"import ast;ast.parse(open('a/b.py', encoding='utf-8').read())\" passa" 0 \
  "python3 -c \"import ast;ast.parse(open('a/b.py', encoding='utf-8').read())\""
g580e 'node x.cjs --raiz "$(git rev-parse --show-toplevel)" passa' 0 'node x.cjs --raiz "$(git rev-parse --show-toplevel)"'
g580e 'node x.cjs --raiz "<principal>" barra' 2 'node x.cjs --raiz "__R__"'
g580e 'node <principal>/scripts/x.cjs barra' 2 'node __R__/scripts/x.cjs'
if [ -n "$CPD_580_SET" ]; then export CLAUDE_PROJECT_DIR="$CPD_580"; else unset CLAUDE_PROJECT_DIR; fi

echo
echo "== #583: comando dinamico com cwd no worktree =="
# `source`, `.` e `eval` seguem barrados (o gate nao le o script), mas com o cwd no worktree a
# mensagem nomeia o comando dinamico e nao diz "diretorio de trabalho principal". Com o cwd no
# principal, a mensagem do principal continua.
g583() { gate_stderr "$1" "$(b "$2" "$WN")" 'Comando dinamico' 'diretorio de trabalho principal'; }
g583 '. ./x.sh nao diz diretorio principal' '. ./x.sh'
g583 'source ./x.sh nao diz diretorio principal' 'source ./x.sh'
# Montado em duas linhas pelo mesmo motivo: `&& python` numa linha so e lido como chamada.
CMD_583='source .venv/bin/activate &&'
CMD_583="$CMD_583 python -m pytest -q"
g583 'source do venv seguido de pytest nao diz diretorio principal' "$CMD_583"
g583 'eval "$(ssh-agent)" nao diz diretorio principal' 'eval "$(ssh-agent)"'
g583 'cd - && source ./x.sh nao diz diretorio principal' 'cd - && source ./x.sh'
gate_stderr '#583: source ./x.sh com cwd no principal continua dizendo diretorio principal' \
  "$(b 'source ./x.sh' "$R")" 'Este e o diretorio de trabalho principal'

echo
echo "== #573 D5: causa do cd - na mensagem =="
# A mensagem do `cd -` nomeia so o construto que esta na linha; os vereditos nao mudam.
gate_stderr 'cd -; export FOO=1; ls nomeia export e nao bash -c' "$(b 'cd -; export FOO=1; ls' "$WN")" 'export' 'bash -c'
gate_stderr 'cd -; export FOO=1; ls nao nomeia $(' "$(b 'cd -; export FOO=1; ls' "$WN")" 'export' '$('
gate_stderr 'cd -; echo "$(pwd)" nomeia $( e nao export' "$(b 'cd -; echo "$(pwd)"' "$WN")" '$(' 'export'
gate_stderr 'cd - && bash -c "echo x > f" nomeia bash -c' "$(b 'cd - && bash -c "echo x > f"' "$WN")" 'bash -c' 'diretorio de trabalho principal'
gate_stderr 'cd -; eval x nomeia eval' "$(b 'cd -; eval x' "$WN")" 'eval' 'diretorio de trabalho principal'
# Camada de git: a linha com `cd -` ganha a saida do `cd -`; sem ele, ou com ele so dentro da
# mensagem, nao.
gate_stderr 'cd - && git commit -m "$(date)" cita o cd -' "$(b 'cd - && git commit -m "$(date)"' "$WN")" 'troque o `cd -`'
gate_stderr 'cd - && git commit -m "$(date)" nomeia git commit' "$(b 'cd - && git commit -m "$(date)"' "$WN")" 'git commit'
gate_stderr 'cd "$D" && git commit -m x nao cita o cd -' "$(b 'cd "$D" && git commit -m x' "$WN")" 'git commit' 'troque o `cd -`'
gate_stderr 'cd "$D" && git commit -m "cd - e outras" nao cita o cd - da mensagem' "$(b 'cd "$D" && git commit -m "cd - e outras"' "$WN")" 'git commit' 'troque o `cd -`'
gate 'git commit -m "cd - e outras" (cd - so na mensagem) passa' 0 "$(b 'git commit -m "cd - e outras"' "$WN")"
# Revisao 1: o corpo de heredoc tambem e dado.
gate_stderr 'cd "$D" && git commit com heredoc que cita cd - nao cita o cd - do corpo' "$(b "$(cat <<'EOC'
cd "$D" && git commit -m "$(cat <<'EOF'
feat: troca o cd - por caminho absoluto
EOF
)"
EOC
)" "$WN")" 'git commit' 'troque o `cd -`'
gate 'cd <W> && git commit -m "$(date)" com caminho literal passa' 0 "$(b "cd $WN && git commit -m \"\$(date)\"" "$WN")"

echo "== git sem resposta e pasta chamada worktrees (#671) =="
WTS="$RAIZ/worktrees/proj"; git init -q "$WTS"; mkdir -p "$WTS/sub" "$WT/sub" "$R/sub"
gate "checkout principal sob pasta worktrees, a partir de subpasta, barra" 2 "$(j Write file_path "$WTS/sub/f.txt" "$WTS/sub")"
gate "subpasta de worktree linkado passa" 0 "$(j Write file_path "$WT/sub/f.txt" "$WT/sub")"
gate "pasta administrativa do worktree linkado barra" 2 "$(j Write file_path "$R/.git/worktrees/wt/info/exclude" "$WT")"
CURTO="$(cygpath -d "$R/sub" 2>/dev/null || true)"
case "$CURTO" in
  *~*) gate "checkout principal por nome curto, subpasta, barra" 2 "$(j Write file_path "$CURTO/f.txt" "$CURTO")" ;;
  *) echo "  (pulado: volume sem nome curto 8.3)" ;;
esac
gate_sem_git "git sem resposta no checkout principal barra subagente" 2 "$(j Write file_path "$R/f.txt")" "git não respondeu num repositório"
gate_sem_git "git sem resposta em worktree linkado passa" 0 "$(j Write file_path "$WT/f.txt" "$WT")"
if node -e 'process.exit(require(process.argv[1]).acharGitAcima(process.argv[2]) ? 1 : 0)' "$(cygpath -m "$SRC/hooks/lib/caminho-real.cjs" 2>/dev/null || printf '%s' "$SRC/hooks/lib/caminho-real.cjs")" "$FORA"; then
  gate_sem_git "git sem resposta fora de repositorio passa" 0 "$(j Write file_path "$FORA/f.txt" "$FORA")"
else
  echo "  (pulado: a pasta temporaria esta dentro de um repositorio)"
fi
SMO="$RAIZ/sm-origem"; R2="$RAIZ/com-sm"; W2="$RAIZ/com-sm-wt"
gcf() { git -c user.email=t@t -c user.name=t -c commit.gpgsign=false -c protocol.file.allow=always "$@"; }
git init -q "$SMO"; echo s > "$SMO/s.txt"; gcf -C "$SMO" add .; gcf -C "$SMO" commit -qm s
git init -q "$R2"; echo r > "$R2/r.txt"; gcf -C "$R2" add .; gcf -C "$R2" submodule --quiet add "$SMO" sm; gcf -C "$R2" commit -qm r
gcf -C "$R2" worktree add -q -b com-sm "$W2" >/dev/null 2>&1; gcf -C "$W2" submodule --quiet update --init >/dev/null 2>&1
gate "submodulo dentro de worktree linkado passa" 0 "$(j Write file_path "$W2/sm/n.txt" "$W2")"
gate "submodulo no checkout principal barra" 2 "$(j Write file_path "$R2/sm/n.txt" "$R2")"
gate "cwd inexistente dentro de repositorio nao vira git quebrado" 0 "$(b "$G13 echo x" "$R/nao-existe")"

echo "== #743: cd/pushd com opcao =="
gate "743-wt1: subagente, cd -P <principal> && touch f barra" 2 "$(b "cd -P $R && touch f" "$WT")"
gate "743-wt2: subagente, cd -L -- <principal> && touch f barra" 2 "$(b "cd -L -- $R && touch f" "$WT")"
gate "743-wt3: subagente, pushd -- <principal> && touch f barra" 2 "$(b "pushd -- $R && touch f" "$WT")"
# Incerto barra o git; escrita generica depois de cd incerto passa, como `cd $V && touch f` (anterior).
gate "743-wt4: subagente, cd -@ <principal> && git commit (incerto) barra" 2 "$(b "cd -@ $R && git commit -m x" "$WT")"
gate "743-wt5: controle, cd -P <worktree> && touch f passa" 0 "$(b "cd -P $WT && touch f" "$WT")"
gate "743-wt6: PowerShell, cd -L <principal>; New-Item f barra" 2 "$(bp "cd -L $R; New-Item f" "$WT")"

echo
echo "== #746: cd em pipeline ou em segundo plano nao move o shell =="
gate "746-wt1: subagente no principal, cd <worktree> & git commit barra (o commit roda no principal)" 2 "$(b "cd $WT & git commit -m x" "$R")"
gate "746-wt2: subagente no principal, cd <worktree> && true & git commit barra" 2 "$(b "cd $WT && true & git commit -m x" "$R")"
gate "746-wt3: subagente no principal, cd <worktree> | cat; git commit barra" 2 "$(b "cd $WT | cat; git commit -m x" "$R")"
gate "746-wt4: subagente no principal, cd <worktree> & echo x > f barra (camada de escrita)" 2 "$(b "cd $WT & echo x > f" "$R")"
gate "746-wt5: controle, subagente no principal, cd <worktree>; git commit passa" 0 "$(b "cd $WT; git commit -m x" "$R")"
gate "746-wt6: controle PowerShell, cd <worktree> | Out-Null; git commit passa (o pipeline move)" 0 "$(bp "cd $WT | Out-Null; git commit -m x" "$R")"
gate "746-wt7: subagente no worktree, cd <principal> | cat; touch f segue barrado (citacao do principal)" 2 "$(b "cd $R | cat; touch f" "$WT")"
gate "746-wt8: PowerShell no principal, if (\$true) { 1 }; & \$g commit barra (call operator, revisor volta 2)" 2 "$(bp '$g="git"; if ($true) { 1 }; & $g commit -m x' "$R")"
gate "746-wt9: subagente no worktree, echo x >| <principal>/f barra (>| e escrita)" 2 "$(b "echo x >| $R/f" "$WT")"
gate "746-wt10: controle, subagente no principal, cd <worktree> >| /dev/null; git commit passa (>| nao e pipeline)" 0 "$(b "cd $WT >| /dev/null; git commit -m x" "$R")"
gate "746-wt11: PowerShell no principal, if (\$true) { 1 } & \$g commit barra (call operator com so espaco, volta 3)" 2 "$(bp '$g="git"; if ($true) { 1 } & $g commit -m x' "$R")"
gate_win "746-wt12: subagente no worktree, cd <principal>\\ ; touch f barra (barra dupla move, 4a volta)" 2 "$(b "cd $R\\\\ ; touch f" "$WT")"

echo "== casa do usuario e opcao curta colada (Linux) =="
# Em Linux o checkout mora sob a casa, e o caminho nao tem letra de unidade que o denuncie.
case "${R,,}" in "${CASA,,}"/*) RC="${R:${#CASA}}"; WC="${WT:${#CASA}}"
  gate "casa: cd ~/<principal> && touch f, do worktree, BARRA" 2 "$(b "cd ~$RC && touch f" "$WT")"
  gate "casa: cd \$HOME/<principal> && touch f, do worktree, BARRA" 2 "$(b "cd \$HOME$RC && touch f" "$WT")"
  gate "casa: cd \$USERPROFILE/<principal> && touch f, do worktree, BARRA" 2 "$(b "cd \$USERPROFILE$RC && touch f" "$WT")"
  gate "casa: PowerShell, cd \$env:USERPROFILE/<principal>; New-Item f, do worktree, BARRA" 2 "$(bp "cd \$env:USERPROFILE$RC; New-Item f" "$WT")"
  gate "casa: PowerShell, sl \$home/<principal>; New-Item f, do worktree, BARRA" 2 "$(bp "sl \$home$RC; New-Item f" "$WT")"
  gate "casa: pushd ~/<principal> && touch f, do worktree, BARRA" 2 "$(b "pushd ~$RC && touch f" "$WT")"
  gate "casa: cd ~/<principal> && git commit, do worktree, BARRA" 2 "$(b "cd ~$RC && git commit -m x" "$WT")"
  gate "casa: cd ~/<principal> && cat a.txt, do worktree, PASSA" 0 "$(b "cd ~$RC && cat a.txt" "$WT")"
  gate "casa: cd ~/<worktree> && touch f, do worktree, PASSA" 0 "$(b "cd ~$WC && touch f" "$WT")"
  # A aspa que cobre so um pedaco do destino sai antes de o shell usar o caminho.
  gate "casa: cd \"\$HOME\"/<principal> && touch f, do worktree, BARRA" 2 "$(b "cd \"\$HOME\"$RC && touch f" "$WT")"
  gate "casa: cd ~/\"<principal>\" && touch f, do worktree, BARRA" 2 "$(b "cd ~/\"${RC#/}\" && touch f" "$WT")"
  # Depois do cd que sai da casa por destino que nao se resolve, o cwd da casa nao vale mais.
  gate "casa: cd ~/<principal> && git log; cd \$WT && npm test, do worktree, PASSA" 0 "$(b "cd ~$RC && git log -1; cd \$WT && npm test" "$WT")"
  gate "casa: cd ~/<principal> && git log && cd - && touch f, do worktree, PASSA" 0 "$(b "cd ~$RC && git log -1 && cd - && touch f" "$WT")"
  gate "casa: cd ~/<principal> && git log && cd \"\$OLDPWD\" && touch f, do worktree, PASSA" 0 "$(b "cd ~$RC && git log -1 && cd \"\$OLDPWD\" && touch f" "$WT")"
  gate "casa: cd ~/<worktree>; cd <principal>; rm f, do worktree, BARRA" 2 "$(b "cd ~$WC; cd $R; rm f" "$WT")"
  gate "casa: cd ~/<principal>; cd -; cd ~/<principal>; touch f, do worktree, BARRA" 2 "$(b "cd ~$RC; cd -; cd ~$RC; touch f" "$WT")"
  # O git depois de cd incerto barra, como no 743-wt4: a casa nao abre excecao.
  gate "casa: cd ~/<worktree> && git commit, do worktree, BARRA (incerto)" 2 "$(b "cd ~$WC && git commit -m x" "$WT")";;
  *) falhou=$((falhou+1)); echo "  FALHA casa: a caixa de areia nao fica sob a casa ($CASA)";; esac
gate "colada: tar -xf x.tar -C<principal>, do worktree, BARRA" 2 "$(b "tar -xf x.tar -C$R" "$WT")"
gate "colada: sort a -o<principal>/f, do worktree, BARRA" 2 "$(b "sort a -o$R/f" "$WT")"
gate "colada: cp a -t<principal>, do worktree, BARRA" 2 "$(b "cp a -t$R" "$WT")"
gate "colada: cp -rt<principal> a, do worktree, BARRA" 2 "$(b "cp -rt$R a" "$WT")"
gate "colada: curl -o<principal>/f http://x, do worktree, BARRA" 2 "$(b "curl -o$R/f http://x" "$WT")"
# O cd para a casa que falha, ou que roda num subshell, deixa o shell no worktree: o relativo conta dali.
gate "casa: cd ~/a/b/nope; rm ../principal/f, do worktree, BARRA" 2 "$(b 'cd ~/a/b/nope; rm ../principal/f' "$WT")"
gate "casa: cd ~/a/b/nope; echo x > ../principal/f, do worktree, BARRA" 2 "$(b 'cd ~/a/b/nope; echo x > ../principal/f' "$WT")"
gate "casa: cd ~/a/b | cat; rm ../principal/f, do worktree, BARRA" 2 "$(b 'cd ~/a/b | cat; rm ../principal/f' "$WT")"
gate "casa: cd ~/a/b/nope; rm ./f, do worktree, PASSA" 0 "$(b 'cd ~/a/b/nope; rm ./f' "$WT")"
gate "colada: tar -xf x.tar -C../principal, do worktree, BARRA" 2 "$(b 'tar -xf x.tar -C../principal' "$WT")"
gate "colada: sort a -o../principal/f, do worktree, BARRA" 2 "$(b 'sort a -o../principal/f' "$WT")"
gate "colada: cp -t../principal a, do worktree, BARRA" 2 "$(b 'cp -t../principal a' "$WT")"
gate "colada: tar -xf x.tar -Csub/../../principal, do worktree, BARRA" 2 "$(b 'tar -xf x.tar -Csub/../../principal' "$WT")"
gate "colada: gcc -Isub/../inc a.c -o a, do worktree, PASSA" 0 "$(b 'gcc -Isub/../inc a.c -o a' "$WT")"
gate "abreviada: cp --target=<principal> a, do worktree, BARRA" 2 "$(b "cp --target=$R a" "$WT")"
gate "abreviada: cp --t <principal> a, do worktree, BARRA" 2 "$(b "cp --t $R a" "$WT")"
gate "abreviada: cp --target=<worktree> a, do worktree, PASSA" 0 "$(b "cp --target=$WT a" "$WT")"
gate "colada: cp -t<worktree> a, do worktree, PASSA" 0 "$(b "cp -t$WT a" "$WT")"
gate "colada: tar -xf x.tar -C<worktree>, do worktree, PASSA" 0 "$(b "tar -xf x.tar -C$WT" "$WT")"
gate "colada: gcc -I/usr/include a.c -o a, do worktree, PASSA" 0 "$(b "gcc -I/usr/include a.c -o a" "$WT")"
gate "colada: cp /etc/hosts ., do worktree, PASSA" 0 "$(b "cp /etc/hosts ." "$WT")"

echo "== #877: o rastro das pastas por onde o shell passou =="
gate "(#877) cd <principal>; cd /nao/existe; rm f, BARRA" 2 "$(b 'cd '"$R"'; cd /nao/existe; rm f' "$WT")"
gate "(#877) cd <principal>; cd ~/nao-existe-877; rm f, BARRA" 2 "$(b 'cd '"$R"'; cd ~/nao-existe-877; rm f' "$WT")"
gate "(#877) cd <principal>; cd \$SUB; rm f, BARRA" 2 "$(b 'cd '"$R"'; cd $SUB; rm f' "$WT")"
gate "(#877) cd <principal> && cd \$SUB && rm f, BARRA" 2 "$(b 'cd '"$R"' && cd $SUB && rm f' "$WT")"
gate "(#877) cd <principal> && cd \$PWD && touch f, BARRA" 2 "$(b 'cd '"$R"' && cd "$PWD" && touch f' "$WT")"
gate "(#877) cd <principal> && cd - && cd - && touch f, BARRA" 2 "$(b 'cd '"$R"' && cd - && cd - && touch f' "$WT")"
gate "(#877) cd <principal>; pushd \$X; popd; touch f, BARRA" 2 "$(b 'cd '"$R"'; pushd $X; popd; touch f' "$WT")"
gate "(#877) cd <principal> (linha) cd /nao/existe (linha) rm f, BARRA" 2 "$(b 'cd '"$R"'
cd /nao/existe
rm f' "$WT")"
gate "(#877) cd <principal>; cd /nao/existe && ls; rm f, BARRA" 2 "$(b 'cd '"$R"'; cd /nao/existe && ls; rm f' "$WT")"
gate "(#877) cd <principal>; cd /nao/existe || rm f, segue BARRANDO" 2 "$(b 'cd '"$R"'; cd /nao/existe || rm f' "$WT")"
gate "(#877) cd <principal>; cd /nao/existe; npm test, BARRA" 2 "$(b 'cd '"$R"'; cd /nao/existe; npm test' "$WT")"
gate "(#877) cd <principal>; cd /nao/existe; echo x > f, BARRA" 2 "$(b 'cd '"$R"'; cd /nao/existe; echo x > f' "$WT")"
gate "(#877) cd <principal>; cd <worktree> | cat; rm f, segue BARRANDO" 2 "$(b 'cd '"$R"'; cd '"$WT"' | cat; rm f' "$WT")"
gate "(#877) cd <principal>; cd <worktree> & rm f, BARRA" 2 "$(b 'cd '"$R"'; cd '"$WT"' & rm f' "$WT")"
gate "(#877) cd <principal>; (cd <worktree>; ls); rm f, BARRA" 2 "$(b 'cd '"$R"'; (cd '"$WT"'; ls); rm f' "$WT")"
gate "(#877) (cd <principal>; cd /nao; rm f), segue BARRANDO" 2 "$(b '(cd '"$R"'; cd /nao; rm f)' "$WT")"
gate "(#877) cd <principal>; cd <worktree>; cd \$OLDPWD; rm f, BARRA" 2 "$(b 'cd '"$R"'; cd '"$WT"'; cd "$OLDPWD"; rm f' "$WT")"
gate "(#877) cd <principal>; cd \$SUB; cp /x/a b, segue BARRANDO" 2 "$(b 'cd '"$R"'; cd $SUB; cp /x/a b' "$WT")"
gate "(#877) cd <principal>; ls x && cd <worktree>; rm f, BARRA" 2 "$(b 'cd '"$R"'; ls x && cd '"$WT"'; rm f' "$WT")"
gate "(#877) cd <principal>; ls x || cd <worktree>; rm f, segue BARRANDO" 2 "$(b 'cd '"$R"'; ls x || cd '"$WT"'; rm f' "$WT")"
gate "(#877) cd <principal>; ls x && cd <worktree> || rm f, segue BARRANDO" 2 "$(b 'cd '"$R"'; ls x && cd '"$WT"' || rm f' "$WT")"
gate "(#877) pushd <principal>; pushd <worktree>; popd; popd -n; rm f, BARRA" 2 "$(b 'pushd '"$R"'; pushd '"$WT"'; popd; popd -n; rm f' "$WT")"
gate "(#877) cd <principal>; ls x && cd <worktree> && rm f, PASSA" 0 "$(b 'cd '"$R"'; ls x && cd '"$WT"' && rm f' "$WT")"
gate "(#877) cd <principal>; ls x && cd <worktree>; npm test, PASSA" 0 "$(b 'cd '"$R"'; ls x && cd '"$WT"'; npm test' "$WT")"
gate "(#877) ls x && cd sub; touch f, PASSA" 0 "$(b 'ls x && cd sub; touch f' "$WT")"
gate "(#877) cd <principal> && git log -1; (cd <worktree> && npm test), PASSA" 0 "$(b 'cd '"$R"' && git log -1; (cd '"$WT"' && npm test)' "$WT")"
gate "(#877) cd <principal> && git log -1; { cd <worktree> && touch f; }, PASSA" 0 "$(b 'cd '"$R"' && git log -1; { cd '"$WT"' && touch f; }' "$WT")"
gate "(#877) cd <principal> && git log -1; (cd <worktree> && ls); cd <worktree> && touch f, PASSA" 0 "$(b 'cd '"$R"' && git log -1; (cd '"$WT"' && ls); cd '"$WT"' && touch f' "$WT")"
gate "(#877) cd <principal>; { cd <worktree>; ls; } | cat; rm f, segue BARRANDO" 2 "$(b 'cd '"$R"'; { cd '"$WT"'; ls; } | cat; rm f' "$WT")"
gate "(#877) cd <principal>; { cd <worktree>; ls; } & rm f, BARRA" 2 "$(b 'cd '"$R"'; { cd '"$WT"'; ls; } & rm f' "$WT")"
gate "(#877) {cd <worktree> não é grupo, BARRA" 2 "$(b 'cd '"$R"'; ls x && cd '"$WT"'; {cd '"$WT"'; rm f' "$WT")"
gate "(#877) grupo em várias linhas num pipe, segue BARRANDO" 2 "$(b 'cd '"$R"'; {
cd '"$WT"'
ls
} | cat
rm f' "$WT")"
gate "(#877) grupo em várias linhas em segundo plano, BARRA" 2 "$(b 'cd '"$R"'; {
cd '"$WT"'
ls
} & rm f' "$WT")"
gate "(#877) grupo depois de then em segundo plano, segue BARRANDO" 2 "$(b 'cd '"$R"'; if true; then { cd '"$WT"'; ls; } & fi; rm f' "$WT")"
gate "(#877) cd <principal>; pushd -n <worktree>; rm f, BARRA" 2 "$(b 'cd '"$R"'; pushd -n '"$WT"'; rm f' "$WT")"
gate "(#877) cd <principal>; case que não casa com cd <worktree>; rm f, BARRA" 2 "$(b 'cd '"$R"'; case x in y) cd '"$WT"';; esac; rm f' "$WT")"
gate "(#877) cd <principal>; if com cd <worktree>; rm f, segue BARRANDO" 2 "$(b 'cd '"$R"'; if false; then ls; cd '"$WT"'; fi; rm f' "$WT")"
gate "(#877) parêntese em corpo de heredoc que é dado, BARRA" 2 "$(b 'cd '"$R"'; (cat <<'"'E'"'
)
E
cd '"$WT"'); rm f' "$WT")"
gate "(#877) cd <principal> && git log -1; grupo em várias linhas com cd <worktree>, PASSA" 0 "$(b 'cd '"$R"' && git log -1; {
cd '"$WT"'
touch f
}' "$WT")"
gate "(#877) if com cd sub dentro do worktree; touch f, PASSA" 0 "$(b 'if [ -d sub ]; then cd sub; fi; touch f' "$WT")"
gate "(#877) if com cd <principal> num ramo e cd <worktree> no outro; rm f, BARRA" 2 "$(b 'if true; then ls; cd '"$R"'; else ls; cd '"$WT"'; fi; rm f' "$WT")"
gate "(#877) case com cd <principal> num ramo e cd <worktree> no outro; rm f, BARRA" 2 "$(b 'case x in x) ls; cd '"$R"';; y) ls; cd '"$WT"';; esac; rm f' "$WT")"
gate "(#877) pushd <principal>; pushd <worktree>; popd +2; popd; rm f, segue BARRANDO" 2 "$(b 'pushd '"$R"'; pushd '"$WT"'; popd +2; popd; rm f' "$WT")"
gate "(#877) cd <principal> && git log -1; time (cd <worktree> && npm test), PASSA" 0 "$(b 'cd '"$R"' && git log -1; time (cd '"$WT"' && npm test)' "$WT")"
gate "(#877) cd <principal> && git log -1; if ! (cd <worktree> && npm test); then echo falhou; fi, PASSA" 0 "$(b 'cd '"$R"' && git log -1; if ! (cd '"$WT"' && npm test); then echo falhou; fi' "$WT")"
gate "(#877) cd <principal> && git log -1; until (cd <worktree> && test -f a.txt); do sleep 1; done, PASSA" 0 "$(b 'cd '"$R"' && git log -1; until (cd '"$WT"' && test -f a.txt); do sleep 1; done' "$WT")"
gate "(#877) cd <principal> && git log -1; f() { cd <worktree> && touch f; }; f, PASSA" 0 "$(b 'cd '"$R"' && git log -1; f() { cd '"$WT"' && touch f; }; f' "$WT")"
gate "(#877) cd <principal> && git log -1; t() { (cd <worktree> && npm test); }; t, PASSA" 0 "$(b 'cd '"$R"' && git log -1; t() { (cd '"$WT"' && npm test); }; t' "$WT")"
gate "(#877) cd <principal> && git log -1; t() (cd <worktree> && npm test); t, PASSA" 0 "$(b 'cd '"$R"' && git log -1; t() (cd '"$WT"' && npm test); t' "$WT")"
gate "(#877) cd <principal> && git log -1; case a in a) cd <worktree> && touch f ;; esac, PASSA" 0 "$(b 'cd '"$R"' && git log -1; case a in a) cd '"$WT"' && touch f ;; esac' "$WT")"
gate "(#877) cd <principal> && git log -1; case a in (a) cd <worktree> && npm test ;; *) echo nao ;; esac, PASSA" 0 "$(b 'cd '"$R"' && git log -1; case a in (a) cd '"$WT"' && npm test ;; *) echo nao ;; esac' "$WT")"
gate "(#877) cd <principal> && git log -1; f() { (linha) cd <worktree> (linha) } (linha) f (linha) touch g, PASSA" 0 "$(b 'cd '"$R"' && git log -1; f() {
cd '"$WT"'
}
f
touch g' "$WT")"
gate "(#877) cd <principal>; f() { cd <worktree>; }; rm f, BARRA" 2 "$(b 'cd '"$R"'; f() { cd '"$WT"'; }; rm f' "$WT")"
gate "(#877) cd <principal>; f() (cd <worktree>); f; rm f, BARRA" 2 "$(b 'cd '"$R"'; f() (cd '"$WT"'); f; rm f' "$WT")"
gate "(#877) cd <principal>; time (cd <worktree>; ls); rm f, BARRA" 2 "$(b 'cd '"$R"'; time (cd '"$WT"'; ls); rm f' "$WT")"
gate "(#877) cd <principal>; case x in a) cd <worktree>;; b) rm f;; esac, BARRA" 2 "$(b 'cd '"$R"'; case x in a) cd '"$WT"';; b) rm f;; esac' "$WT")"
gate "(#877) case x in a|b) cd <principal>;; esac; rm f, segue BARRANDO" 2 "$(b 'case x in a|b) cd '"$R"';; esac; rm f' "$WT")"
gate "(#877) (cd <principal>; case x in a) ls;; esac; rm f), segue BARRANDO" 2 "$(b '(cd '"$R"'; case x in a) ls;; esac; rm f)' "$WT")"
gate "(#877) cd <principal>; pushd <worktree>; popd +0; rm f, BARRA" 2 "$(b 'cd '"$R"'; pushd '"$WT"'; popd +0; rm f' "$WT")"
gate "(#877) pushd <principal>; popd +1; rm f, segue BARRANDO" 2 "$(b 'pushd '"$R"'; popd +1; rm f' "$WT")"
gate "(#877) pushd <principal>; popd -0; rm f, segue BARRANDO" 2 "$(b 'pushd '"$R"'; popd -0; rm f' "$WT")"
gate "(#877) cd <principal>; (cd <worktree>; ls) & rm f, BARRA" 2 "$(b 'cd '"$R"'; (cd '"$WT"'; ls) & rm f' "$WT")"
gate "(#877) cd <principal>; ls | { cd <worktree>; cat; }; rm f, segue BARRANDO" 2 "$(b 'cd '"$R"'; ls | { cd '"$WT"'; cat; }; rm f' "$WT")"
gate "(#877) cd <principal>; (cd <worktree>) && rm f, BARRA" 2 "$(b 'cd '"$R"'; (cd '"$WT"') && rm f' "$WT")"
gate "(#877) (cd <principal>; rm f), segue BARRANDO" 2 "$(b '(cd '"$R"'; rm f)' "$WT")"
gate "(#877) cd - no corpo de heredoc que é dado, PASSA" 0 "$(b 'cd '"$R"' && git log -1; cd '"$WT"'; cat > n.md <<'"'EOF'"'
cd -
texto
EOF
touch g' "$WT")"
gate "(#877) cd <principal>/.claude/worktrees/x; rm f, PASSA" 0 "$(b 'cd '"$R"'/.claude/worktrees/x; rm f' "$WT")"
gate "(#877) cd <principal> && git log -1 && cd - && touch f, PASSA" 0 "$(b 'cd '"$R"' && git log -1 && cd - && touch f' "$WT")"
gate "(#877) cd <principal> && git log -1; cd \$WT && npm test, PASSA" 0 "$(b 'cd '"$R"' && git log -1; cd "$WT" && npm test' "$WT")"
gate "(#877) cd <principal> && git log -1; cd <worktree>; touch f, PASSA" 0 "$(b 'cd '"$R"' && git log -1; cd '"$WT"'; touch f' "$WT")"
gate "(#877) cd /nao/existe; touch f, PASSA" 0 "$(b 'cd /nao/existe; touch f' "$WT")"
gate "(#877) cd \$SUB; touch f, PASSA" 0 "$(b 'cd $SUB; touch f' "$WT")"
gate "(#877) mkdir -p novo && cd novo && touch f, PASSA" 0 "$(b 'mkdir -p novo && cd novo && touch f' "$WT")"
gate "(#877) cd <principal>; cd \$SUB; ls, PASSA" 0 "$(b 'cd '"$R"'; cd $SUB; ls' "$WT")"
gate "(#877) cd <principal>; cd /nao/existe; git log -1, PASSA" 0 "$(b 'cd '"$R"'; cd /nao/existe; git log -1' "$WT")"
gate "(#877) pushd <principal>; git log -1; popd; touch f, PASSA" 0 "$(b 'pushd '"$R"'; git log -1; popd; touch f' "$WT")"
gate "(#877) cd <principal> && git log -1 && cd \$OLDPWD && touch f, PASSA" 0 "$(b 'cd '"$R"' && git log -1 && cd "$OLDPWD" && touch f' "$WT")"
gate "(#877) cd <principal>; cd \$SUB; echo x > <worktree>/f, PASSA" 0 "$(b 'cd '"$R"'; cd $SUB; echo x > '"$WT"'/f' "$WT")"
IN877="$R/.claude/worktrees/y"; git -C "$R" worktree add -q -b a877y "$IN877" >/dev/null 2>&1; mkdir -p "$IN877/sub"
gate "(#877) worktree dentro do principal: mkdir -p novo; cd novo; touch a; cd ..; touch b, PASSA" 0 "$(b 'mkdir -p novo; cd novo; touch a; cd ..; touch b' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p novo && cd novo && touch a; cd .. && touch b, PASSA" 0 "$(b 'mkdir -p novo && cd novo && touch a; cd .. && touch b' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p a/b; cd a/b; touch f; cd ../..; touch g, PASSA" 0 "$(b 'mkdir -p a/b; cd a/b; touch f; cd ../..; touch g' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p a; cd a; mkdir b; cd b; cd ../..; touch g, PASSA" 0 "$(b 'mkdir -p a; cd a; mkdir b; cd b; cd ../..; touch g' "$IN877")"
gate "(#877) worktree dentro do principal: D=sub; cd \$D; touch a; cd ..; touch b, PASSA" 0 "$(b 'D=sub; cd "$D"; touch a; cd ..; touch b' "$IN877")"
gate "(#877) worktree dentro do principal: cd sub # (x) (linha) touch a (linha) cd .. (linha) touch b, PASSA" 0 "$(b 'cd sub # (x)
touch a
cd ..
touch b' "$IN877")"
gate "(#877) worktree dentro do principal: cd ..; touch g, segue BARRANDO" 2 "$(b 'cd ..; touch g' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p build; cd build; node -e 1 > ../build.log 2>&1, PASSA" 0 "$(b 'mkdir -p build; cd build; node -e "1" > ../build.log 2>&1' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p out && cd out; echo ok > ../s.txt, PASSA" 0 "$(b 'mkdir -p out && cd out; echo ok > ../s.txt' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p out; cd out || exit 1; echo ok >> ../s.txt, PASSA" 0 "$(b 'mkdir -p out; cd out || exit 1; echo ok >> "../s.txt"' "$IN877")"
gate "(#877) worktree dentro do principal: set -e; mkdir -p a/b; cd a/b; echo ok > ../../s.txt, PASSA" 0 "$(b 'set -e; mkdir -p a/b; cd a/b; echo ok > ../../s.txt' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir novo; cd novo; touch ../b, PASSA" 0 "$(b 'mkdir novo; cd novo; touch ../b' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p d; cd d; rm -f ../a.txt, PASSA" 0 "$(b 'mkdir -p d; cd d; rm -f ../a.txt' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p d; cd d; echo x | tee ../t.txt, PASSA" 0 "$(b 'mkdir -p d; cd d; echo x | tee ../t.txt' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p d; cd d; sed -i s/x/y/ ../a.txt, PASSA" 0 "$(b 'mkdir -p d; cd d; sed -i s/x/y/ ../a.txt' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p d; cd d; echo ok > ../../s.txt, segue BARRANDO" 2 "$(b 'mkdir -p d; cd d; echo ok > ../../s.txt' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p a/b; cd a/b; touch ../../../g, segue BARRANDO" 2 "$(b 'mkdir -p a/b; cd a/b; touch ../../../g' "$IN877")"
gate "(#877) worktree dentro do principal: cd \$D; echo ok > ../../../s.txt, segue BARRANDO" 2 "$(b 'cd "$D"; echo ok > ../../../s.txt' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p <wt>/build; cd <wt>/build; echo ok > ../b.log, PASSA" 0 "$(b 'mkdir -p '"$IN877"'/build; cd '"$IN877"'/build; echo ok > ../b.log' "$IN877")"
gate "(#877) worktree dentro do principal: set -e; mkdir -p <wt>/build; cd <wt>/build; echo ok > ../b.log 2>&1, entre aspas, PASSA" 0 "$(b 'set -e; mkdir -p "'"$IN877"'/build"; cd "'"$IN877"'/build"; echo ok > ../b.log 2>&1' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p <wt>/build; cd <wt>/build; cd ..; touch y, PASSA" 0 "$(b 'mkdir -p '"$IN877"'/build; cd '"$IN877"'/build; cd ..; touch y' "$IN877")"
gate "(#877) worktree dentro do principal: PowerShell: mkdir <wt>/n2; cd <wt>/n2; Set-Content ../s.txt ok, PASSA" 0 "$(bp 'mkdir '"$IN877"'/n2; cd '"$IN877"'/n2; Set-Content ../s.txt ok' "$IN877")"
gate "(#877) worktree dentro do principal: mkdir -p <wt>/build; cd <wt>/build; echo ok > ../../b.log, segue BARRANDO" 2 "$(b 'mkdir -p '"$IN877"'/build; cd '"$IN877"'/build; echo ok > ../../b.log' "$IN877")"
git -C "$R" worktree remove --force "$IN877" >/dev/null 2>&1; git -C "$R" branch -q -D a877y
gate "(#877) cd <principal> && git log -1; cd <worktree> # volta (worktree) (linha) touch f, PASSA" 0 "$(b 'cd '"$R"' && git log -1; cd '"$WT"' # volta (worktree)
touch f' "$WT")"
gate "(#877) cd <principal> && git log -1; if ! cd <worktree>; then exit 1; fi; touch f, PASSA" 0 "$(b 'cd '"$R"' && git log -1; if ! cd '"$WT"'; then exit 1; fi; touch f' "$WT")"
gate "(#877) cd <principal> && git log -1; if [ -d <worktree> ] && cd <worktree>; then touch f; fi, PASSA" 0 "$(b 'cd '"$R"' && git log -1; if [ -d '"$WT"' ] && cd '"$WT"'; then touch f; fi' "$WT")"
gate "(#877) cd <principal> && git log -1; if ls nao && cd <worktree>; then :; fi; touch g, BARRA" 2 "$(b 'cd '"$R"' && git log -1; if ls nao && cd '"$WT"'; then :; fi; touch g' "$WT")"
gate "(#877) cd <principal> && git log -1; if ls nao && cd <worktree>; then :; else touch g; fi, BARRA" 2 "$(b 'cd '"$R"' && git log -1; if ls nao && cd '"$WT"'; then :; else touch g; fi' "$WT")"
gate "(#877) cd <principal> && git log -1; until ls nao && cd <worktree>; do touch g; done, BARRA" 2 "$(b 'cd '"$R"' && git log -1; until ls nao && cd '"$WT"'; do touch g; done' "$WT")"
gate "(#877) cd <principal>; ls # ) (linha) touch g, BARRA" 2 "$(b 'cd '"$R"'; ls # )
touch g' "$WT")"
echo "== #867: cp -t, /c/, redirecionamento e comentario de bloco no PowerShell =="
F867="$FORA/a.txt"
gate "(#867) controle: cp <fora> <principal>/b.txt segue BARRANDO" 2 "$(b "cp $F867 $R/b.txt" "$R")"
if [ "$NO_WINDOWS" = 1 ]; then
  RU867="$(msys "$R")"; WU867="$(msys "$R/.claude/worktrees/x")"
  git -C "$R" worktree add -q -b a867x "$R/.claude/worktrees/x" >/dev/null 2>&1
  gate "(#867) cp /c/<principal>/a.txt /c/<principal>/b.txt BARRA" 2 "$(b "cp $RU867/a.txt $RU867/b.txt" "$R")"
  gate "(#867) echo x > /c/<principal>/b.txt BARRA" 2 "$(b "echo x > $RU867/b.txt" "$R")"
  gate "(#867) sed -i /c/<principal>/b.txt BARRA" 2 "$(b "sed -i s/x/y/ $RU867/b.txt" "$R")"
  gate "(#867) echo x > /c/<proprio worktree>/f PASSA" 0 "$(b "echo x > $WU867/f" "$R/.claude/worktrees/x")"
  git -C "$R" worktree remove --force "$R/.claude/worktrees/x" >/dev/null 2>&1; git -C "$R" branch -q -D a867x
else
  echo "  so-windows (#867) /c/: a forma MSYS so existe no Windows"
fi
for op867 in "-t " "-t" "-vt " "--target-directory=" "--target-directory " "--t=" "--targ "; do
  gate "(#867) cp ${op867}<principal> <fora>/a.txt BARRA" 2 "$(b "cp $op867$R $F867" "$R")"
done
gate "(#867) mv -t <principal> <fora>/a.txt BARRA" 2 "$(b "mv -t $R $F867" "$R")"
gate "(#867) find -exec cp -t <principal> {} + BARRA" 2 "$(b "find . -exec cp -t $R {} +" "$FORA")"
gate "(#867) find -exec env A=1 cp -t <principal> {} + BARRA" 2 "$(b "find . -exec env A=1 cp -t $R {} +" "$FORA")"
gate "(#867) cp + -t <principal>, com arquivo chamado +, segue BARRANDO" 2 "$(b "cp + -t $R" "$FORA")"
gate "(#867) &> <fora>/log cp -t <principal> segue BARRANDO" 2 "$(b "cp $F867 &> $FORA/log -t $R" "$FORA")"
gate "(#867) cp < <fora>/a.txt -t <principal> segue BARRANDO" 2 "$(b "cp $F867 < $F867 -t $R" "$FORA")"
gate "(#867) echo x >\"<principal>/b.txt\" BARRA" 2 "$(b "echo x >\"$R/b.txt\"" "$FORA")"
gate "(#867) echo \">x\", texto no principal, PASSA" 0 "$(b "echo \">x\"" "$R")"
gate "(#867) find -exec cp {} <fora> ; -newer x -type f PASSA" 0 "$(b "find . -exec cp {} $FORA \\; -newer x -type f" "$FORA")"
gate "(#867) cp -t <worktree> <fora>/a.txt PASSA" 0 "$(b "cp -t $WT $F867" "$WT")"
gate "(#867) cp -t <fora> <principal>/a.txt, do principal, mantem o exit da base" 2 "$(b "cp -t $FORA $R/a.txt" "$R")"
gate "(#867) rg cp --type js, leitura no principal, PASSA" 0 "$(b "rg cp --type js" "$R")"
gate "(#867) PowerShell: cp a <principal>/b.txt > <fora>/log BARRA" 2 "$(bp "cp $F867 $R/b.txt > $FORA/log.txt" "$R")"
for op867 in "2> " "*> " ">> "; do
  gate "(#867) PowerShell: cp a <principal>/b.txt ${op867}<fora>/log BARRA" 2 "$(bp "cp $F867 $R/b.txt $op867$FORA/log.txt" "$R")"
done
for op867 in ">" "3>>"; do
  gate "(#867) PowerShell: cp a <principal>/b.txt ${op867}<fora>/log segue BARRANDO" 2 "$(bp "cp $F867 $R/b.txt $op867$FORA/log.txt" "$R")"
done
gate "(#867) PowerShell: cp a <principal>/b.txt 2>&1 segue BARRANDO" 2 "$(bp "cp $F867 $R/b.txt 2>&1" "$R")"
gate "(#867) PowerShell: cp a <fora>/b *> <principal>/log segue BARRANDO" 2 "$(bp "cp $F867 $FORA/b.txt *> $R/log.txt" "$R")"
gate "(#867) PowerShell: cp <principal>/a <wt>/b > <wt>/log, do worktree, mantem o exit da base" 0 "$(bp "cp $R/a.txt $WT/b.txt > $WT/log.txt" "$WT")"
gate "(#867) PowerShell: <# nota #> Get-Content, no principal, PASSA" 0 "$(bp "<# nota #> Get-Content $R/b.txt" "$R")"
gate "(#867) PowerShell: <# nota #> Get-Content do principal, do worktree, PASSA" 0 "$(bp "<# nota #> Get-Content $R/b.txt" "$WT")"
gate "(#867) PowerShell: Set-Content <##> <principal>/f segue BARRANDO" 2 "$(bp "Set-Content <##> $R/f x" "$R")"
gate "(#867) PowerShell: <# em comentario de linha nao esconde a escrita" 2 "$(bp "# <#
Set-Content $R/f x #>" "$R")"
gate "(#867) PowerShell: <# entre aspas nao esconde a escrita" 2 "$(bp "Write-Output '<#'; Set-Content $R/f x; Write-Output '#>'" "$R")"
gate "(#867) PowerShell: <# colado em palavra nao e comentario" 2 "$(bp "Write-Output a<#; Set-Content $R/f x #>" "$R")"
gate "(#867) PowerShell: Get-Help cp -Detailed PASSA" 0 "$(bp "Get-Help cp -Detailed" "$R")"
gate "(#867) PowerShell: Get-Alias cp -ErrorAction SilentlyContinue PASSA" 0 "$(bp "Get-Alias cp -ErrorAction SilentlyContinue" "$R")"

echo "== #867, segunda volta: -t com t no valor, redirecionamento com destino entre aspas, -t fora do inicio =="
gate "(#867) P1 cp -tout/sub <fora>/a.txt, do principal, BARRA" 2 "$(b "cp -tout/sub $FORA/a.txt" "$R")"
gate "(#867) P1 mv -tdist/ <fora>/a.txt, do principal, BARRA" 2 "$(b "mv -tdist/ $FORA/a.txt" "$R")"
gate "(#867) P1 cp -Stbak <fora>/a <fora>/b, sufixo, PASSA" 0 "$(b "cp -Stbak $FORA/a.txt $FORA/b.txt" "$R")"
gate "(#867) P1 cp -tout/sub <fora>/a.txt, do worktree, PASSA" 0 "$(b "cp -tout/sub $FORA/a.txt" "$WT")"
gate "(#867) P2 cp a <principal>/b >\"<fora>/log\" BARRA" 2 "$(bp "cp $FORA/a.txt $R/b.txt >\"$FORA/log.txt\"" "$FORA")"
gate "(#867) P2 cp a <principal>/b 2>'<fora>/log' BARRA" 2 "$(bp "cp $FORA/a.txt $R/b.txt 2>'$FORA/log.txt'" "$FORA")"
gate "(#867) P2 cp a <fora>/b >\"<principal>/log\" BARRA" 2 "$(bp "cp $FORA/a.txt $FORA/b.txt >\"$R/log.txt\"" "$FORA")"
gate "(#867) P2 cp a <fora>/b *>'<principal>/log' BARRA" 2 "$(bp "cp $FORA/a.txt $FORA/b.txt *>'$R/log.txt'" "$FORA")"
gate "(#867) P2 cp a <fora>/b >\"log\", do principal, segue BARRANDO" 2 "$(bp "cp $FORA/a.txt $FORA/b.txt >\"log.txt\"" "$R")"
gate "(#867) P3 > log cp -t <principal> BARRA" 2 "$(b "> $FORA/log.txt cp -t $R $FORA/a.txt" "$FORA")"
gate "(#867) P3 2> log mv -t <principal> BARRA" 2 "$(b "2> $FORA/log.txt mv -t $R $FORA/a.txt" "$FORA")"
gate "(#867) P3 find -exec cp -t <principal> BARRA" 2 "$(b "find . -exec cp -t $R {} +" "$FORA")"
gate "(#867) P3 find -execdir mv -t <principal> BARRA" 2 "$(b "find . -execdir mv -t $R {} +" "$FORA")"
gate "(#867) P3 find -exec cp -t <worktree>, do worktree, PASSA" 0 "$(b "find . -exec cp -t $WT {} +" "$WT")"
gate "(#867) P3 rg cp --type js, do principal, PASSA" 0 "$(b "rg cp --type js" "$R")"
gate "(#867) codex exec --yolo > <fora>/log.txt, BARRA" 2 "$(b 'codex exec --yolo > '"$FORA"'/log.txt' "$R")"
gate "(#867) PowerShell: codex exec --yolo > <fora>/log.txt, BARRA" 2 "$(bp 'codex exec --yolo > '"$FORA"'/log.txt' "$R")"
gate "(#867) codex exec --yolo ><fora>/log.txt, destino entre aspas, segue BARRANDO" 2 "$(b 'codex exec --yolo >"'"$FORA"'/log.txt"' "$R")"
gate "(#867) claude -p oi &><fora>/log.txt, destino entre aspas, segue BARRANDO" 2 "$(b 'claude -p oi &>"'"$FORA"'/log.txt"' "$R")"
gate "(#867) PowerShell: codex exec --yolo *> <fora>/log.txt, segue BARRANDO" 2 "$(bp 'codex exec --yolo *> '"$FORA"'/log.txt' "$R")"
gate "(#867) npm ci > <fora>/log.txt, PASSA" 0 "$(b 'npm ci > '"$FORA"'/log.txt' "$R")"
gate "(#867) eval \$X > out.txt, PASSA" 0 "$(b 'eval "$X" > out.txt' "$WT")"
gate "(#867) codex exec --yolo > out.txt, PASSA" 0 "$(b 'codex exec --yolo > out.txt' "$WT")"
gate "(#867) cd \$X; codex exec --yolo ><fora>/log, segue BARRANDO" 2 "$(b 'cd "$X"; codex exec --yolo >"'"$FORA"'/log"' "$WT")"
gate "(#867) cd \$(git rev-parse --git-common-dir)/..; codex exec --yolo ><fora>/log, segue BARRANDO" 2 "$(b 'cd "$(git rev-parse --git-common-dir)/.."; codex exec --yolo >"'"$FORA"'/log"' "$WT")"
gate "(#867) cd \$X && claude -p oi &><fora>/log, segue BARRANDO" 2 "$(b 'cd "$X" && claude -p oi &>"'"$FORA"'/log"' "$WT")"
gate "(#867) cd \$X; codex exec --yolo; find . -exec cp -t <fora> {} +, segue BARRANDO" 2 "$(b 'cd "$X"; codex exec --yolo; find . -exec cp -t '"$FORA"' {} +' "$WT")"
gate "(#867) cd \$X; codex exec --yolo; mv --target-directory=<fora> a.txt, segue BARRANDO" 2 "$(b 'cd "$X"; codex exec --yolo; mv --target-directory='"$FORA"' a.txt' "$WT")"
gate "(#867) PowerShell: cd \$X; codex exec --yolo *> <fora>/log, segue BARRANDO" 2 "$(bp 'cd $X; codex exec --yolo *> '"$FORA"'/log' "$WT")"
CITA867="$(for i in $(seq 1 60); do echo "echo passo$i >>\"log.txt\""; done)"
T867=$SECONDS
gate "(#867) sessenta redirecionamentos com destino entre aspas, no worktree, PASSA" 0 "$(b "$CITA867" "$WT")"
[ $((SECONDS - T867)) -lt 8 ] && { ok=$((ok+1)); echo "ok   (#867) sessenta redirecionamentos em menos de 8 s"; } || { falhou=$((falhou+1)); echo "FALHA (#867) sessenta redirecionamentos levaram $((SECONDS - T867)) s"; }
echo "-- #860: a pasta do git vem dos argumentos globais dele"
gate "(#860) commit -C HEAD no worktree PASSA" 0 "$(b "git commit -C HEAD" "$WT")"
gate "(#860) commit -C HEAD no principal BARRA" 2 "$(b "git commit -C HEAD" "$R")"
gate "(#860) mensagem que cita -C <worktree>, no principal, BARRA" 2 "$(b "git commit -m 'x -C $WT y'" "$R")"
gate "(#860) -C .. a partir de uma pasta do worktree PASSA" 0 "$(b "mkdir -p sub && cd sub && git -C .. commit -m x" "$WT")"

echo "-- #902: o fim de http:// nao e unidade do Windows"
gate "(#902) heredoc com http://localhost e cifrao, no worktree, PASSA" 0 "$(b "$(printf '%s\n' "cat > a.ts <<'EOF'" "const u = 'http://localhost\$'" EOF)" "$WT")"
gate "(#902) node -e com http:// e expansao, no worktree, PASSA" 0 "$(b "$(cat <<'EOC'
node -e 'console.log(/^[.\x27]+$/.test(1), "http://"+1)'
EOC
)" "$WT")"
gate "(#902) curl -d com https://host e variavel, no worktree, PASSA" 0 "$(b 'curl -d @a https://cliente.x.test/$ID > out.json' "$WT")"
case "$R" in [A-Za-z]:/*)
  R902="$(printf '%s' "$R" | sed 's,:/,://,')"
  gate "(#902) touch com barra dobrada na unidade do principal BARRA" 2 "$(b "touch $R902/f" "$WT")"
  gate "(#902) opcao colada com barra dobrada no principal BARRA" 2 "$(b "tar -xf x.tar -C$R902" "$WT")"
  gate "(#902) opcao colada de varias letras BARRA" 2 "$(b "tar -xfC$R902" "$WT")"
  gate "(#902) dd of= com barra dobrada no principal BARRA" 2 "$(b "dd if=a of=$R902/f" "$WT")"
  gate "(#902) comando w do sed com barra dobrada BARRA" 2 "$(b "sed -n 'w$R902/f' a" "$WT")"
  gate "(#902) opcoes do s antes do w do sed BARRA" 2 "$(b "sed 's|a|b|gw$R902/f' a" "$WT")"
  gate "(#902) caminho do principal depois de uma URL BARRA" 2 "$(b "foo http://x $R/f" "$WT")"
  gate "(#902) caminho do principal dentro de file:/// BARRA" 2 "$(b "foo file:///$R/f" "$WT")";;
esac

echo "== resultado: $ok ok, $falhou falha(s) =="
[ "$falhou" = 0 ]
