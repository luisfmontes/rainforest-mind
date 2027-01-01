#!/bin/bash
# rainforest-gate: dados-de-exemplo
# Bateria do gate-publicacao-destino.cjs. Monta repo e worktree git de verdade e
# alimenta o hook com payloads reais de PreToolUse, conferindo exit code.
# Uso: bash hooks/testa-gate-publicacao-destino.sh
#
# O que esta bateria precisa provar:
#   1. arquivo versionado + conteúdo com telefone/JID → barrado (exit 2)
#   2. arquivo gitignorado + mesmo conteúdo → passa (exit 0)
#   3. fora de repo git → passa (exit 0)
#   4. conteúdo limpo em arquivo versionado → passa (exit 0)
#   5. escape (RAINFOREST_GATE_OFF=1) → passa mesmo com conteúdo sujo (exit 0)
#   6. progress.jsonl versionado recebendo JID → barrado (exit 2)
#   7. marcador "rainforest-gate: dados-de-exemplo" dispensa conferência (exit 0)
#   8. sem marcador, conteúdo sujo é barrado — marcador não vaza para vizinhos (exit 2)
#   9. .rainforest-gate-off no checkout principal libera o gate rodando de um
#      worktree linkado do mesmo repo (Issue #265)
#  10. mensagem de bloqueio cita setup.cjs --desligar gate-publicacao antes das
#      saídas de emergência (Issue #268)
#  11. marcador só conta nas 5 primeiras linhas do arquivo — marcador na
#      linha 6 não dispensa a conferência (Issue #293)

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GATE="$SRC/hooks/gate-publicacao-destino.cjs"
RAIZ_POSIX="$(mktemp -d)"
RAIZ="$(cygpath -m "$RAIZ_POSIX" 2>/dev/null || printf '%s' "$RAIZ_POSIX")"
trap 'rm -rf "$RAIZ_POSIX"' EXIT
echo "(caixa de areia: $RAIZ)"

ok=0; falhou=0
gate() { # nome, exit esperado, json
  local nome="$1" esp="$2" json="$3"
  local saida; saida=$(printf '%s' "$json" | node "$GATE" 2>&1); local got=$?
  if [ "$got" = "$esp" ]; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava $esp, veio $got"; echo "$saida" | sed 's/^/         /' | head -10; fi
}

# Prepara repo com git
R="$RAIZ/principal"
git init -q "$R"; git -C "$R" config user.email t@t; git -C "$R" config user.name t
git -C "$R" config commit.gpgsign false
echo "v1" > "$R/a.txt"; git -C "$R" add a.txt; git -C "$R" commit -qm base

# Prepare diretórios para testes fora de repo
FORA="$RAIZ/sem-git"; mkdir -p "$FORA"

# Payload montado por `node` com os valores chegando em `argv`, nunca por printf.
# Em 2026-08-25 os casos do marcador ficaram VERDES com a guarda desligada: o
# printf com aspas triplamente escapadas entregava JSON invalido, o `JSON.parse`
# do hook caia no catch e saia 0 — o exit esperado, pelo motivo errado. Valor em
# argv nao tem nivel de escape para errar.
pay() { # tool, file_path, conteudo(content|new_string), [old_string]
  node -e 'const [t,fp,c,o]=process.argv.slice(1);const ti=t==="Write"?{file_path:fp,content:c}:{file_path:fp,old_string:o||"x",new_string:c};console.log(JSON.stringify({cwd:process.env.PAY_CWD||"",hook_event_name:"PreToolUse",tool_name:t,tool_input:ti}))' "$1" "$2" "$3" "${4:-}"
}

esc() { printf '%s' "$1" | sed 's|\\|/|g'; }

# Helpers de Write/Edit em cima do `pay` (node), nunca de `jq`. Issue #158:
# ate 2026-09-02 estes dois montavam o JSON com `jq -Rs`, e numa maquina sem jq
# o payload saia VAZIO — o gate recebia entrada vazia e saia 0 em todos os oito
# casos. Os quatro que esperavam 0 ficavam "ok" sem ter exercido nada. A regra
# do CONTRIBUTING (Node e a unica dependencia) vale para o caminho de teste.
write() { # arquivo, conteudo, [cwd]
  local arquivo="$1" conteudo="$2" cwd="${3:-$(esc "$R")}"
  PAY_CWD="$cwd" pay Write "$(esc "$arquivo")" "$conteudo"$'
'
}
edit() { # arquivo, novo, [cwd]
  local arquivo="$1" novo="$2" cwd="${3:-$(esc "$R")}"
  PAY_CWD="$cwd" pay Edit "$(esc "$arquivo")" "$novo"$'
' "old"
}

editComOld() { # arquivo, old, novo, [cwd]
  local arquivo="$1" old="$2" novo="$3" cwd="${4:-$(esc "$R")}"
  node -e 'const [fp,o,n]=process.argv.slice(1);const ti={file_path:fp,old_string:o,new_string:n};console.log(JSON.stringify({cwd:process.env.PAY_CWD||"",hook_event_name:"PreToolUse",tool_name:"Edit",tool_input:ti}))' "$(esc "$arquivo")" "$old" "$novo"
}

payMulti() { # edits: fp1, o1, n1, fp2, o2, n2, ...
  node -e 'const argv=process.argv.slice(1);const edits=[];for(let i=0;i<argv.length;i+=3){edits.push({file_path:argv[i],old_string:argv[i+1],new_string:argv[i+2]})}console.log(JSON.stringify({cwd:process.env.PAY_CWD||"",hook_event_name:"PreToolUse",tool_name:"MultiEdit",tool_input:{edits}}))' "$@"
}

echo "== Preparação: dados sensíveis para testes =="
JID_REAL="5500900000001@s.whatsapp.net"
TEL_REAL="(00) 90000-0001"
EMAIL_REAL="teste@example.com"
CONTEUDO_LIMPO="arquivo normal sem dados sensíveis"

echo "  JID: $JID_REAL"
echo "  Tel: $TEL_REAL"
echo "  Email: $EMAIL_REAL"

echo
echo "== CASO 1: arquivo versionado + conteúdo com JID → barrado (exit 2) =="
git -C "$R" add -A 2>/dev/null || true
gate "Write em arquivo versionado com JID" 2 "$(write "$R/test-jid.txt" "contato: $JID_REAL")"

echo
echo "== CASO 2: arquivo gitignorado + conteúdo com JID → passa (exit 0) =="
mkdir -p "$R/.gitignore.d"
printf '%s\n' '*.ignored' >> "$R/.gitignore"
git -C "$R" add -A; git -C "$R" commit -qm "add gitignore" || true
gate "Write em arquivo gitignorado com JID" 0 "$(write "$R/test.ignored" "contato: $JID_REAL")"

echo
echo "== CASO 3: fora de repo git → passa (exit 0) =="
gate "Write fora de repo com JID" 0 "$(write "$FORA/arquivo.txt" "contato: $JID_REAL" "$(esc "$FORA")")"

echo
echo "== CASO 4: conteúdo limpo em arquivo versionado → passa (exit 0) =="
gate "Write em versionado com conteúdo limpo" 0 "$(write "$R/limpo.txt" "$CONTEUDO_LIMPO")"

echo
echo "== CASO 5: escape RAINFOREST_GATE_OFF=1 → passa mesmo com conteúdo sujo (exit 0) =="
saida=$(printf '%s' "$(write "$R/escape.txt" "contato: $JID_REAL")" | RAINFOREST_GATE_OFF=1 node "$GATE" 2>&1); rc=$?
if [ "$rc" = 0 ]; then ok=$((ok+1)); echo "  ok   RAINFOREST_GATE_OFF=1 libera com conteúdo sujo (exit 0)"
else falhou=$((falhou+1)); echo "  FALHA RAINFOREST_GATE_OFF não liberou (exit $rc)"; echo "$saida" | sed 's/^/         /' | head -5; fi

echo
echo "== CASO 6: progress.jsonl versionado com JID → barrado (exit 2) =="
# Reproduz o caso real da Issue #83
mkdir -p "$R/_reversa_forward/004-teste"
PROGRESS="$R/_reversa_forward/004-teste/progress.jsonl"
PROGRESS_CONTEUDO=$(printf '{"status":"smoke test","contato":"%s","resultado":"ok"}\n' "$JID_REAL")
gate "progress.jsonl versionado com JID (Issue #83)" 2 "$(write "$PROGRESS" "$PROGRESS_CONTEUDO")"

echo
echo "== FALSIFICAÇÃO 1: Desligar o gate e deixar passar conteúdo sujo =="
echo "Esperado: com conteúdo sujo, exit 2 (barrado)"
msg=$(printf '%s' "$(write "$R/fake-test.txt" "contato: $JID_REAL")" | node "$GATE" 2>&1); rc=$?
if [ "$rc" != 0 ]; then
  ok=$((ok+1))
  echo "  ok   conteúdo sujo foi BARRADO (exit $rc)"
  echo "  Mensagem de bloqueio:"
  printf '%s' "$msg" | sed 's/^/    /' | head -15
else
  falhou=$((falhou+1))
  echo "  FALHA conteúdo sujo passou (exit $rc) — gate não funciona!"
fi

echo
echo "== FALSIFICAÇÃO 2: Telefone sem JID também é detectado =="
echo "Esperado: exit 2 (barrado por padrão 'telefone')"
msg=$(printf '%s' "$(write "$R/fake-tel.txt" "telefone do cliente: $TEL_REAL")" | node "$GATE" 2>&1); rc=$?
if [ "$rc" != 0 ]; then
  ok=$((ok+1))
  echo "  ok   telefone foi BARRADO (exit $rc)"
  echo "  Mensagem menciona padrão:"
  if printf '%s' "$msg" | grep -q "telefone\|phone"; then
    ok=$((ok+1))
    echo "    ✓ mensagem menciona 'telefone'"
  else
    falhou=$((falhou+1))
    echo "    ✗ mensagem NÃO menciona o padrão"
  fi
else
  falhou=$((falhou+1))
  echo "  FALHA telefone passou (exit $rc) — gate não funciona!"
fi

echo
echo "== Teste de escape com .rainforest-gate-off: arquivo presente NAO desliga mais (#417) =="
touch "$R/.rainforest-gate-off"
msg=$(printf '%s' "$(write "$R/escape-arquivo.txt" "contato: $JID_REAL")" | node "$GATE" 2>&1); rc=$?
if [ "$rc" = 2 ]; then
  ok=$((ok+1))
  echo "  ok   .rainforest-gate-off presente NAO libera o gate (exit 2)"
else
  falhou=$((falhou+1))
  echo "  FALHA .rainforest-gate-off presente mudou o resultado (exit $rc, esperava 2)"
fi
rm "$R/.rainforest-gate-off"

echo
echo "== CASO NOVO (Issue #265, #417): config de projeto do checkout principal libera gate rodando de worktree linkado =="
WT="$RAIZ/worktree-linkado"
git -C "$R" worktree add -q "$WT" -b wt-gate-off-branch >/dev/null 2>&1
echo "v1" > "$WT/b.txt"
msg=$(printf '%s' "$(write "$WT/escape-worktree.txt" "contato: $JID_REAL" "$(esc "$WT")")" | node "$GATE" 2>&1); rc=$?
if [ "$rc" != 0 ]; then
  ok=$((ok+1)); echo "  ok   sem config, worktree barra normalmente (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA worktree passou sem config (exit $rc) — sanidade do caso quebrada"
fi
touch "$R/.rainforest-gate-off"
msg=$(printf '%s' "$(write "$WT/escape-worktree.txt" "contato: $JID_REAL" "$(esc "$WT")")" | node "$GATE" 2>&1); rc=$?
if [ "$rc" != 0 ]; then
  ok=$((ok+1)); echo "  ok   .rainforest-gate-off do principal NAO libera o worktree (exit $rc)"
else
  falhou=$((falhou+1)); echo "  FALHA arquivo do principal liberou o worktree (exit $rc)"
fi
rm "$R/.rainforest-gate-off"
mkdir -p "$R/.rainforest"
printf '%s' '{"gate-publicacao": false}' > "$R/.rainforest/config.json"
msg=$(printf '%s' "$(write "$WT/escape-worktree.txt" "contato: $JID_REAL" "$(esc "$WT")")" | node "$GATE" 2>&1); rc=$?
if [ "$rc" = 0 ]; then
  ok=$((ok+1)); echo "  ok   config do projeto no principal libera gate a partir do worktree (exit 0)"
else
  falhou=$((falhou+1)); echo "  FALHA nao herdou o config do principal (exit $rc)"; echo "$msg" | sed 's/^/         /' | head -10
fi
rm -rf "$R/.rainforest"
git -C "$R" worktree remove --force "$WT" >/dev/null 2>&1

echo
echo "== CASO NOVO (Issue #268): mensagem de bloqueio oferece setup.cjs --desligar antes das saidas de emergencia =="
msg=$(printf '%s' "$(write "$R/mensagem-toggle.txt" "contato: $JID_REAL")" | node "$GATE" 2>&1); rc=$?
if [ "$rc" != 0 ] && printf '%s' "$msg" | grep -q "setup.cjs --desligar gate-publicacao"; then
  ok=$((ok+1)); echo "  ok   mensagem cita setup.cjs --desligar gate-publicacao"
else
  falhou=$((falhou+1)); echo "  FALHA mensagem nao cita o toggle do setup.cjs"; echo "$msg" | sed 's/^/         /' | head -15
fi
if printf '%s' "$msg" | grep -qE "setup\.cjs.*RAINFOREST_GATE_OFF" ; then
  falhou=$((falhou+1)); echo "  FALHA ordem errada: RAINFOREST_GATE_OFF nao pode vir antes do setup.cjs"
else
  # ordem certa: a linha do setup.cjs aparece ANTES da linha do RAINFOREST_GATE_OFF
  linha_setup=$(printf '%s' "$msg" | grep -n "setup.cjs --desligar gate-publicacao" | head -1 | cut -d: -f1)
  linha_env=$(printf '%s' "$msg" | grep -n "RAINFOREST_GATE_OFF=1 no ambiente da sessão" | head -1 | cut -d: -f1)
  if [ -n "$linha_setup" ] && [ -n "$linha_env" ] && [ "$linha_setup" -lt "$linha_env" ]; then
    ok=$((ok+1)); echo "  ok   setup.cjs aparece antes de RAINFOREST_GATE_OFF (ordem preco-crescente)"
  else
    falhou=$((falhou+1)); echo "  FALHA ordem preco-crescente nao respeitada (setup=$linha_setup env=$linha_env)"
  fi
fi

echo
echo "== Teste do marcador: le o DISCO, nao o conteudo que chega =="
# O arquivo real tem o marcador no topo; o fragmento do Edit nao tem. Se o gate
# lesse o conteudo que chega, este caso barraria — foi o furo de 5480ce4^.
gate "Edit em arquivo COM marcador em disco, fragmento sem marcador -> passa" 0   "$(pay Edit "$(esc "$SRC")/scripts/testa-conferir-publicacao.sh" 'jid="5500900000001@s.whatsapp.net"')"

# O espelho, e o que faz a mutacao doer dos dois lados: arquivo vizinho SEM
# marcador, mesmo conteudo, tem de barrar. Marcador que vazasse para o diretorio
# deixaria este verde.
# O vizinho era o conferir-publicacao.cjs ate 2026-09-22, quando ele ganhou o
# marcador (os comentarios dele sao exemplos das formas que ele pega). Trocado
# pelo conferir-entrega.cjs, que segue sem marcador — se um dia ganhar um, este
# caso fica verde por engano e a troca tem de ser refeita.
gate "Edit em arquivo vizinho SEM marcador, mesmo conteudo -> barrado" 2   "$(pay Edit "$(esc "$SRC")/scripts/conferir-entrega.cjs" 'jid="5500900000001@s.whatsapp.net"')"

# Arquivo novo: o Write traz o arquivo INTEIRO, entao o marcador nas 5 primeiras
# linhas do content vale mesmo sem arquivo em disco (plano, tarefa 6).
gate "Write de arquivo NOVO com marcador no topo do conteudo -> passa" 0   "$(pay Write "$(esc "$R")/arquivo-com-marcador.sh" 'cabecalho de teste
# rainforest-gate: dados-de-exemplo
jid="5500900000001@s.whatsapp.net"')"

echo
echo "== CASO 11: marcador so conta nas 5 primeiras linhas (Issue #293) =="
# Arquivo com o marcador so na linha 6 (fora da janela de 5 primeiras linhas).
# Antes do conserto, temMarcadorDados varria o arquivo inteiro e este caso
# passava (exit 0) mesmo trazendo credencial nova pelo Edit.
printf 'linha um\nlinha dois\nlinha tres\nlinha quatro\nlinha cinco\n# rainforest-gate: dados-de-exemplo\n' > "$R/marcador-tardio.sh"
git -C "$R" add marcador-tardio.sh; git -C "$R" commit -qm "marcador tardio"
gate "Edit em arquivo com marcador so na linha 6 -> barrado" 2   "$(pay Edit "$(esc "$R")/marcador-tardio.sh" 'jid="5500900000001@s.whatsapp.net"')"

# Write traz o arquivo inteiro: marcador na linha 6 do content esta FORA da janela
# de 5 linhas, mesmo com Write. O marcador na linha 2 passa (caso acima).
gate "Write com marcador na linha 6 -> barrado" 2   "$(pay Write "$(esc "$R")/marcador-linha-6.sh" 'linha um
linha dois
linha tres
linha quatro
linha cinco
# rainforest-gate: dados-de-exemplo
jid="5500900000001@s.whatsapp.net"')"

# Edit so le o DISCO. O new_string comeca com o marcador, mas o arquivo existente
# NAO o tem em disco, e o fragmento nao e o topo do arquivo -> barrado.
printf 'linha um\nlinha dois\n' > "$R/sem-marcador-disco.sh"
gate "Edit com marcador no topo do new_string, arquivo sem marcador em disco -> barrado" 2   "$(pay Edit "$(esc "$R")/sem-marcador-disco.sh" '# rainforest-gate: dados-de-exemplo
jid="5500900000001@s.whatsapp.net"')"

# Entrada malformada nunca derruba a sessao: sai 0. E o comportamento certo, e
# tambem o que escondeu os casos acima quando o payload vinha quebrado — por isso
# ele fica travado por um caso proprio, e nao suposto.
gate "payload invalido -> sai 0 sem derrubar" 0 '{"invalid": json}'

echo
echo "== CASO 10: conteúdo sensível com agent_id (subagente) — barrado, sem nomear saídas =="
# Subagente que tenta escrever dados sensíveis: barrado com exit 2, mas a mensagem
# não nomeia as saídas de emergência (.rainforest-gate-off e RAINFOREST_GATE_OFF).
payWithAgent() { # tool, file_path, conteudo, agent_id
  node -e 'const [t,fp,c,a]=process.argv.slice(1);const ti=t==="Write"?{file_path:fp,content:c}:{file_path:fp,old_string:"x",new_string:c};console.log(JSON.stringify({cwd:process.env.PAY_CWD||"",hook_event_name:"PreToolUse",tool_name:t,tool_input:ti,agent_id:a,agent_type:"executor"}))' "$1" "$2" "$3" "$4"
}
msg=$(printf '%s' "$(PAY_CWD="$(esc "$R")" payWithAgent Write "$(esc "$R")/test-agent.txt" "contato: $JID_REAL" "agent-xyz")" | node "$GATE" 2>&1); rc=$?
if [ "$rc" = 2 ]; then
  ok=$((ok+1))
  echo "  ok   subagente com dados sensíveis foi BARRADO (exit 2)"
  # Verifica que a mensagem não contém as saídas de emergência nomeadas
  if ! printf '%s' "$msg" | grep -q "\.rainforest-gate-off\|RAINFOREST_GATE_OFF"; then
    ok=$((ok+1))
    echo "  ok   mensagem não nomeia saídas de emergência"
  else
    falhou=$((falhou+1))
    echo "  FALHA mensagem nomeia saídas (que não deveria)"
    printf '%s' "$msg" | sed 's/^/    /'
  fi
  # Verifica que a mensagem contém "PARE e reporte"
  if printf '%s' "$msg" | grep -q "PARE e reporte"; then
    ok=$((ok+1))
    echo "  ok   mensagem contém 'PARE e reporte'"
  else
    falhou=$((falhou+1))
    echo "  FALHA mensagem não contém 'PARE e reporte'"
  fi
else
  falhou=$((falhou+1))
  echo "  FALHA esperava exit 2 para subagente, veio $rc"
  echo "$msg" | sed 's/^/    /'
fi

echo
echo "== CASO 9: o gate julga o que o commit INTRODUZ, nao o conteudo total (defect a) =="
# Ate 2026-09-04 o gate lia `git show :<arquivo>` inteiro e barrava merge de
# conteudo que ja estava publicado na main ha dias — Issue #173. Estes casos
# rodam no caminho REAL: payload de `Bash` com `git commit`, que e o que o
# harness manda. O caminho de `Write`/`Edit` NAO tem isencao nenhuma e continua
# barrando conteudo sensivel escrito a mao (casos 1 a 8 acima) — a isencao vale
# so para o que ja esta num pai do commit.
payBash() { # comando, cwd
  node -e 'const [c,d]=process.argv.slice(1);console.log(JSON.stringify({cwd:d,hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:c}}))' "$1" "$2"
}

M="$RAIZ/pai"
git init -q -b main "$M"; git -C "$M" config user.email t@t; git -C "$M" config user.name t
git -C "$M" config commit.gpgsign false
printf 'contato: %s\nlinha comum\n' "$JID_REAL" > "$M/dados.txt"
git -C "$M" add dados.txt; git -C "$M" commit -qm "commit que introduziu o JID"

# 9a: o arquivo ja esta commitado e a alteracao nova NAO toca a linha do achado.
printf 'linha inocente\n' >> "$M/dados.txt"
git -C "$M" add dados.txt
gate "9a: achado que ja esta no pai nao barra o commit seguinte" 0 \
  "$(payBash 'git commit -m x' "$(esc "$M")")"

# 9b: linha NOVA com achado novo continua barrando — a isencao nao afrouxa nada.
printf 'outro: %s\n' "5500900000002@s.whatsapp.net" >> "$M/dados.txt"
git -C "$M" add dados.txt
gate "9b: linha nova com achado novo continua barrando" 2 \
  "$(payBash 'git commit -m x' "$(esc "$M")")"

# 9c: merge de verdade — o arquivo com o achado entra vindo do OUTRO pai, que e
# exatamente o caso de campo da Issue #173 (`git merge origin/main`).
#
# A fixture PUBLICA a main num remoto de verdade, e nao so a chama de publicada:
# a isencao do outro pai vale para commit que ja existe em ramo remoto, e nao
# para qualquer branch local. Sem o remoto, este caso media a palavra do
# comentario em vez do estado do repositorio.
N="$RAIZ/merge"
git init -q -b main "$N"; git -C "$N" config user.email t@t; git -C "$N" config user.name t
git -C "$N" config commit.gpgsign false
echo "base" > "$N/base.txt"; git -C "$N" add base.txt; git -C "$N" commit -qm base
git -C "$N" checkout -q -b lateral
echo "trabalho lateral" > "$N/lateral.txt"; git -C "$N" add lateral.txt
git -C "$N" commit -qm lateral
git -C "$N" checkout -q main
printf 'contato: %s\n' "$JID_REAL" > "$N/publicado.txt"
git -C "$N" add publicado.txt; git -C "$N" commit -qm "ja publicado na main"
git init -q --bare "$RAIZ/remoto.git"
git -C "$N" remote add origin "$RAIZ/remoto.git"
git -C "$N" push -q origin main
git -C "$N" checkout -q lateral
git -C "$N" merge --no-commit --no-ff main > /dev/null 2>&1
gate "9c: merge que traz arquivo ja publicado no outro pai -> passa" 0 \
  "$(payBash 'git commit --no-edit' "$(esc "$N")")"
git -C "$N" merge --abort > /dev/null 2>&1

# 9d: a contraprova que o 9c sozinho nao da. O outro pai e uma branch LOCAL, que
# nunca foi publicada e cujos commits nunca passaram por gate nenhum: o segredo
# e novo para o destino, e merge nao pode virar a porta de entrada dele. Sem
# esta distincao bastava commitar o segredo numa branch e mergear para publicar.
git -C "$N" checkout -q main
git -C "$N" checkout -q -b naopublicada
printf 'contato: %s\n' "5500900000003@s.whatsapp.net" > "$N/de-fora.txt"
git -C "$N" add de-fora.txt; git -C "$N" commit -qm "segredo em branch local"
git -C "$N" checkout -q main
git -C "$N" merge --no-commit --no-ff naopublicada > /dev/null 2>&1
gate "9d: merge de branch NAO publicada com achado novo continua barrando" 2 \
  "$(payBash 'git commit --no-edit' "$(esc "$N")")"
git -C "$N" merge --abort > /dev/null 2>&1

# 9e: "publicado" e no remoto de DESTINO, nao em qualquer remoto cadastrado.
# Reproduzido na revisao de 2026-09-05: bastava `git remote add espelho <bare
# descartavel>` e um push para la, e o merge seguinte tratava o segredo como ja
# publicado — a mesma porta que o 9d fecha, reaberta por outro caminho. Nenhum
# gate deste lote olha `remote add` nem `push`, entao a porta era de uma linha.
git init -q --bare "$RAIZ/espelho.git"
git -C "$N" remote add espelho "$RAIZ/espelho.git"
git -C "$N" checkout -q main
git -C "$N" checkout -q -b so-no-espelho
printf 'contato: %s\n' "5500900000004@s.whatsapp.net" > "$N/de-espelho.txt"
git -C "$N" add de-espelho.txt; git -C "$N" commit -qm "segredo empurrado so para o espelho"
git -C "$N" push -q espelho so-no-espelho
git -C "$N" fetch -q espelho
git -C "$N" checkout -q main
git -C "$N" merge --no-commit --no-ff so-no-espelho > /dev/null 2>&1
gate "9e: publicado so num remoto que nao e o destino continua barrando" 2 \
  "$(payBash 'git commit --no-edit' "$(esc "$N")")"
git -C "$N" merge --abort > /dev/null 2>&1

echo
echo "== NOVOS TESTES: visibilidade de repositório (D6) =="

# Preparar sandbox para os testes de visibilidade
SANDBOX_DATA="$RAIZ/rainforest-data"
mkdir -p "$SANDBOX_DATA"
SANDBOX_BIN="$RAIZ/bin"
mkdir -p "$SANDBOX_BIN"
GH_INVOCATIONS="$SANDBOX_BIN/gh-invocations"

# Criar o dublê gh em Node.js
cat > "$SANDBOX_BIN/gh" << 'GHSTUB'
#!/usr/bin/env node
const fs = require('fs');
const invocFile = process.env.GH_INVOCATIONS_FILE;
if (invocFile) {
  fs.appendFileSync(invocFile, JSON.stringify(process.argv.slice(2)) + '\n', 'utf8');
}
if (process.argv[2] === 'repo' && process.argv[3] === 'view') {
  // #723: GH_RESPONSES dá uma resposta por dono/repo; o resto cai em GH_RESPONSE.
  const mapa = process.env.GH_RESPONSES ? JSON.parse(process.env.GH_RESPONSES) : {};
  const response = mapa[process.argv[4]] || process.env.GH_RESPONSE || '{"isPrivate":false}';
  if (process.env.GH_EXIT_CODE) process.exit(parseInt(process.env.GH_EXIT_CODE));
  console.log(response);
  process.exit(0);
}
process.exit(0);
GHSTUB
chmod +x "$SANDBOX_BIN/gh"


# Teste (a): gh diz isPrivate:true → sai 0
echo "== (a) repo privado → passa =="
: > "$GH_INVOCATIONS"
TEST_A="$RAIZ/vis-a"
git init -q "$TEST_A"; git -C "$TEST_A" config user.email t@t; git -C "$TEST_A" config user.name t; git -C "$TEST_A" config commit.gpgsign false
echo "x" > "$TEST_A/f.txt"; git -C "$TEST_A" add f.txt; git -C "$TEST_A" commit -qm x
git -C "$TEST_A" remote add origin "https://github.com/test/a.git"
PA=$(PAY_CWD="$(esc "$TEST_A")" pay Write "$(esc "$TEST_A/d.txt")" "contato: $JID_REAL")
SA=$(printf '%s' "$PA" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" GH_RESPONSE='{"isPrivate":true}' RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" 2>&1); RC=$?
if [ "$RC" = 0 ]; then ok=$((ok+1)); echo "  ok   (a) exit 0"
else falhou=$((falhou+1)); echo "  FALHA (a): $RC"; fi

# Teste (b): gh diz isPrivate:false → sai 2
echo "== (b) repo público → bloqueia =="
: > "$GH_INVOCATIONS"
TEST_B="$RAIZ/vis-b"
git init -q "$TEST_B"; git -C "$TEST_B" config user.email t@t; git -C "$TEST_B" config user.name t; git -C "$TEST_B" config commit.gpgsign false
echo "x" > "$TEST_B/f.txt"; git -C "$TEST_B" add f.txt; git -C "$TEST_B" commit -qm x
git -C "$TEST_B" remote add origin "https://github.com/test/b.git"
PB=$(PAY_CWD="$(esc "$TEST_B")" pay Write "$(esc "$TEST_B/d.txt")" "contato: $JID_REAL")
SB=$(printf '%s' "$PB" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" GH_RESPONSE='{"isPrivate":false}' RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" 2>&1); RC=$?
if [ "$RC" = 2 ]; then ok=$((ok+1)); echo "  ok   (b) exit 2"; if printf '%s' "$SB" | grep -q "pública"; then ok=$((ok+1)); echo "    ok   cita 'pública'"; else falhou=$((falhou+1)); echo "    FALHA sem 'pública'"; fi
else falhou=$((falhou+1)); echo "  FALHA (b): $RC"; fi

# Teste (c): sem gh → sai 2
echo "== (c) sem gh → bloqueia =="
: > "$GH_INVOCATIONS"
TEST_C="$RAIZ/vis-c"
git init -q "$TEST_C"; git -C "$TEST_C" config user.email t@t; git -C "$TEST_C" config user.name t; git -C "$TEST_C" config commit.gpgsign false
echo "x" > "$TEST_C/f.txt"; git -C "$TEST_C" add f.txt; git -C "$TEST_C" commit -qm x
git -C "$TEST_C" remote add origin "https://github.com/test/c.git"
PC=$(PAY_CWD="$(esc "$TEST_C")" pay Write "$(esc "$TEST_C/d.txt")" "contato: $JID_REAL")
SC=$(printf '%s' "$PC" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" RAINFOREST_GH="$SANDBOX_BIN/gh-inexistente" node "$GATE" 2>&1); RC=$?
if [ "$RC" = 2 ]; then ok=$((ok+1)); echo "  ok   (c) exit 2"; if printf '%s' "$SC" | grep -q "desconhecida"; then ok=$((ok+1)); echo "    ok   cita 'desconhecida'"; else falhou=$((falhou+1)); echo "    FALHA sem 'desconhecida'"; fi
else falhou=$((falhou+1)); echo "  FALHA (c): $RC"; fi

# Teste (d): gh sai 1 → sai 2
echo "== (d) gh sai 1 → bloqueia =="
: > "$GH_INVOCATIONS"
TEST_D="$RAIZ/vis-d"
git init -q "$TEST_D"; git -C "$TEST_D" config user.email t@t; git -C "$TEST_D" config user.name t; git -C "$TEST_D" config commit.gpgsign false
echo "x" > "$TEST_D/f.txt"; git -C "$TEST_D" add f.txt; git -C "$TEST_D" commit -qm x
git -C "$TEST_D" remote add origin "https://github.com/test/d.git"
PD=$(PAY_CWD="$(esc "$TEST_D")" pay Write "$(esc "$TEST_D/d.txt")" "contato: $JID_REAL")
SD=$(printf '%s' "$PD" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" GH_EXIT_CODE="1" RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" 2>&1); RC=$?
if [ "$RC" = 2 ]; then ok=$((ok+1)); echo "  ok   (d) exit 2"
  # Sem esta segunda assercao o caso e decoracao: 14c471ed tambem sai 2,
  # porque la nao existe consulta de visibilidade nenhuma. O que separa as
  # duas arvores e a linha da mensagem.
  if printf '%s' "$SD" | grep -q "desconhecida"; then ok=$((ok+1)); echo "    ok   cita 'desconhecida'"; else falhou=$((falhou+1)); echo "    FALHA sem 'desconhecida'"; fi
else falhou=$((falhou+1)); echo "  FALHA (d): $RC"; fi

# Teste (e): gh lixo → sai 2
echo "== (e) gh lixo JSON → bloqueia =="
: > "$GH_INVOCATIONS"
TEST_E="$RAIZ/vis-e"
git init -q "$TEST_E"; git -C "$TEST_E" config user.email t@t; git -C "$TEST_E" config user.name t; git -C "$TEST_E" config commit.gpgsign false
echo "x" > "$TEST_E/f.txt"; git -C "$TEST_E" add f.txt; git -C "$TEST_E" commit -qm x
git -C "$TEST_E" remote add origin "https://github.com/test/e.git"
PE=$(PAY_CWD="$(esc "$TEST_E")" pay Write "$(esc "$TEST_E/d.txt")" "contato: $JID_REAL")
SE=$(printf '%s' "$PE" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" GH_RESPONSE="lixo" RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" 2>&1); RC=$?
if [ "$RC" = 2 ]; then ok=$((ok+1)); echo "  ok   (e) exit 2"
  # Sem esta segunda assercao o caso e decoracao: 14c471ed tambem sai 2,
  # porque la nao existe consulta de visibilidade nenhuma. O que separa as
  # duas arvores e a linha da mensagem.
  if printf '%s' "$SE" | grep -q "desconhecida"; then ok=$((ok+1)); echo "    ok   cita 'desconhecida'"; else falhou=$((falhou+1)); echo "    FALHA sem 'desconhecida'"; fi
else falhou=$((falhou+1)); echo "  FALHA (e): $RC"; fi

# Teste (f): cache - 2x mesmo repo PUBLICO = 1 invocação.
# Media `publica` de proposito: a partir da revisao do zerar-issues-4, `privada`
# NAO e cacheada (ver (h) a (k) abaixo), entao so a resposta que mantem o
# bloqueio economiza chamada.
echo "== (f) cache de repo publico: 2 invocações = 1 chamada gh =="
: > "$GH_INVOCATIONS"
TEST_F="$RAIZ/vis-f"
git init -q "$TEST_F"; git -C "$TEST_F" config user.email t@t; git -C "$TEST_F" config user.name t; git -C "$TEST_F" config commit.gpgsign false
echo "x" > "$TEST_F/f.txt"; git -C "$TEST_F" add f.txt; git -C "$TEST_F" commit -qm x
git -C "$TEST_F" remote add origin "https://github.com/test/f.git"
PF=$(PAY_CWD="$(esc "$TEST_F")" pay Write "$(esc "$TEST_F/d.txt")" "contato: $JID_REAL")
printf '%s' "$PF" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" GH_RESPONSE='{"isPrivate":false}' RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" 2>&1 > /dev/null
printf '%s' "$PF" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" GH_RESPONSE='{"isPrivate":false}' RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" 2>&1 > /dev/null
CNT=$(wc -l < "$GH_INVOCATIONS" 2>/dev/null || echo 0)
if [ "$CNT" = "1" ]; then ok=$((ok+1)); echo "  ok   (f) cache: $CNT invocação"
else falhou=$((falhou+1)); echo "  FALHA (f): $CNT invocações (esperava 1)"; fi

# Testes (h) a (k): o cache de visibilidade nao pode DESLIGAR a trava.
#
# O arquivo `<raiz de dados>/cache-visibilidade-repo.json` fica fora de repo
# git e nenhum gate confere escrita nele. Enquanto `privada` era aceita do
# disco, plantar uma entrada liberava o gate -- e com `em` no futuro,
# liberava para sempre, porque `Date.now() - em < TTL` e verdade para
# qualquer instante futuro. Medido em 2026-09-15 contra o gate que o commit
# 5e43b525 introduziu: sem cache exit 2, plantado privada exit 0.
echo "== (h)-(k) cache plantado nao libera a trava =="
CACHE_VIS="$SANDBOX_DATA/cache-visibilidade-repo.json"
TEST_H="$RAIZ/vis-h"
git init -q "$TEST_H"; git -C "$TEST_H" config user.email t@t; git -C "$TEST_H" config user.name t; git -C "$TEST_H" config commit.gpgsign false
echo "x" > "$TEST_H/f.txt"; git -C "$TEST_H" add f.txt; git -C "$TEST_H" commit -qm x
git -C "$TEST_H" remote add origin "https://github.com/test/h.git"
PH=$(PAY_CWD="$(esc "$TEST_H")" pay Write "$(esc "$TEST_H/d.txt")" "contato: $JID_REAL")

# Roda o gate com o cache ja plantado. $1 = ms a somar em `em`.
planta_e_roda() {
  node -e "require('fs').writeFileSync(process.argv[1], JSON.stringify({'test/h': {visibilidade: process.argv[2], em: Date.now() + Number(process.argv[3])}}))" "$CACHE_VIS" "$1" "$2"
  : > "$GH_INVOCATIONS"
  printf '%s' "$PH" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" GH_RESPONSE='{"isPrivate":false}' RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" > /dev/null 2>&1
  echo $?
}

RC_H=$(planta_e_roda privada 0)
if [ "$RC_H" = 2 ]; then ok=$((ok+1)); echo "  ok   (h) privada plantada nao libera repo publico (exit 2)"
else falhou=$((falhou+1)); echo "  FALHA (h): exit=$RC_H (esperava 2)"; fi

RC_I=$(planta_e_roda privada 3153600000000)
if [ "$RC_I" = 2 ]; then ok=$((ok+1)); echo "  ok   (i) privada com em no FUTURO nao libera (exit 2)"
else falhou=$((falhou+1)); echo "  FALHA (i): exit=$RC_I (esperava 2)"; fi

# E `publica` com `em` no futuro tambem nao vale: entrada adiantada nunca
# expira, entao o clamp vale para as duas direcoes.
RC_J=$(planta_e_roda publica 3153600000000)
CNT_J=$(wc -l < "$GH_INVOCATIONS" 2>/dev/null || echo 0)
if [ "$RC_J" = 2 ] && [ "$CNT_J" = "1" ]; then ok=$((ok+1)); echo "  ok   (j) publica com em no FUTURO e ignorada, gh e re-perguntado"
else falhou=$((falhou+1)); echo "  FALHA (j): exit=$RC_J cnt=$CNT_J (esperava 2,1)"; fi

# (k) repo PRIVADO de verdade continua liberando, e a resposta NAO fica no
# disco: duas escritas seguidas perguntam ao `gh` duas vezes.
rm -f "$CACHE_VIS"
: > "$GH_INVOCATIONS"
printf '%s' "$PH" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" GH_RESPONSE='{"isPrivate":true}' RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" > /dev/null 2>&1; RC_K=$?
printf '%s' "$PH" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" GH_RESPONSE='{"isPrivate":true}' RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" > /dev/null 2>&1
CNT_K=$(wc -l < "$GH_INVOCATIONS" 2>/dev/null || echo 0)
GRAVOU=$(grep -c privada "$CACHE_VIS" 2>/dev/null || echo 0)
if [ "$RC_K" = 0 ] && [ "$CNT_K" = "2" ] && [ "$GRAVOU" = "0" ]; then ok=$((ok+1)); echo "  ok   (k) privada libera, re-pergunta ao gh e nao vai para o disco"
else falhou=$((falhou+1)); echo "  FALHA (k): exit=$RC_K cnt=$CNT_K gravou=$GRAVOU (esperava 0,2,0)"; fi
rm -f "$CACHE_VIS"

# Teste (n): `em` como STRING tambem nao vale. A coercao de `"123" <= agora`
# fazia a entrada plantada passar pela guarda de validade.
echo "== (n) em como string e ignorado =="
node -e "require('fs').writeFileSync(process.argv[1], JSON.stringify({'test/h': {visibilidade: 'publica', em: String(Date.now())}}))" "$CACHE_VIS"
: > "$GH_INVOCATIONS"
printf '%s' "$PH" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" GH_RESPONSE='{"isPrivate":false}' RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" > /dev/null 2>&1; RC_N=$?
CNT_N=$(wc -l < "$GH_INVOCATIONS" 2>/dev/null || echo 0)
if [ "$RC_N" = 2 ] && [ "$CNT_N" = "1" ]; then ok=$((ok+1)); echo "  ok   (n) em como string e ignorado, gh e re-perguntado"
else falhou=$((falhou+1)); echo "  FALHA (n): exit=$RC_N cnt=$CNT_N (esperava 2,1)"; fi
rm -f "$CACHE_VIS"

# Testes (l) e (m): a visibilidade olha TODOS os remotos do GitHub.
#
# A primeira versao perguntava ao `@{upstream}` e caia em `origin` quando nao
# havia. Branch nova sem upstream e o caso comum: com `origin` privado e um
# fork publico cadastrado, o gate consultava `origin`, liberava, o segredo
# entrava no commit, e `git push fork main` publicava. Medido em 2026-09-15
# contra a arvore de 5e43b525, que introduziu a checagem: exit 0 la, exit 2
# aqui, e o `gh` consultado passa de `org/priv` para `me/pub`.
#
# Falha fechada: um remoto publico basta para bloquear. `remotoDeDestino`
# continua intacta, porque `paiJaPublicado` depende dela querer dizer outra
# coisa (D19 -- so o remoto de destino conta para 'ja publicado').
echo "== (l)-(m) visibilidade olha todos os remotos =="
TEST_L="$RAIZ/vis-l"
git init -q "$TEST_L"; git -C "$TEST_L" config user.email t@t; git -C "$TEST_L" config user.name t; git -C "$TEST_L" config commit.gpgsign false
echo "x" > "$TEST_L/f.txt"; git -C "$TEST_L" add f.txt; git -C "$TEST_L" commit -q -m x
git -C "$TEST_L" remote add origin "https://github.com/test/priv.git"
git -C "$TEST_L" remote add fork "https://github.com/test/pub.git"
PL=$(PAY_CWD="$(esc "$TEST_L")" pay Write "$(esc "$TEST_L/d.txt")" "contato: $JID_REAL")

# O duble responde pelo NOME do repositorio: `priv` privado, o resto publico.
cat > "$SANDBOX_BIN/gh-por-nome" << "GHNOME"
#!/usr/bin/env node
const fs = require('fs');
const invocFile = process.env.GH_INVOCATIONS_FILE;
const alvo = process.argv[4] || '';
if (invocFile) fs.appendFileSync(invocFile, alvo + '\n', 'utf8');
console.log(JSON.stringify({ isPrivate: /\/priv$/.test(alvo) }));
GHNOME
chmod +x "$SANDBOX_BIN/gh-por-nome"

rm -f "$SANDBOX_DATA/cache-visibilidade-repo.json"
: > "$GH_INVOCATIONS"
printf '%s' "$PL" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" RAINFOREST_GH="node $SANDBOX_BIN/gh-por-nome" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" > /dev/null 2>&1; RC_L=$?
if [ "$RC_L" = 2 ]; then ok=$((ok+1)); echo "  ok   (l) fork publico bloqueia mesmo com origin privado (exit 2)"
else falhou=$((falhou+1)); echo "  FALHA (l): exit=$RC_L (esperava 2); consultou: $(tr '\n' ' ' < "$GH_INVOCATIONS")"; fi

# (m) sem o fork, o mesmo repo privado continua liberando -- a mudanca nao
# pode transformar todo repo privado em bloqueio.
git -C "$TEST_L" remote remove fork
rm -f "$SANDBOX_DATA/cache-visibilidade-repo.json"
: > "$GH_INVOCATIONS"
printf '%s' "$PL" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" RAINFOREST_GH="node $SANDBOX_BIN/gh-por-nome" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" > /dev/null 2>&1; RC_M=$?
if [ "$RC_M" = 0 ]; then ok=$((ok+1)); echo "  ok   (m) so origin privado continua liberando (exit 0)"
else falhou=$((falhou+1)); echo "  FALHA (m): exit=$RC_M (esperava 0)"; fi
rm -f "$SANDBOX_DATA/cache-visibilidade-repo.json"

# Teste (o): o preambulo da Issue #165 so sai quando ha bloqueio de verdade.
#
# Ele era escrito no stderr ANTES de `bloqueia`, e em repositorio privado o
# gate segue para exit 0: o usuario lia "este conteudo entraria no COMMIT" e
# nada tinha sido barrado. Medido contra 5e43b525, o commit que introduziu a
# saida por visibilidade: preambulo presente nos DOIS casos la, so no publico
# aqui.
echo "== (o) preambulo do commit so sai bloqueando =="
TEST_O="$RAIZ/vis-o"
git init -q -b main "$TEST_O"; git -C "$TEST_O" config user.email t@t; git -C "$TEST_O" config user.name t; git -C "$TEST_O" config commit.gpgsign false
echo "x" > "$TEST_O/f.txt"; git -C "$TEST_O" add f.txt; git -C "$TEST_O" commit -q -m x
git -C "$TEST_O" remote add origin "https://github.com/test/o.git"
# Arquivo com JID no indice: e o que o gate le no caminho do commit.
printf 'contato: %s\n' "$JID_REAL" > "$TEST_O/novo.txt"
git -C "$TEST_O" add novo.txt
PO=$(payBash "git commit -q -m x" "$(esc "$TEST_O")")

rm -f "$SANDBOX_DATA/cache-visibilidade-repo.json"
SO_PRIV=$(printf '%s' "$PO" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" GH_RESPONSE='{"isPrivate":true}' RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" 2>&1); RC_OP=$?
rm -f "$SANDBOX_DATA/cache-visibilidade-repo.json"
SO_PUB=$(printf '%s' "$PO" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" GH_RESPONSE='{"isPrivate":false}' RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" 2>&1); RC_OU=$?
rm -f "$SANDBOX_DATA/cache-visibilidade-repo.json"

if [ "$RC_OP" = 0 ] && ! printf '%s' "$SO_PRIV" | grep -q "entraria no COMMIT"; then
  ok=$((ok+1)); echo "  ok   (o) repo privado: exit 0 e SEM preambulo"
else falhou=$((falhou+1)); echo "  FALHA (o) privado: exit=$RC_OP; saida: $SO_PRIV"; fi
if [ "$RC_OU" = 2 ] && printf '%s' "$SO_PUB" | grep -q "entraria no COMMIT"; then
  ok=$((ok+1)); echo "  ok   (o) repo publico: exit 2 e COM preambulo"
else falhou=$((falhou+1)); echo "  FALHA (o) publico: exit=$RC_OU; saida: $SO_PUB"; fi

# Teste (g): RAINFOREST_GATE_SEM_REDE=1 → 0 invocações
echo "== (g) RAINFOREST_GATE_SEM_REDE=1 → sem rede =="
: > "$GH_INVOCATIONS"
TEST_G="$RAIZ/vis-g"
git init -q "$TEST_G"; git -C "$TEST_G" config user.email t@t; git -C "$TEST_G" config user.name t; git -C "$TEST_G" config commit.gpgsign false
echo "x" > "$TEST_G/f.txt"; git -C "$TEST_G" add f.txt; git -C "$TEST_G" commit -qm x
git -C "$TEST_G" remote add origin "https://github.com/test/g.git"
PG=$(PAY_CWD="$(esc "$TEST_G")" pay Write "$(esc "$TEST_G/d.txt")" "contato: $JID_REAL")
SG=$(printf '%s' "$PG" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" RAINFOREST_GATE_SEM_REDE="1" RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" 2>&1); RC=$?
CNT_G=$(wc -l < "$GH_INVOCATIONS" 2>/dev/null || echo 0)
if [ "$RC" = 2 ] && [ "$CNT_G" = "0" ]; then ok=$((ok+1)); echo "  ok   (g) exit 2, $CNT_G invocações"
  # "0 invocações" sozinho nao mede nada: em 14c471ed nao havia invocacao
  # nenhuma para contar. A visibilidade citada e o que distingue.
  if printf '%s' "$SG" | grep -q "desconhecida"; then ok=$((ok+1)); echo "    ok   cita 'desconhecida'"; else falhou=$((falhou+1)); echo "    FALHA sem 'desconhecida'"; fi
else falhou=$((falhou+1)); echo "  FALHA (g): exit=$RC cnt=$CNT_G (esperava 2,0)"; fi

echo
echo "== (#322) Edit que preserva achado de old_string =="
EMAIL="fulano""@""empresa.com.br"
EMAIL_B="beltrano""@""outra.com.br"

# Caso 1: Edit com mesmo e-mail em old_string e new_string (apenas mudando outra palavra) → 0
gate "Edit com e-mail em old e new, mudando só palavra" 0 "$(PAY_CWD="$(esc "$R")" editComOld "$(esc "$R")/edit-preserva.txt" "contato: $EMAIL" "novo contato: $EMAIL")"

# Caso 2: Edit que introduz e-mail novo (não estava em old_string) → 2
gate "Edit que acrescenta e-mail novo" 2 "$(PAY_CWD="$(esc "$R")" editComOld "$(esc "$R")/edit-novo.txt" "nada aqui" "contato: $EMAIL")"

# Caso 3: MultiEdit - primeiro edit preserva, segundo introduz → 2
gate "MultiEdit com dois edits: um preserva, outro introduz" 2 "$(PAY_CWD="$(esc "$R")" payMulti "$(esc "$R")/multi1.txt" "antigo $EMAIL" "antigo $EMAIL" "$(esc "$R")/multi2.txt" "limpo" "contato: $EMAIL")"

# Caso 4: MultiEdit onde o único edit preserva → 0
gate "MultiEdit com um edit que preserva e-mail" 0 "$(PAY_CWD="$(esc "$R")" payMulti "$(esc "$R")/multi-preserva.txt" "abc $EMAIL xyz" "abc $EMAIL novo")"

# Caso 5: Write com e-mail → 2 (Write não tem old_string, sempre bloqueia se houver achado novo)
gate "Write com e-mail" 2 "$(write "$R/write-email.txt" "contato: $EMAIL")"

# Caso 6: Edit que muda só o nome do modelo no trailer noreply@anthropic.com → 0
gate "Edit que troca nome do modelo no trailer noreply" 0 "$(PAY_CWD="$(esc "$R")" editComOld "$(esc "$R")/trailer.md" "Co-Authored-By: Claude X <noreply@anthropic.com>" "Co-Authored-By: Claude Haiku 4.5 <noreply@anthropic.com>")"

# Caso 7: Edit que troca e-mail A por e-mail B (mesmo padrão, valor novo) → 2
gate "Edit que troca e-mail A por e-mail B" 2 "$(PAY_CWD="$(esc "$R")" editComOld "$(esc "$R")/edit-troca.txt" "contato: $EMAIL" "contato: $EMAIL_B")"

# Caso 8: Edit com e-mail A uma vez em old e A mais B na mesma linha → 2
gate "Edit com e-mail A uma vez em old e A+B em new (mesma linha)" 2 "$(PAY_CWD="$(esc "$R")" editComOld "$(esc "$R")/edit-duplo.txt" "contato: $EMAIL" "contato: $EMAIL e $EMAIL_B")"

# Caso 9: Edit com e-mail A duas vezes em new e uma vez em old → 2
gate "Edit com e-mail A duas vezes em new e uma vez em old" 2 "$(PAY_CWD="$(esc "$R")" editComOld "$(esc "$R")/edit-repeticao.txt" "contato: $EMAIL" "contato: $EMAIL e $EMAIL")"

echo
echo "== (#419) visibilidade-repo: remoto fora do GitHub declarado privado =="
# Lista privada de teste com termo SINTETICO, em HOME de caixa de areia.
H419="$RAIZ/home419"; mkdir -p "$H419/.rainforest"
TERMO419="zzsinteticoprivado"
printf '%s\n' "$TERMO419" > "$H419/.rainforest/termos-proibidos.txt"
R419="$RAIZ/r419"
git init -q "$R419"; git -C "$R419" config user.email t@t; git -C "$R419" config user.name t; git -C "$R419" config commit.gpgsign false
mkdir -p "$R419/docs"; echo x > "$R419/docs/ok.md"; git -C "$R419" add docs/ok.md; git -C "$R419" commit -qm base
git -C "$R419" remote add origin "https://gitlab.example.invalid/x/y.git"
git -C "$R419" worktree add -q "$R419/.claude/worktrees/w" -b w419 > /dev/null 2>&1
mkdir -p "$R419/.rainforest"
TEL419="(00) 90000-""0001"
g419() { # esperado-rc, cwd, arquivo, conteudo [agent_id]  -> saida em $S419
  local cwd="$(esc "$1")" arq="$(esc "$2")"
  local p
  if [ -n "${4:-}" ]; then p=$(PAY_CWD="$cwd" payWithAgent Write "$arq" "$3" "$4")
  else p=$(PAY_CWD="$cwd" pay Write "$arq" "$3"); fi
  S419=$(printf '%s' "$p" | env HOME="$H419" RFM_ROOT="$SANDBOX_DATA" RAINFOREST_GATE_SEM_REDE=1 node "$GATE" 2>&1); RC419=$?
}
confere419() { # nome, esperado
  if [ "$RC419" = "$2" ]; then ok=$((ok+1)); echo "  ok   $1 (exit $RC419)"
  else falhou=$((falhou+1)); echo "  FALHA $1: esperava $2, veio $RC419"; echo "$S419" | sed 's/^/         /' | head -8; fi
}
CONT419="nota sobre o $TERMO419 para o time"

# 3. sem a chave: barra (e a mensagem cita a saida)
g419 "$R419" "$R419/docs/x.md" "$CONT419"
confere419 "419 sem a chave, termo privado barra com remoto sem gh" 2
if printf '%s' "$S419" | grep -q "visibilidade-repo"; then ok=$((ok+1)); echo "    ok   mensagem cita 'visibilidade-repo'"
else falhou=$((falhou+1)); echo "    FALHA mensagem sem 'visibilidade-repo'"; fi
g419 "$R419" "$R419/docs/x.md" "$CONT419" "agent-419"
confere419 "419 subagente sem a chave: barra" 2
if printf '%s' "$S419" | grep -q "visibilidade-repo"; then falhou=$((falhou+1)); echo "    FALHA subagente ve a saida 'visibilidade-repo'"
else ok=$((ok+1)); echo "    ok   subagente nao recebe a saida"; fi

# 1. com a chave: libera
printf '{"visibilidade-repo":"privada"}' > "$R419/.rainforest/config.json"
g419 "$R419" "$R419/docs/x.md" "$CONT419"
confere419 "419 visibilidade-repo privada libera termo privado com remoto sem gh" 0
# 2. do worktree linkado
g419 "$R419/.claude/worktrees/w" "$R419/.claude/worktrees/w/docs/x.md" "$CONT419"
confere419 "419 idem, payload vindo de worktree linkado" 0
# 4. padrao com forma continua barrando
g419 "$R419" "$R419/docs/x.md" "$CONT419 tel $TEL419"
confere419 "419 com a chave, telefone no mesmo conteudo continua barrando" 2
if printf '%s' "$S419" | grep -q "telefone"; then ok=$((ok+1)); echo "    ok   cita 'telefone'"; else falhou=$((falhou+1)); echo "    FALHA sem 'telefone'"; fi
# a declaracao e por repositorio: no config de USUARIO ela nao vale
rm -f "$R419/.rainforest/config.json"
CFGU419="$SANDBOX_DATA/config.json"; BKU419=""
[ -f "$CFGU419" ] && BKU419="$(cat "$CFGU419")"
printf '{"visibilidade-repo":"privada"}' > "$CFGU419"
g419 "$R419" "$R419/docs/x.md" "$CONT419"
confere419 "419 chave no config de usuario nao libera" 2
if [ -n "$BKU419" ]; then printf '%s' "$BKU419" > "$CFGU419"; else rm -f "$CFGU419"; fi
# 5. valor invalido
printf '{"visibilidade-repo":"publica"}' > "$R419/.rainforest/config.json"
g419 "$R419" "$R419/docs/x.md" "$CONT419"
confere419 "419 chave com valor 'publica' e invalida: barra" 2
# gh dizendo publica prevalece sobre a declaracao
printf '{"visibilidade-repo":"privada"}' > "$R419/.rainforest/config.json"
git -C "$R419" remote set-url origin "https://github.com/test/p419.git"
PUB419=$(PAY_CWD="$(esc "$R419")" pay Write "$(esc "$R419/docs/x.md")" "$CONT419")
printf '%s' "$PUB419" | env HOME="$H419" RFM_ROOT="$SANDBOX_DATA" GH_RESPONSE='{"isPrivate":false}' RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" > /dev/null 2>&1; RC419=$?
S419=""; confere419 "419 gh diz publica: a declaracao e ignorada" 2
# remoto GitHub com o gh fora do ar (SEM_REDE): desconhecida, e a declaracao nao vale
g419 "$R419" "$R419/docs/x.md" "$CONT419"
confere419 "419 remoto GitHub sem rede: a declaracao nao libera" 2

# Achado 1 da emenda: o filtro de `termo-privado` rodava dentro de `bloqueia()`, que
# saia 0 quando o arquivo ficava sem achado -- e os arquivos/edits SEGUINTES nunca
# eram examinados. Remoto fora do GitHub + declaracao privada de novo.
git -C "$R419" remote set-url origin "https://gitlab.example.invalid/x/y.git"
printf '{"visibilidade-repo":"privada"}' > "$R419/.rainforest/config.json"
printf '%s\n' "$CONT419" > "$R419/docs/a1.md"
printf 'contato %s\n' "$TEL419" > "$R419/docs/b2.md"
git -C "$R419" add docs/a1.md docs/b2.md
S419=$(PAY_CWD="$(esc "$R419")" payBash 'git commit -m x' "$(esc "$R419")" | env HOME="$H419" RFM_ROOT="$SANDBOX_DATA" RAINFOREST_GATE_SEM_REDE=1 node "$GATE" 2>&1); RC419=$?
confere419 "419 commit com termo num arquivo e telefone noutro barra" 2
git -C "$R419" rm --cached -q docs/a1.md docs/b2.md
S419=$(PAY_CWD="$(esc "$R419")" payMulti "$(esc "$R419")/docs/m1.md" "x" "$CONT419" "$(esc "$R419")/docs/m2.md" "x" "contato $TEL419" | env HOME="$H419" RFM_ROOT="$SANDBOX_DATA" RAINFOREST_GATE_SEM_REDE=1 node "$GATE" 2>&1); RC419=$?
confere419 "419 MultiEdit termo primeiro e telefone depois barra" 2
# Achado 4: credencial na URL do remoto GitHub nao pode esconder o remoto.
for U419 in "https://tok""en@github.com/test/p419.git" "https://user:x@github.com/test/p419" "ssh://git@github.com/test/p419.git" "ssh://git@ssh.github.com:443/test/p419.git" "ssh://git@github.com:22/test/p419"; do
  git -C "$R419" remote set-url origin "$U419"
  g419 "$R419" "$R419/docs/x.md" "$CONT419"
  confere419 "419 remoto GitHub com usuario na URL ($(printf '%s' "$U419" | sed 's|//[^@]*@|//***@|')): a declaracao nao libera" 2
done
if printf '%s' "$S419" | grep -q "visibilidade-repo"; then falhou=$((falhou+1)); echo "    FALHA remoto GitHub: a mensagem sugere 'visibilidade-repo'"; else ok=$((ok+1)); echo "    ok   remoto GitHub: mensagem nao sugere 'visibilidade-repo'"; fi

echo
echo "== (#702) texto de gh issue/gh pr em repositorio publico =="
# Lista privada de teste com termo SINTETICO, em HOME de caixa de areia.
H702="$RAIZ/home702"; mkdir -p "$H702/.rainforest"
printf '%s\n' "termo702" > "$H702/.rainforest/termos-proibidos.txt"
D702="$RAIZ/dados702"; mkdir -p "$D702"
mk702() { # dir, url do remoto
  git init -q "$1"; git -C "$1" config user.email t@t; git -C "$1" config user.name t; git -C "$1" config commit.gpgsign false
  echo x > "$1/ok.md"; git -C "$1" add ok.md; git -C "$1" commit -qm base
  git -C "$1" remote add origin "$2"
}
R702="$RAIZ/r702"; mk702 "$R702" "https://github.com/dono/publico.git"
R702P="$RAIZ/r702p"; mk702 "$R702P" "https://github.com/dono/priv.git"
printf 'corpo com termo702 no meio\n' > "$R702/corpo.md"
printf 'rainforest-gate: dados-de-exemplo\nlinha com termo702\n' > "$R702/corpo2.md"
CORPO_ABS="$(esc "$R702")/corpo.md"
pay702() { # tool_name, cwd, command
  node -e 'const [t,c,cmd]=process.argv.slice(1);console.log(JSON.stringify({cwd:c,hook_event_name:"PreToolUse",tool_name:t,tool_input:{command:cmd}}))' "$1" "$2" "$3"
}
GH702="node $SANDBOX_BIN/gh"
confere702() { # nome, exit esperado, GH_RESPONSE, tool_name, cwd, command
  rm -f "$D702/cache-visibilidade-repo.json"
  local p s rc
  p=$(pay702 "$4" "$(esc "$5")" "$6")
  s=$(printf '%s' "$p" | env -u GH_REPO ${SESSAO_GH_REPO:+GH_REPO="$SESSAO_GH_REPO"} HOME="$H702" RFM_ROOT="$D702" GH_RESPONSE="$3" RAINFOREST_GH="$GH702" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" 2>&1); rc=$?
  S702="$s"
  if [ "$rc" = "$2" ]; then ok=$((ok+1)); echo "  ok   702 $1 (exit $rc)"
  else falhou=$((falhou+1)); echo "  FALHA 702 $1: esperava $2, veio $rc"; echo "$s" | sed 's/^/         /' | head -10; fi
}
PUB='{"isPrivate":false}'; PRIV='{"isPrivate":true}'
# Caminho relativo com contrabarra so existe no Windows; no Linux a mesma forma usa /.
barra_rel() { case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) printf '%s' "$1" ;; *) printf '%s' "${1//\\//}" ;; esac; }

# Tarefa 1
confere702 "issue create --body-file com termo em repo publico barra" 2 "$PUB" Bash "$R702" 'gh issue create --title t --body-file corpo.md'
if printf '%s' "$S702" | grep -q "\[termo-privado\]" && printf '%s' "$S702" | grep -q "Comando: gh issue create"; then ok=$((ok+1)); echo "  ok   702 mensagem cita [termo-privado] e Comando: gh issue create"
else falhou=$((falhou+1)); echo "  FALHA 702 mensagem sem [termo-privado] ou sem Comando:"; echo "$S702" | head -10; fi
confere702 "issue create --body-file em repo privado passa" 0 "$PRIV" Bash "$R702" 'gh issue create --title t --body-file corpo.md'
confere702 "--body com termo barra" 2 "$PUB" Bash "$R702" 'gh issue create --title t --body "x termo702"'
confere702 "--title com termo barra" 2 "$PUB" Bash "$R702" 'gh issue create --title "termo702" --body x'
confere702 "-F com termo barra" 2 "$PUB" Bash "$R702" 'gh issue create --title t -F corpo.md'
confere702 "--body-file= com termo barra" 2 "$PUB" Bash "$R702" 'gh issue create --title t --body-file=corpo.md'
confere702 "--body-file com caminho absoluto barra" 2 "$PUB" Bash "$R702" "gh issue create --title t --body-file $CORPO_ABS"
confere702 "heredoc que cria o --body-file barra" 2 "$PUB" Bash "$R702" $'cat > novo.md <<\'EOF\' && gh pr create --title t --body-file novo.md\nx termo702\nEOF'
confere702 "issue comment --body-file barra" 2 "$PUB" Bash "$R702" 'gh issue comment 5 --body-file corpo.md'
confere702 "pr comment -b barra" 2 "$PUB" Bash "$R702" 'gh pr comment 5 -b termo702'
confere702 "pr merge --squash --body barra" 2 "$PUB" Bash "$R702" 'gh pr merge 5 --squash --body termo702'
confere702 "pr merge -s --body barra (-s e booleana)" 2 "$PUB" Bash "$R702" 'gh pr merge 5 -s --body termo702'
confere702 "pr merge -t (subject) barra" 2 "$PUB" Bash "$R702" 'gh pr merge 5 -t termo702'
confere702 "pr review --comment -b barra" 2 "$PUB" Bash "$R702" 'gh pr review 5 --comment -b termo702'
confere702 "issue edit --title barra" 2 "$PUB" Bash "$R702" 'gh issue edit 5 --title termo702'
confere702 "marcador dados-de-exemplo nao isenta corpo de gh" 2 "$PUB" Bash "$R702" 'gh issue create --title t --body-file corpo2.md'
confere702 "PowerShell com --body-file barra" 2 "$PUB" PowerShell "$R702" 'gh issue create --title t --body-file corpo.md'
confere702 "issue view passa" 0 "$PUB" Bash "$R702" 'gh issue view 12'
confere702 "pr list passa" 0 "$PUB" Bash "$R702" 'gh pr list'
confere702 "--body-file com variavel passa (ilegivel)" 0 "$PUB" Bash "$R702" 'gh issue create --title t --body-file $f'
confere702 "--body com subst de comando passa (ilegivel)" 0 "$PUB" Bash "$R702" 'gh issue create --title t --body "$(cat x)"'
confere702 "texto limpo passa" 0 "$PUB" Bash "$R702" 'gh issue create --title ok --body limpo'
: > "$GH_INVOCATIONS"
confere702 "issue view nao consulta visibilidade" 0 "$PUB" Bash "$R702" 'gh issue view 12'
if grep -q "repo" "$GH_INVOCATIONS"; then falhou=$((falhou+1)); echo "  FALHA 702 issue view consultou gh repo view: $(tr '\n' ' ' < "$GH_INVOCATIONS")"
else ok=$((ok+1)); echo "  ok   702 issue view sem invocacao de repo view"; fi

# Tarefa 2: destino pelo --repo, com o duble que responde pelo nome
GH702="node $SANDBOX_BIN/gh-por-nome"
confere702 "--repo dono/publico a partir de cwd privado barra" 2 "" Bash "$R702P" 'gh issue create --repo dono/publico --title termo702 --body x'
confere702 "-R dono/priv a partir de cwd publico passa" 0 "" Bash "$R702" 'gh issue create -R dono/priv --title termo702 --body x'
confere702 "--repo= fora de repo git barra" 2 "" Bash "$FORA" 'gh issue create --repo=dono/publico --title termo702 --body x'
confere702 "sem --repo fora de repo git passa" 0 "" Bash "$FORA" 'gh issue create --title termo702 --body x'
confere702 "--repo com URL a partir de cwd privado barra" 2 "" Bash "$R702P" 'gh issue create --repo https://github.com/dono/publico --title termo702 --body x'
confere702 "--repo com variavel a partir de cwd privado barra" 2 "" Bash "$R702P" 'gh issue create --repo $R --title termo702 --body x'
GH702="node $SANDBOX_BIN/gh"

# Tarefa 4: cwd do segmento e GH_REPO (revisao de seguranca de 2026-11-13)
GH702="node $SANDBOX_BIN/gh-por-nome"
R702E="$(esc "$R702")"; R702PE="$(esc "$R702P")"
confere702 "cd para repo publico antes do gh barra" 2 "" Bash "$R702P" "cd $R702E && gh issue create --title termo702 --body x"
confere702 "cd para repo privado antes do gh passa" 0 "" Bash "$R702" "cd $R702PE && gh issue create --title termo702 --body x"
confere702 "cd com variavel antes do gh barra (incerto)" 2 "" Bash "$R702P" 'cd $X && gh issue create --title termo702 --body x'
# #752: em `echo a >| cd X` o `cd` e o nome do arquivo do `>|`; o shell fica no repo publico.
confere702 "752-pd1 >| cd repo privado nao move: destino publico barra" 2 "" Bash "$R702" "echo a >| cd $R702PE; gh issue create --title termo702 --body x"
confere702 "752-pd2 cd repo privado >| /dev/null move: passa" 0 "" Bash "$R702" "cd $R702PE >| /dev/null; gh issue create --title termo702 --body x"
# Volta 1 do revisor: o `>|` no fim do proprio `gh`.
confere702 "752-pd3 cd repo publico e gh com >| no fim barra" 2 "" Bash "$R702P" "cd $R702E && gh issue create --title termo702 --body x >| out.txt"
confere702 "752-pd4 cd repo privado e gh com >| no fim passa" 0 "" Bash "$R702" "cd $R702PE && gh issue create --title termo702 --body x >| out.txt"
confere702 "GH_REPO publico no prefixo barra" 2 "" Bash "$R702P" 'GH_REPO=dono/publico gh issue create --title termo702 --body x'
confere702 "export GH_REPO privado a partir de cwd privado passa" 0 "" Bash "$R702P" 'export GH_REPO=dono/priv; gh issue create --title termo702 --body x'
confere702 "export GH_REPO privado a partir de cwd publico barra (mencao so aperta)" 2 "" Bash "$R702" 'export GH_REPO=dono/priv; gh issue create --title termo702 --body x'
confere702 "GH_REPO privado so citado num echo nao libera cwd publico" 2 "" Bash "$R702" 'echo GH_REPO=dono/priv; gh issue create --title termo702 --body x'
confere702 "GH_REPO privado no prefixo libera cwd publico" 0 "" Bash "$R702" 'GH_REPO=dono/priv gh issue create --title termo702 --body x'
confere702 "GH_REPO privado no prefixo com env -u nao libera cwd publico" 2 "" Bash "$R702" 'env -u X GH_REPO=dono/priv gh issue create --title termo702 --body x'
SESSAO_GH_REPO=dono/publico confere702 "GH_REPO publico da sessao com mencao privada antes barra" 2 "" Bash "$R702P" 'export GH_REPO=dono/priv; gh issue create --title termo702 --body x'
mkdir -p "$R702P/sub"; printf 'nada
' > "$R702P/corpo.md"
confere702 "segmento repetido le o --body-file de cada cwd" 2 "" Bash "$R702P" "cd $R702PE && gh issue create --title t --body-file corpo.md; cd $R702E && gh issue create --title t --body-file corpo.md"
confere702 "GH_REPO repetido no prefixo, um publico, barra" 2 "" Bash "$R702P" 'GH_REPO=dono/priv GH_REPO=dono/publico gh issue create --title termo702 --body x'
confere702 "segmento gh repetido em cwd privado e publico barra" 2 "" Bash "$R702P" "cd $R702PE && gh issue create --title termo702 --body x; cd $R702E && gh issue create --title termo702 --body x"
confere702 "GH_REPO publico depois do gh nao conta" 0 "" Bash "$R702P" 'gh issue create --title termo702 --body x; export GH_REPO=dono/publico'
confere702 "PowerShell \$env:GH_REPO publico barra" 2 "" PowerShell "$R702P" '$env:GH_REPO = "dono/publico"; gh issue create --title termo702 --body x'
GH702="node $SANDBOX_BIN/gh"

# Revisao 1 do fluxo gate-publicacao-gh (2026-11-13): achados com payload real
confere702 "gh na linha depois de heredoc com aspas barra" 2 "$PUB" Bash "$R702" $'cat > n.md <<\'EOF\'\nlimpo\nEOF\ngh issue create --title termo702 --body x'
confere702 "heredoc com termo e gh --body-file na linha seguinte barra" 2 "$PUB" Bash "$R702" $'cat > n.md <<\'EOF\'\ntermo702\nEOF\ngh pr create --title t --body-file n.md'
printf 'texto limpo\n' > "$R702/limpo.md"
confere702 "heredoc reescreve --body-file existente e limpo barra" 2 "$PUB" Bash "$R702" $'cat > limpo.md <<\'EOF\' && gh issue create --title t --body-file limpo.md\ntermo702 novo\nEOF'
confere702 "bash -c com gh barra" 2 "$PUB" Bash "$R702" 'bash -c "gh issue create --title t --body termo702"'
confere702 "sh -c com gh barra" 2 "$PUB" Bash "$R702" "sh -c 'gh pr comment 5 -b termo702'"
confere702 "eval com gh barra" 2 "$PUB" Bash "$R702" 'eval "gh issue create --title termo702 --body x"'
confere702 "--body com heredoc em subst de comando barra" 2 "$PUB" Bash "$R702" $'gh pr create --title t --body "$(cat <<\'EOF\'\ntermo702 aqui\nEOF\n)"'
confere702 "--body com crase de markdown barra" 2 "$PUB" Bash "$R702" "gh issue create --title t --body 'veja \`termo702\` aqui'"
confere702 "--body-file - com heredoc barra" 2 "$PUB" Bash "$R702" $'gh issue create --title t --body-file - <<\'EOF\'\ntermo702\nEOF'
confere702 "PowerShell here-string com --body-file barra" 2 "$PUB" PowerShell "$R702" $'@\'\ntermo702\n\'@ | Set-Content x.md; gh issue create --title t --body-file x.md'
confere702 "pr close --comment barra" 2 "$PUB" Bash "$R702" 'gh pr close 5 --comment termo702'
confere702 "issue reopen -c barra" 2 "$PUB" Bash "$R702" 'gh issue reopen 5 -c termo702'
confere702 "pr close -c limpo passa" 0 "$PUB" Bash "$R702" 'gh pr close 5 -c limpo'
confere702 "pr review -c booleana com corpo limpo passa" 0 "$PUB" Bash "$R702" 'gh pr review 5 -c -b limpo'
GH702="node $SANDBOX_BIN/gh-por-nome"
confere702 "gh entre chaves em cwd privado barra (cwd incerto, falso positivo aceito)" 2 "" Bash "$R702P" '{ gh issue create --title termo702 --body x; }'
# #724 (zerar-issues-17): GH_REPO na continuacao da linha que abre o heredoc nao some na mascara.
confere702 "#724 GH_REPO na continuacao da linha do heredoc barra (controle: a mascara aqui so aperta)" 2 "" Bash "$R702P" $'cat <<\x27A\x27 \\\n> /dev/null; export GH_REPO=dono/publico; gh issue create --title termo702 --body x\nx\nA'
GH702="node $SANDBOX_BIN/gh"

# Revisao 2 e Q2 A do Luis (2026-11-13): o comando inteiro conta como texto
confere702 "here-string PowerShell com apostrofo e --body-file barra" 2 "$PUB" PowerShell "$R702" $'@\'\nit\'s termo702\n\'@ | Set-Content n.md\ngh issue create --title t --body-file n.md'
confere702 "apostrofo escapado no bash antes do gh barra" 2 "$PUB" Bash "$R702" "echo it\'s; gh issue create --title termo702 --body x"
confere702 "printf em pipe para -F - barra" 2 "$PUB" Bash "$R702" "printf 'termo702' | gh issue comment 3 -F -"
confere702 "here-string do bash para -F - barra" 2 "$PUB" Bash "$R702" 'gh issue comment 3 -F - <<< "termo702"'
confere702 "variavel literal no mesmo comando barra" 2 "$PUB" Bash "$R702" 'B="termo702 aqui"; gh issue create --title t --body "$B"'
confere702 "variavel PowerShell com here-string barra" 2 "$PUB" PowerShell "$R702" $'$b = @\'\ntermo702\n\'@; gh issue create --title t --body $b'
confere702 "variavel literal limpa passa" 0 "$PUB" Bash "$R702" 'B="limpo"; gh issue create --title t --body "$B"'
GH702="node $SANDBOX_BIN/gh-por-nome"
RT702="$RAIZ/termo702-pub"; mk702 "$RT702" "https://github.com/dono/outro.git"
RT702P="$RAIZ/termo702-dir/priv"; mkdir -p "$RAIZ/termo702-dir"; mk702 "$RT702P" "https://github.com/dono/priv.git"
confere702 "termo so no caminho do cd para repo publico barra (falso positivo aceito)" 2 "" Bash "$R702P" "cd $(esc "$RT702") && gh issue create --title ok --body limpo"
confere702 "termo so no caminho do cd para repo privado passa" 0 "" Bash "$R702" "cd $(esc "$RT702P") && gh issue create --title ok --body limpo"
confere702 "pwsh -Command com gh e opção ilegível antes barra" 2 "$PUB" Bash "$R702" 'pwsh -wd a$X -Command "gh issue create --title t --body termo702"'
confere702 "cd dentro de bash -c para repo publico barra" 2 "" Bash "$R702P" "bash -c \"cd $R702E && gh issue create --title termo702 --body x\""
confere702 "cd antes de bash -c para repo publico barra" 2 "" Bash "$R702P" "cd $R702E && bash -c \"gh issue create --title termo702 --body x\""
confere702 "cd dentro de bash -c para repo privado passa" 0 "" Bash "$R702" "bash -c \"cd $R702PE && gh issue create --title termo702 --body x\""
confere702 "GH_REPO privado no prefixo depois de heredoc passa em cwd publico" 0 "" Bash "$R702" $'cat > n.md <<\'EOF\'\nlimpo\nEOF\nGH_REPO=dono/priv gh issue create --title termo702 --body x'
GH702="node $SANDBOX_BIN/gh"
# Revisao 3 (2026-11-13, rodada extra liberada pelo Luis)
GH702="node $SANDBOX_BIN/gh-por-nome"
confere702 "URL de Issue publica a partir de cwd privado barra" 2 "" Bash "$R702P" 'gh issue comment https://github.com/dono/publico/issues/3 --body termo702'
confere702 "URL de PR publico a partir de cwd privado barra" 2 "" Bash "$R702P" 'gh pr merge https://github.com/dono/publico/pull/5 --squash --body termo702'
confere702 "URL de Issue privada a partir de cwd publico barra (a URL soma, o pior decide)" 2 "" Bash "$R702" 'gh issue comment https://github.com/dono/priv/issues/3 --body termo702'
confere702 "URL privada em valor de flag nao libera cwd publico" 2 "" Bash "$R702" 'gh issue create --label https://github.com/dono/priv/issues/1 --title termo702 --body x'
confere702 "URL privada de Issue a partir de cwd privado passa" 0 "" Bash "$R702P" 'gh issue comment https://github.com/dono/priv/issues/3 --body termo702'
confere702 "URL publica no segundo posicional a partir de cwd privado barra" 2 "" Bash "$R702P" 'gh issue close 3 https://github.com/dono/publico/issues/3 --comment termo702'
confere702 "URL do GitHub ilegivel falha fechada" 2 "" Bash "$R702P" 'gh issue comment https://user@github.com:99999999/x --body termo702'
confere702 "URL com usuario e porta le o host" 2 "" Bash "$R702P" 'gh issue comment https://u@github.com:443/dono/publico/issues/3 --body termo702'
confere702 "URL com .. no caminho falha fechada" 2 "" Bash "$R702P" 'gh issue comment https://github.com/dono/priv/../publico/issues/3 --body termo702'
confere702 "URL com %2e no caminho falha fechada" 2 "" Bash "$R702P" 'gh issue comment https://github.com/dono/priv/%2e%2e/publico/issues/3 --body termo702'
GH702="node $SANDBOX_BIN/gh"
confere702 "issue new e apelido de create e barra" 2 "$PUB" Bash "$R702" 'gh issue new --title termo702 --body x'
confere702 "pr new e apelido de create e barra" 2 "$PUB" Bash "$R702" 'gh pr new --title t --body termo702'
confere702 "issue new com e-mail no corpo barra" 2 "$PUB" Bash "$R702" "gh issue new --title t --body 'fale com fulano@empresa.com.br'"
confere702 "--body-file com caminho de home passa" 0 "$PUB" Bash "$R702" 'gh pr create --title Fix --body-file C:/Users/Fulano/AppData/Local/Temp/x/body.md'
confere702 "--author-email no merge passa" 0 "$PUB" Bash "$R702" 'gh pr merge 5 --squash --author-email fulano@empresa.com.br'
confere702 "e-mail no valor de --body ainda barra" 2 "$PUB" Bash "$R702" "gh issue create --title t --body 'fale com fulano@empresa.com.br'"
confere702 "gh perdido na segmentacao le o --body-file" 2 "$PUB" Bash "$R702" "echo it\'s; gh issue create --title t -F corpo.md"
# Revisao 4 (2026-11-13): continuacao do PowerShell, gh perdido depois de outro, corpo embutido com todos os detectores
GH702="node $SANDBOX_BIN/gh-por-nome"
confere702 "continuacao do PowerShell com --repo publico na linha de baixo barra" 2 "" PowerShell "$R702P" $'gh issue create --title "Fix" `\n  --repo dono/publico --body "termo702"'
confere702 "continuacao do PowerShell com --repo privado na linha de baixo passa" 0 "" PowerShell "$R702P" $'gh issue create --title "termo702" `\n  --repo dono/priv --body x'
GH702="node $SANDBOX_BIN/gh"
confere702 "continuacao do PowerShell com --body-file na linha de baixo barra" 2 "$PUB" PowerShell "$R702" $'gh issue create --title "Fix" `\r\n  --body-file corpo.md'
confere702 "gh perdido depois de outro gh achado barra" 2 "$PUB" Bash "$R702" "gh issue close 1 --comment ok; echo it\'s; gh issue comment 3 -F corpo.md"
confere702 "JID em heredoc do --body-file barra" 2 "$PUB" Bash "$R702" $'cat > n.md <<\'EOF\'\nveja 5511999998888@s.whatsapp.net\nEOF\ngh issue create --title t --body-file n.md'
mkdir -p "$R702/sp"; printf 'termo702\n' > "$R702/sp/a b.md"
confere702 "rede le --body-file entre aspas com espaco" 2 "$PUB" Bash "$R702" "echo it\'s; gh issue create --title t --body-file \"sp/a b.md\""
GH702="node $SANDBOX_BIN/gh-por-nome"
confere702 "crase e quebra dentro de aspas simples no PowerShell nao libera cwd publico" 2 "" PowerShell "$R702" $'gh issue create --title \'a`\n--repo dono/priv\' --body termo702'
confere702 "contrabarra e quebra no bash com --repo privado passa" 0 "" Bash "$R702" $'gh \\\nissue create --repo dono/priv --title termo702 --body x'
GH702="node $SANDBOX_BIN/gh"
GH702="node $SANDBOX_BIN/gh"
confere702 "gh partido por contrabarra e perdido pela segmentacao barra" 2 "$PUB" Bash "$R702" $'echo it\\\'s; gh \\\nissue comment 3 -F corpo.md'
confere702 "termo partido por contrabarra e quebra barra" 2 "$PUB" Bash "$R702" $'gh issue create --title termo\\\n702 --body x'
confere702 "gh partido por contrabarra e quebra barra" 2 "$PUB" Bash "$R702" $'g\\\nh issue create --title termo702 --body x'
GH702="node $SANDBOX_BIN/gh-por-nome"
confere702 "702 rede pega gh perdido com flag entre familia e verbo" 2 "" Bash "$R702P" $'echo it\\\'s; gh issue --repo dono/publico comment 3 --body termo702'
confere702 "702 rede pega gh perdido com familia entre aspas" 2 "" Bash "$R702P" $'echo it\\\'s; gh "issue" create --repo dono/publico --title t --body termo702'
confere702 "702 flag entre familia e verbo com destino privado passa" 0 "" Bash "$R702P" 'gh issue --repo dono/priv comment 3 --body termo702'
GH702="node $SANDBOX_BIN/gh"
# Revisão de segurança da rodada 6: hífens repetidos entre família e verbo davam
# retrocesso exponencial na regex da rede (40 repetições bastavam para travar).
P702R=$(pay702 Bash "$(esc "$R702")" "gh issue$(printf ' ---a%.0s' $(seq 1 40)) x")
printf '%s' "$P702R" | env -u GH_REPO HOME="$H702" RFM_ROOT="$D702" RAINFOREST_GH="$GH702" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" timeout 20 node "$GATE" > /dev/null 2>&1; RC702R=$?
if [ "$RC702R" = 0 ]; then ok=$((ok+1)); echo "  ok   702 rede termina com hifens repetidos entre familia e verbo"
else falhou=$((falhou+1)); echo "  FALHA 702 rede travou ou barrou com hifens repetidos (exit $RC702R; 124 = timeout)"; fi
echo
echo "== (#707) gh api, gh release e gh gist =="
# Mesma caixa de areia da #702 (termo702 na lista, gh falso de visibilidade).
# Cada forma da matriz do design sai 2 com GH_RESPONSE publico e 0 com privado.
printf 'notas com termo702\n' > "$R702P/notas.md"
printf '{"body":"termo702"}\n' > "$R702P/corpo.json"
printf 'gist com termo702\n' > "$R702P/a.md"
printf 'gist sem nada\n' > "$R702P/b.md"
printf 'corpo com termo702\n' > "$R702P/corpo.md"
node -e 'require("fs").writeFileSync(process.argv[1], Buffer.concat([Buffer.from([0xff,0xfe]), Buffer.from("corpo utf16 termo702\n","utf16le")]))' "$(esc "$R702P")/u16.md"
printf 'corpo no home com termo702\n' > "$H702/x.md"
par707() { # nome, cwd, command: publico sai 2, privado sai 0
  confere702 "707 $1 (publico)" 2 "$PUB" Bash "$2" "$3"
  confere702 "707 $1 (privado)" 0 "$PRIV" Bash "$2" "$3"
}
par707 "api -f" "$R702P" 'gh api repos/dono/x/issues/3/comments -f body=termo702'
par707 "api --raw-field" "$R702P" 'gh api repos/dono/x/issues/3/comments --raw-field body=termo702'
par707 "api -F" "$R702P" 'gh api repos/dono/x/issues/3/comments -F body=termo702'
par707 "api --field" "$R702P" 'gh api repos/dono/x/issues/3/comments --field body=termo702'
par707 "api -F @arquivo" "$R702P" 'gh api repos/dono/x/issues/3/comments -F body=@corpo.md'
par707 "api --input" "$R702P" 'gh api repos/dono/x/issues --input corpo.json'
par707 "api :owner/:repo pelo cwd" "$R702P" 'gh api -X PATCH repos/:owner/:repo/issues/3 -f body=termo702'
# `{owner}` quebra o segmento no leitor de cwd (chave = grupo), que marca incerto: barra
# mesmo no privado. Custo aceito no design (falha fechada); no publico sai 2.
confere702 "707 api {owner}/{repo} no publico barra" 2 "$PUB" Bash "$R702P" 'gh api -X PATCH repos/{owner}/{repo}/issues/3 -f body=termo702'
par707 "api -XPOST colado" "$R702P" 'gh api -XPOST repos/dono/x/issues -f title=termo702'
par707 "api URL completa" "$R702P" 'gh api https://api.github.com/repos/dono/x/issues -f title=termo702'
par707 "release create --notes" "$R702P" 'gh release create v1 --notes termo702'
par707 "release create -n" "$R702P" 'gh release create v1 -n termo702'
par707 "release create --notes-file" "$R702P" 'gh release create v1 --notes-file notas.md'
par707 "release create -F" "$R702P" 'gh release create v1 -F notas.md'
par707 "release create --title" "$R702P" 'gh release create v1 --title termo702'
par707 "release create -t" "$R702P" 'gh release create v1 -t termo702'
par707 "release create -p nao engole -n" "$R702P" 'gh release create v1 -p -n termo702'
par707 "release create -d nao engole --notes" "$R702P" 'gh release create v1 -d --notes termo702'
par707 "release edit --notes" "$R702P" 'gh release edit v1 --notes termo702'
par707 "release edit -F" "$R702P" 'gh release edit v1 -F notas.md'
par707 "release edit --title" "$R702P" 'gh release edit v1 --title termo702'
par707 "release -R publico" "$R702P" 'gh release create v1 -R dono/x -n termo702'
# Gist: o destino e o --public, nao o repositorio (GH_RESPONSE privado).
confere702 "707 gist --public com arquivo barra" 2 "$PRIV" Bash "$R702P" 'gh gist create --public a.md'
confere702 "707 gist -p -d barra" 2 "$PRIV" Bash "$R702P" 'gh gist create -p -d termo702 b.md'
confere702 "707 gist secreto passa" 0 "$PUB" Bash "$R702P" 'gh gist create a.md'
confere702 "707 gist -d sem --public passa" 0 "$PUB" Bash "$R702P" 'gh gist create -d termo702 b.md'
confere702 "707 api gists public=true barra" 2 "$PRIV" Bash "$R702P" "gh api gists -f public=true -f 'files[a.md][content]=termo702'"
confere702 "707 api gists sem public passa" 0 "$PUB" Bash "$R702P" "gh api gists -f 'files[a.md][content]=termo702'"
# graphql: so mutation escreve; destino desconhecido barra com termo.
confere702 "707 graphql mutation barra" 2 "$PRIV" Bash "$R702P" "gh api graphql -f query='mutation { addComment(input:{body:\"termo702\"}) { clientMutationId } }'"
confere702 "707 graphql query de leitura passa" 0 "$PUB" Bash "$R702P" "gh api graphql -f query='query { search(query:\"termo702\", type:ISSUE, first:1) { issueCount } }'"
# D4: BOM e til.
confere702 "707 --body-file UTF-16LE com BOM barra" 2 "$PUB" Bash "$R702P" 'gh issue create --title t --body-file u16.md'
confere702 "707 --body-file ~/x.md barra" 2 "$PUB" Bash "$R702P" 'gh issue create --title t --body-file ~/x.md'
confere702 "707 --notes-file UTF-16LE com BOM barra" 2 "$PUB" Bash "$R702P" 'gh release create v1 --notes-file u16.md'
# Leitura nao barra.
confere702 "707 api GET passa" 0 "$PUB" Bash "$R702P" 'gh api repos/dono/x/issues'
confere702 "707 api -X GET com campo passa" 0 "$PUB" Bash "$R702P" 'gh api -X GET search/issues -f q=termo702'
# Revisão de segurança do 8cb061ed: placeholder misto, gist com corpo de arquivo
# e flag curta com valor grudado.
confere702 "707 api placeholder misto dono/:repo barra no privado" 2 "$PRIV" Bash "$R702P" 'gh api repos/dono/:repo/issues -f body=termo702'
confere702 "707 api placeholder misto :owner/x barra no privado" 2 "$PRIV" Bash "$R702P" 'gh api repos/:owner/x/issues -f body=termo702'
printf '{"public":true,"files":{"a.md":{"content":"termo702"}}}\n' > "$R702P/g.json"
confere702 "707 api gists --input barra (public no arquivo)" 2 "$PRIV" Bash "$R702P" 'gh api gists --input g.json'
confere702 "707 api gists -F @arquivo barra" 2 "$PRIV" Bash "$R702P" "gh api gists -F 'files[a.md][content]=@a.md'"
par707 "api -f grudado" "$R702P" 'gh api repos/dono/x/issues -fbody=termo702'
par707 "api -F @ grudado" "$R702P" 'gh api repos/dono/x/issues -Fbody=@corpo.md'
# pflag desagrupa: -i booleana antes da flag de valor, e -f=valor perde o =.
par707 "api -i agrupado com -f" "$R702P" 'gh api repos/dono/x/issues -ifbody=termo702'
par707 "api -f=valor" "$R702P" 'gh api repos/dono/x/issues -f=body=termo702'
par707 "api -iXPOST agrupado" "$R702P" 'gh api -iXPOST repos/dono/x/issues -f title=termo702'
confere702 "707 api grupo com letra desconhecida barra (falha fechada)" 2 "$PRIV" Bash "$R702P" 'gh api repos/dono/x/issues -zfbody=termo702'
confere702 "707 api -i sozinho de leitura passa" 0 "$PUB" Bash "$R702P" 'gh api -i repos/dono/x/issues'
# pflag: flag de valor sem valor colado consome o proximo token, mesmo com -.
par707 "api -p consome -XGET" "$R702P" 'gh api repos/dono/x/issues -f body=termo702 -p -XGET'
par707 "api -p consome -iXGET" "$R702P" 'gh api repos/dono/x/issues -f body=termo702 -p -iXGET'
par707 "api -q consome -XGET" "$R702P" 'gh api repos/dono/x/issues -f body=termo702 -q -XGET'
par707 "api --jq consome --method=GET" "$R702P" 'gh api repos/dono/x/issues -f body=termo702 --jq --method=GET'
par707 "api campo -X=GET nao e metodo" "$R702P" 'gh api repos/dono/x/issues -f -X=GET -f body=termo702'
confere702 "707 api -H consome o token antes do endpoint" 0 "$PUB" Bash "$R702P" 'gh api -H accept:x repos/dono/x/issues'
# Valor de campo com contrabarra nao vira metodo depois de tirar a contrabarra.
par707 "api campo \\-X=GET nao e metodo" "$R702P" "gh api repos/dono/x/issues -f '\\-X=GET' -f body=termo702"
confere702 "707 api graphql -F query=@arquivo barra (destino desconhecido)" 2 "$PRIV" Bash "$R702P" "gh api graphql -F query=@corpo.md"
# Contrabarra fora de aspas some antes do gh ver o token; $'...' se decodifica.
par707 "api \\-f fora de aspas" "$R702P" 'gh api repos/dono/x/issues \-f body=termo702'
par707 "a\\pi esconde a familia" "$R702P" 'gh a\pi repos/dono/x/issues -f body=termo702'
par707 "rel\\ease esconde a familia" "$R702P" 'gh rel\ease create v1 -n termo702'
confere702 "707 graphql mut\\ation barra" 2 "$PRIV" Bash "$R702P" 'gh api graphql -f query=mut\ation{termo702}'
confere702 "707 gist \\--public barra" 2 "$PRIV" Bash "$R702P" 'gh gist create \--public a.md'
confere702 "707 gist \$'--public' barra" 2 "$PRIV" Bash "$R702P" "gh gist create \$'--public' a.md"
confere702 "707 gist \$'\\x2dp' barra" 2 "$PRIV" Bash "$R702P" "gh gist create \$'\\x2dp' a.md"
# $'...' no meio do token: segmento ilegivel, barra com termo (falha fechada).
confere702 "707 gist --\$'public' barra" 2 "$PRIV" Bash "$R702P" "gh gist create --\$'public' a.md"
confere702 "707 gist -\$'p' barra" 2 "$PRIV" Bash "$R702P" "gh gist create -\$'p' a.md"
confere702 "707 a\$'p'i barra" 2 "$PRIV" Bash "$R702P" "gh a\$'p'i repos/dono/x/issues -f body=termo702"
confere702 "707 rel\$'e'ase barra" 2 "$PRIV" Bash "$R702P" "gh rel\$'e'ase create v1 -n termo702"
confere702 "707 ilegivel sem termo passa" 0 "$PUB" Bash "$R702P" "gh a\$'p'i repos/dono/x/issues -f body=ok"
# Aspa escapada fora de aspas nao abre aspa (corte de palavra do bash).
confere702 "707 aspa escapada nao esconde o --public" 2 "$PRIV" Bash "$R702P" "gh gist create \\' --public a.md \\'"
# issue/pr e PowerShell seguem a leitura da base: caminho com contrabarra se le.
confere702 "707 PowerShell issue --body-file .\\corpo.md barra" 2 "$PUB" PowerShell "$R702" "$(barra_rel 'gh issue create --title t --body-file .\corpo.md')"
confere702 "707 PowerShell pr comment -F .\\corpo.md barra" 2 "$PUB" PowerShell "$R702" "$(barra_rel 'gh pr comment 5 -F .\corpo.md')"
confere702 "707 Bash issue --body-file \".\\corpo.md\" barra" 2 "$PUB" Bash "$R702" "$(barra_rel 'gh issue create --title t --body-file ".\corpo.md"')"
confere702 "707 Bash issue --body-file '.\\corpo.md' barra" 2 "$PUB" Bash "$R702" "$(barra_rel "gh issue create --title t --body-file '.\\corpo.md'")"
confere702 "707 Bash pr comment -F \".\\corpo.md\" barra" 2 "$PUB" Bash "$R702" "$(barra_rel 'gh pr comment 5 -F ".\corpo.md"')"
confere702 "707 Bash issue --body-file .\\corpo.md sem aspas barra" 2 "$PUB" Bash "$R702" "$(barra_rel 'gh issue create --title t --body-file .\corpo.md')"
# Revisao 2: PowerShell nas familias novas le o caminho com contrabarra.
confere702 "707 PowerShell release --notes-file .\\notas.md barra" 2 "$PUB" PowerShell "$R702P" "$(barra_rel 'gh release create v1 --notes-file .\notas.md')"
confere702 "707 PowerShell api -F body=@.\\corpo.md barra" 2 "$PUB" PowerShell "$R702P" "$(barra_rel 'gh api repos/dono/x/issues/3/comments -F body=@.\corpo.md')"
# Revisao 2: --public=false e secreto; flag curta agrupada se le letra a letra.
confere702 "707 gist --public=false passa" 0 "$PUB" Bash "$R702P" 'gh gist create --public=false a.md'
confere702 "707 gist -wp barra" 2 "$PRIV" Bash "$R702P" 'gh gist create -wp a.md'
par707 "release -dF agrupado" "$R702P" 'gh release create v1 -dF notas.md'
par707 "release -pF agrupado" "$R702P" 'gh release create v1 -pF notas.md'
par707 "release -pn agrupado" "$R702P" 'gh release create v1 -pn termo702'
confere702 "707 release view passa" 0 "$PUB" Bash "$R702P" 'gh release view v1'
confere702 "707 api sem termo passa" 0 "$PUB" Bash "$R702P" 'gh api repos/dono/x/issues -f title=ok'
echo
echo "== (#726) gh api: destino no endpoint =="
# D2 do portaria-publicacao: o nome da conta ou do repositorio de destino no endpoint nao e
# texto publicado; o resto do caminho, a query string e os campos continuam conferidos.
confere702 "726 orgs/<termo>/teams passa" 0 "$PUB" Bash "$R702P" 'gh api orgs/termo702/teams -X POST -f name=x -f privacy=closed'
confere702 "726 users/<termo> passa" 0 "$PUB" Bash "$R702P" 'gh api users/termo702/x -X POST -f a=b'
confere702 "726 repos/<termo>/x publico passa" 0 "$PUB" Bash "$R702P" 'gh api repos/termo702/x/issues -X POST -f title=ok'
confere702 "726 campo de org com termo barra" 2 "$PRIV" Bash "$R702P" 'gh api orgs/termo702/teams -X POST -f description=termo702'
# #761 (revisao-bimestral-dez, D12): convite e filiação a org não publicam texto. O e-mail se monta
# aqui, com a arroba por printf, porque o próprio gate barra e-mail literal em arquivo versionado.
EM761="fulano$(printf "@")termo702.com.br"
confere702 "761-a convite de org por e-mail passa" 0 "$PUB" Bash "$R702P" "gh api -X POST orgs/termo702/invitations -f email=$EM761 -f role=direct_member"
confere702 "761-b filiação a time passa" 0 "$PUB" Bash "$R702P" 'gh api -X PUT orgs/termo702/teams/t/memberships/login -f role=termo702'
confere702 "761-b2 filiação à org passa" 0 "$PUB" Bash "$R702P" 'gh api -X PUT orgs/termo702/memberships/login -f role=termo702'
confere702 "761-d segmento .. no login segue barrando" 2 "$PUB" Bash "$R702P" 'gh api -X PATCH orgs/x/memberships/.. -f description=termo702'
confere702 "761-e segmento %2e%2e no login segue barrando" 2 "$PUB" Bash "$R702P" 'gh api -X PATCH orgs/x/memberships/%2e%2e -f description=termo702'
confere702 "761-c endpoint de org fora dos três segue barrando" 2 "$PUB" Bash "$R702P" 'gh api -X POST orgs/termo702/invitations/x/teams -f description=termo702'
confere702 "726 contents/<termo> no publico barra" 2 "$PUB" Bash "$R702P" 'gh api -X PUT repos/dono/x/contents/termo702.md -f message=ok -f content=eA=='
confere702 "726 query string com termo barra" 2 "$PRIV" Bash "$R702P" "gh api 'orgs/x/teams?q=termo702' -X POST -f name=y"
# Revisao 1: so o token do endpoint se neutraliza; corpo por pipe, <<< e echo > arquivo seguem conferidos.
confere702 "726 corpo por pipe com orgs/<termo> barra" 2 "$PUB" Bash "$R702P" "printf '{\"title\":\"ver orgs/termo702/projects/1\"}' | gh api -X POST repos/dono/x/issues --input -"
confere702 "726 corpo por <<< com users/<termo> barra" 2 "$PUB" Bash "$R702P" "gh api -X POST repos/dono/x/issues --input - <<< '{\"title\":\"users/termo702\"}'"
confere702 "726 echo > arquivo com repos/<termo>/y barra" 2 "$PUB" Bash "$R702P" "echo 'repos/termo702/y' > b726.json && gh api -X POST repos/dono/x/issues --input b726.json"
confere702 "726 corpo anterior igual ao endpoint barra" 2 "$PUB" Bash "$R702P" "printf 'orgs/termo702/teams' | gh api orgs/termo702/teams -X POST --input -"
# Revisao 1, achado 2: so o inicio do endpoint; orgs/users/repos dentro de contents/ e nome de arquivo.
confere702 "726 contents/docs/users/<termo> barra" 2 "$PUB" Bash "$R702P" 'gh api -X PUT repos/dono/x/contents/docs/users/termo702.md -f message=ok -f content=eA=='
confere702 "726 contents/orgs/<termo>/README barra" 2 "$PUB" Bash "$R702P" 'gh api -X PUT repos/dono/x/contents/orgs/termo702/README.md -f message=ok -f content=eA=='
confere702 "726 contents/a/repos/<termo>/b barra" 2 "$PUB" Bash "$R702P" 'gh api -X PUT repos/dono/x/contents/a/repos/termo702/b.md -f message=ok -f content=eA=='
confere702 "726 URL completa de orgs/<termo> passa" 0 "$PUB" Bash "$R702P" 'gh api https://api.github.com/orgs/termo702/teams -X POST -f name=x'
confere702 "726 /orgs/<termo> com barra inicial passa" 0 "$PUB" Bash "$R702P" 'gh api /orgs/termo702/teams -X POST -f name=x'
# Revisao de seguranca do 8d599a1a: endpoint cuja forma crua difere do valor (aspa no meio,
# contrabarra) nao se acha literal; a troca cairia no corpo igual. So token simples se neutraliza.
confere702 "726 endpoint com aspa no meio e corpo igual barra" 2 "$PUB" Bash "$R702P" "printf 'orgs/termo702/teams' | gh api orgs/ter\"mo702\"/teams -X POST --input -"
confere702 "726 endpoint com contrabarra e corpo igual barra" 2 "$PUB" Bash "$R702P" "printf 'orgs/termo702/teams' | gh api orgs/ter\\\\mo702/teams -X POST --input -"
confere702 "726 endpoint entre aspas inteiro passa" 0 "$PUB" Bash "$R702P" "gh api 'orgs/termo702/teams' -X POST -f name=x"
# Revisao 2: UMA contrabarra solta (no caso acima o valor guarda uma contrabarra; aqui o bash a tira).
confere702 "726 endpoint com uma contrabarra e corpo igual barra" 2 "$PUB" Bash "$R702P" 'printf '"'"'orgs/termo702/teams'"'"' | gh api orgs/ter\mo702/teams -X POST --input -'
confere702 "726 endpoint com uma contrabarra e corpo por <<< barra" 2 "$PUB" Bash "$R702P" 'gh api orgs/ter\mo702/teams -X POST --input - <<< '"'"'orgs/termo702/teams'"'"
confere702 "726 endpoint depois de corpo sem termo por pipe passa" 0 "$PUB" Bash "$R702P" "printf 'x' | gh api orgs/termo702/teams -X POST --input -"
# Revisao 3 (preexistente): o endpoint decodificado tambem se confere; o termo escondido por
# contrabarra ou aspa no nome do arquivo publicado barra. O destino ofuscado continua passando.
confere702 "726 contents com contrabarra no nome do arquivo barra" 2 "$PUB" Bash "$R702P" 'gh api -X PUT repos/dono/x/contents/ter\mo702.md -f message=ok -f content=eA=='
confere702 "726 contents com aspa no meio do nome do arquivo barra" 2 "$PUB" Bash "$R702P" 'gh api -X PUT repos/dono/x/contents/ter"mo"702.md -f message=ok -f content=eA=='
confere702 "726 org com contrabarra no destino passa" 0 "$PUB" Bash "$R702P" 'gh api orgs/ter\mo702/teams -X POST -f name=x'
echo

echo "== (#723) remoto público nomeado e push desligado =="
R723="$RAIZ/fork723"
git init -q "$R723"; git -C "$R723" config user.email t@t; git -C "$R723" config user.name t; git -C "$R723" config commit.gpgsign false
echo "x" > "$R723/f.txt"; git -C "$R723" add f.txt; git -C "$R723" commit -qm x
git -C "$R723" remote add origin "https://github.com/test/priv723.git"
git -C "$R723" remote add upstream "https://github.com/test/pub723.git"
P723=$(PAY_CWD="$(esc "$R723")" pay Write "$(esc "$R723/d.txt")" "contato: $JID_REAL")
RESP723='{"test/priv723":"{\"isPrivate\":true}","test/pub723":"{\"isPrivate\":false}"}'
roda723() { S723=$(printf '%s' "$P723" | env HOME="$RAIZ" RFM_ROOT="$SANDBOX_DATA" GH_RESPONSES="$RESP723" RAINFOREST_GH="node $SANDBOX_BIN/gh" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" 2>&1); RC723=$?; }
roda723
if [ "$RC723" = 2 ] && printf '%s' "$S723" | grep -qF "o remoto 'upstream' (test/pub723) é público"; then ok=$((ok+1)); echo "  ok   723 mensagem nomeia o upstream"
else falhou=$((falhou+1)); echo "  FALHA 723 mensagem nomeia o upstream: exit $RC723"; printf '%s\n' "$S723" | grep -i "reposit" | head -3; fi
git -C "$R723" remote set-url --push upstream no_push
roda723
if [ "$RC723" = 0 ]; then ok=$((ok+1)); echo "  ok   723 upstream com push no_push passa"
else falhou=$((falhou+1)); echo "  FALHA 723 upstream com push no_push passa: exit $RC723"; fi
git -C "$R723" remote set-url --push upstream "https://github.com/test/pub723.git"
roda723
if [ "$RC723" = 2 ]; then ok=$((ok+1)); echo "  ok   723 upstream com push para o público barra"
else falhou=$((falhou+1)); echo "  FALHA 723 upstream com push para o público barra: exit $RC723"; fi
# Revisao 1: push desligado nao abre a declaracao de privado (declaradaPrivada olha o fetch).
R723D="$RAIZ/decl723"
git init -q "$R723D"; git -C "$R723D" config user.email t@t; git -C "$R723D" config user.name t; git -C "$R723D" config commit.gpgsign false
echo "x" > "$R723D/f.txt"; git -C "$R723D" add f.txt; git -C "$R723D" commit -qm x
git -C "$R723D" remote add origin "https://github.com/test/pubdecl723.git"
git -C "$R723D" remote set-url --push origin no_push
mkdir -p "$R723D/.rainforest"; printf '{"visibilidade-repo":"privada"}\n' > "$R723D/.rainforest/config.json"
P723D=$(PAY_CWD="$(esc "$R723D")" pay Write "$(esc "$R723D/d.md")" "nota sobre termo702")
S723D=$(printf '%s' "$P723D" | env HOME="$H702" RFM_ROOT="$D702" RAINFOREST_GATE_SEM_REDE=1 node "$GATE" 2>&1); RC723D=$?
if [ "$RC723D" = 2 ]; then ok=$((ok+1)); echo "  ok   723 push desligado nao abre a declaracao de privado"
else falhou=$((falhou+1)); echo "  FALHA 723 push desligado nao abre a declaracao de privado: exit $RC723D"; printf '%s\n' "$S723D" | head -5; fi
echo

echo "== (#780) heredoc antes do gh =="
# O mapa de cwd lia o corpo do heredoc como shell: parentese deixava o gh
# incerto (barrava em repo privado sem perguntar ao gh) e aspa solta num
# comentario levava o gh para a pasta errada (liberava termo em repo publico).
R780="$RAIZ/r780"; mk702 "$R780" "https://github.com/dono/priv.git"
git -C "$R780" worktree add -q "$R780-wt" -b wt780
R780PUB="$RAIZ/r780pub"; mk702 "$R780PUB" "https://github.com/dono/publico780.git"
RASC780="$RAIZ/rasc780"; mkdir -p "$RASC780"
printf 'corpo com termo702 no meio\n' > "$RASC780/corpo.md"
linhas780() { printf '%s\n' "$@"; }
confere780() { # nome, exit esperado, GH_RESPONSES, cwd, command, [VAR=valor extra no env]
  rm -f "$D702/cache-visibilidade-repo.json"
  : > "$GH_INVOCATIONS"
  local p s rc
  p=$(pay702 Bash "$(esc "$4")" "$5")
  s=$(printf '%s' "$p" | env -u GH_REPO HOME="$H702" RFM_ROOT="$D702" GH_RESPONSES="$3" GH_RESPONSE='{"isPrivate":false}' RAINFOREST_GH="$GH702" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" ${6:+"$6"} node "$GATE" 2>&1); rc=$?
  S780="$s"
  if [ "$rc" = "$2" ]; then ok=$((ok+1)); echo "  ok   780 $1 (exit $rc)"
  else falhou=$((falhou+1)); echo "  FALHA 780 $1: esperava $2, veio $rc"; echo "$s" | sed 's/^/         /' | head -12; fi
}
PRIV780='{"dono/priv":"{\"isPrivate\":true}"}'
PUB780='{"dono/priv":"{\"isPrivate\":false}"}'
GUARDA780='{"dono/priv":"{\"isPrivate\":true}","dono/publico780":"{\"isPrivate\":false}"}'
W780="$(esc "$R780-wt")"; RA780="$(esc "$RASC780")"; P780="$(esc "$R780PUB")"
GH780="gh pr edit 609 --title x --body-file $RA780/corpo.md"
CMD780B=$(linhas780 "cd $RA780 && node - <<'PY'" "print(\"it's ok\")" "PY" "cd $W780 && $GH780")
CMD780D=$(linhas780 "cd $RA780 && node - <<'PY'" "# don't" "PY" "cd $W780 && $GH780")
CMD780C=$(linhas780 "cd $RA780 && node - <<'PY'" "p = 1" "PY" "cd $W780 && $GH780")

confere780 "corpo print(it's) com gh privado passa" 0 "$PRIV780" "$R780" "$CMD780B"
if grep -q '"repo","view","dono/priv"' "$GH_INVOCATIONS"; then ok=$((ok+1)); echo "  ok   780 o gh foi consultado"
else falhou=$((falhou+1)); echo "  FALHA 780 o gh foi consultado: invocacoes: $(tr '\n' ' ' < "$GH_INVOCATIONS")"; fi
confere780 "corpo print(it's) com gh publico barra" 2 "$PUB780" "$R780" "$CMD780B"
if printf '%s' "$S780" | grep -q "público"; then ok=$((ok+1)); echo "  ok   780 mensagem do print(it's) publico diz publico"
else falhou=$((falhou+1)); echo "  FALHA 780 mensagem do print(it's) publico nao diz publico"; fi
confere780 "corpo # don't com destino publico barra" 2 "$PUB780" "$R780" "$CMD780D"
confere780 "corpo p = 1 em privado passa" 0 "$PRIV780" "$R780" "$CMD780C"
confere780 "guarda . /dev/stdin" 2 "$GUARDA780" "$R780" "$(linhas780 ". /dev/stdin <<'EOF'" "cd $P780" "EOF" "gh pr edit 1 --body-file $RA780/corpo.md")"
confere780 "guarda source /dev/stdin" 2 "$GUARDA780" "$R780" "$(linhas780 "source /dev/stdin <<EOF" "cd $P780" "EOF" "gh pr edit 1 --body-file $RA780/corpo.md")"
confere780 "guarda cat > t.sh e . t.sh" 2 "$GUARDA780" "$R780" "$(linhas780 "cat > $RA780/t.sh <<'EOF'" "cd $P780" "EOF" ". $RA780/t.sh && gh pr edit 1 --body-file $RA780/corpo.md")"
confere780 "guarda bash <<" 2 "$GUARDA780" "$R780" "$(linhas780 "bash <<'EOF'" "cd $P780" "EOF" "gh pr edit 1 --body-file $RA780/corpo.md")"
confere780 "gh citado em corpo de dado, repo privado, passa" 0 "$PRIV780" "$R780" "$(linhas780 "cat > $RA780/n.md <<'EOF'" "gh pr edit 1 --body termo702" "EOF" "echo ok")"
# Emenda da revisao de seguranca do commit: corpo mascarado com cd, rodado no
# shell atual por caminho que a mascara nao segue. A base barrava; o mapa
# mascarado sozinho liberava.
confere780 "guarda source de variavel com cd no corpo" 2 "$GUARDA780" "$R780" "$(linhas780 "cat > $RA780/t.sh <<'EOF'" "cd $P780" "EOF" "f=$RA780/t.sh; source \"\$f\" && gh pr edit 1 --body-file $RA780/corpo.md")"
confere780 "guarda eval de cat com cd no corpo" 2 "$GUARDA780" "$R780" "$(linhas780 "cat > $RA780/t.sh <<'EOF'" "cd $P780" "EOF" "eval \"\$(cat $RA780/t.sh)\" && gh pr edit 1 --body-file $RA780/corpo.md")"
confere780 "guarda source de variavel com \\cd no corpo" 2 "$GUARDA780" "$R780" "$(linhas780 "cat > $RA780/t.sh <<'EOF'" "\\cd $P780" "EOF" "f=$RA780/t.sh; source \"\$f\" && gh pr edit 1 --body-file $RA780/corpo.md")"
# O `.` conta em qualquer posicao (falha fechada): o ponto como argumento, no
# mesmo comando de um heredoc com parentese, soma o mapa cru e barra mesmo em
# repo privado. Falso positivo declarado no design; contorno: separar o comando.
confere780 "ponto como argumento com heredoc barra (falso positivo aceito)" 2 "$PRIV780" "$R780" "$(linhas780 "find . -name x" "cd $RA780 && node - <<'PY'" "print(f(1))" "PY" "cd $W780 && $GH780")"
confere780 "guarda . de variavel com cd no corpo" 2 "$GUARDA780" "$R780" "$(linhas780 "cat > $RA780/t.sh <<'EOF'" "cd $P780" "EOF" "f=$RA780/t.sh; . \"\$f\" && gh pr edit 1 --body-file $RA780/corpo.md")"
confere780 "guarda builtin . com cd no corpo" 2 "$GUARDA780" "$R780" "$(linhas780 "cat > $RA780/t.sh <<'EOF'" "cd $P780" "EOF" "f=$RA780/t.sh; builtin . \"\$f\" && gh pr edit 1 --body-file $RA780/corpo.md")"
confere780 "guarda if . com cd no corpo" 2 "$GUARDA780" "$R780" "$(linhas780 "cat > $RA780/t.sh <<'EOF'" "cd $P780" "EOF" "f=$RA780/t.sh; if . \"\$f\"; then gh pr edit 1 --body-file $RA780/corpo.md; fi")"
confere780 "corpo de dado com cd, sem source, repo privado, passa" 0 "$GUARDA780" "$R780" "$(linhas780 "cat > $RA780/n.md <<'EOF'" "cd $P780" "EOF" "cd $W780 && gh pr edit 1 --body-file $RA780/corpo.md")"
# #737: script node gravado por heredoc, com gh citado no texto. O corpo e naoshell e
# vira dado; foi o falso positivo que barrou a sessao que escreveu o plano da #737.
confere780 "737 gh citado em script node gravado por heredoc passa" 0 "$PRIV780" "$R780" "$(linhas780 "cat > $RA780/e.cjs <<'EOF'" "const t = \"gh issue create --body termo702\"; f(1);" "EOF" "node $RA780/e.cjs")"
# Revisao 4 do heredoc-inverter: heredoc unico analisado (o arquivo e executado) com
# 13.000 linhas iguais. Cada linha vira segmento, e o gate somava todas as copias do
# mesmo cwd: +13 s com 390 KB e falta de memoria acima (exit 134). Tem que decidir, e
# depressa. Desde a D14 (revisao 5) o corpo passa do teto de corpo analisado (32 KB): o
# gate barra antes de segmentar, com a mensagem que manda gravar o script com Write.
# O comando tem 377 KB: vai pelo stdin, montado dentro do node (argumento desse tamanho
# passa do limite de linha de comando do Windows e o payload chegava vazio ao gate).
rm -f "$D702/cache-visibilidade-repo.json"
R737=$(env -u GH_REPO HOME="$H702" RFM_ROOT="$D702" GH_RESPONSES="$PRIV780" GH_RESPONSE='{"isPrivate":false}' RAINFOREST_GH="$GH702" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node -e '
const { spawnSync } = require("child_process");
const [gate, cwd, rasc] = process.argv.slice(1);
const cmd = "cat > " + rasc + "/t.sh <<'"'"'EOF'"'"'\n" + "echo linha de texto repetida\n".repeat(13000) + "gh issue close 7\nEOF\nbash " + rasc + "/t.sh";
const p = JSON.stringify({ cwd, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: cmd } });
const t0 = Date.now();
const r = spawnSync(process.execPath, [gate], { input: p, encoding: "utf8", windowsHide: true, timeout: 120000, maxBuffer: 1 << 26 });
console.log((r.status === null ? "sinal" : r.status) + " " + (Date.now() - t0) + " " + p.length);
' "$GATE" "$R780" "$RASC780")
set -- $R737
if [ "$1" = "2" ] && [ "${2:-999999}" -le 20000 ] && [ "${3:-0}" -gt 370000 ]; then ok=$((ok+1)); echo "  ok   780 737 heredoc unico analisado de 13.000 linhas iguais barra no teto (D14): exit $1 em $2 ms (payload $3 B, teto 20 s)"
else falhou=$((falhou+1)); echo "  FALHA 780 737 heredoc unico analisado de 13.000 linhas iguais: exit ${1:-?} em ${2:-?} ms, payload ${3:-?} B (esperado exit 2 do teto da D14 em ate 20 s, payload acima de 370 KB)"; fi
echo

echo "== (#780) mensagem diz o que o gate concluiu =="
tem780() { # nome, texto que S780 tem de conter
  if printf '%s' "$S780" | grep -qF -- "$2"; then ok=$((ok+1)); echo "  ok   780 mensagem $1"
  else falhou=$((falhou+1)); echo "  FALHA 780 mensagem $1: sem '$2'"; printf '%s\n' "$S780" | sed 's/^/         /' | head -12; fi
}
GHD780="gh pr edit 1 --body-file $RA780/corpo.md"
confere780 "incerto barra" 2 '{}' "$R780" "cd \"\$D\" && $GHD780"
tem780 "incerto tem o bloco" "Como o gate concluiu"
tem780 "incerto nomeia a pasta" "pasta $(esc "$R780"): incerta"
tem780 "incerto diz nao consultado" "não foi consultado"
confere780 "gh com exit 1 barra" 2 '{}' "$R780" "$GHD780" GH_EXIT_CODE=1
tem780 "gh com exit 1 nomeia o repo e o exit" "(dono/priv): o 'gh repo view' saiu com exit 1"
confere780 "rede desligada barra" 2 '{}' "$R780" "$GHD780" RAINFOREST_GATE_SEM_REDE=1
tem780 "rede desligada" "RAINFOREST_GATE_SEM_REDE=1, a rede está desligada"
confere780 "publico barra" 2 "$PUB780" "$R780" "$GHD780"
tem780 "publico continua na razao" "público (apurado por 'gh repo view')"
tem780 "publico nomeia o repo" "(dono/priv): público, apurado por 'gh repo view'"
R780L="$RAIZ/r780local"
git init -q "$R780L"; git -C "$R780L" config user.email t@t; git -C "$R780L" config user.name t; git -C "$R780L" config commit.gpgsign false
echo x > "$R780L/f.txt"; git -C "$R780L" add f.txt; git -C "$R780L" commit -qm x
P780L=$(PAY_CWD="$(esc "$R780L")" pay Write "$(esc "$R780L/d.md")" "nota sobre termo702")
S780=$(printf '%s' "$P780L" | env -u GH_REPO HOME="$H702" RFM_ROOT="$D702" RAINFOREST_GH="$GH702" GH_INVOCATIONS_FILE="$GH_INVOCATIONS" node "$GATE" 2>&1); RC780L=$?
if [ "$RC780L" = 2 ]; then ok=$((ok+1)); echo "  ok   780 Write sem remoto GitHub barra (exit 2)"
else falhou=$((falhou+1)); echo "  FALHA 780 Write sem remoto GitHub barra: exit $RC780L"; fi
tem780 "Write tem o bloco" "Como o gate concluiu"
# O gitTop vem do git, que no runner do CI expande o nome 8.3 (RUNNER~1) do temp.
TOP780L=$(git -C "$R780L" rev-parse --show-toplevel)
tem780 "Write nomeia o gitTop sem remoto" "repositório $TOP780L: desconhecido — sem remoto do GitHub"
tem780 "Write mantem a sugestao" "visibilidade-repo"
# Caminho do gh perdido (a aspa impar some com o gh da segmentacao): a rede tambem diz o que concluiu.
confere780 "gh perdido barra" 2 "$GUARDA780" "$R780" "cd $P780; echo it\\'s; gh pr edit 1 --body-file $RA780/corpo.md"
tem780 "gh perdido tem o bloco" "Como o gate concluiu"
tem780 "gh perdido nomeia a pasta incerta" "pasta $(esc "$R780"): incerta"
echo

echo "== resultado: $ok ok, $falhou falha(s) =="
[ "$falhou" = 0 ]
