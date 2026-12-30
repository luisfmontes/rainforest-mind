#!/bin/bash
# Bateria do gate-verificador-staged.cjs
# rainforest-gate: dados-de-exemplo
#
# Uso: bash hooks/testa-gate-verificador-staged.sh
# Saída: exit 0 se todos os casos passaram; exit 1 se algum falhou.
# Imprime placar: ok: N   falhou: M
#
# Casos:
#  (a) config com "verificador-staged" que reprova com SEGREDO staged → exit 2
#  (b) mesmo arquivo com SEGREDO só no working tree (não staged) → exit 0
#  (c) sem config, scripts/check-personal-data.py presente (dublê) → verificador foi chamado
#  (d) sem verificador nenhum → exit 0
#  (e) command = `git status` (não git commit) → exit 0 sem rodar verificador
#  (f) payload com agent_id → stderr SEM .rainforest-gate-off
#  (g) RAINFOREST_GATE_OFF=1 → exit 0 mesmo com SEGREDO
#  (h) merge trazendo arquivo idêntico ao MERGE_HEAD da branch mesclada → exit 0;
#      um segundo arquivo staged sem correspondente em HEAD nem MERGE_HEAD → exit 2
#  (i) marcador "rainforest-gate: dados-de-exemplo" nas 5 primeiras linhas do
#      STAGED dispensa o arquivo, mesmo com SEGREDO nas linhas seguintes
#      (Issue #293); sem o marcador, o mesmo SEGREDO continua barrando
#  (j) "gate-verificador-staged": false no config.json desliga o gate mesmo com
#      SEGREDO staged e verificador reprovando → exit 0; com true (ou chave
#      ausente) o mesmo conteúdo continua exit 2
#  (l) #868: o que a própria linha põe no índice (`git add x && git commit`,
#      `git commit -a`, `git commit <caminho>`) é lido do disco

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GATE="$SRC/hooks/gate-verificador-staged.cjs"
SANDBOXES_POSIX="$(mktemp -d)"
SANDBOXES="$(cygpath -m "$SANDBOXES_POSIX" 2>/dev/null || printf '%s' "$SANDBOXES_POSIX")"
trap 'rm -rf "$SANDBOXES_POSIX"' EXIT
echo "[testa-gate-verificador-staged] caixa de areia: $SANDBOXES"

ok=0; falhou=0

gate() { # nome, cwd, command, esperado_exit, json_extra
  local nome="$1" cwd="$2" command="$3" esp="$4" json_extra="${5:-}"
  local saida; saida=$(node -e 'const [c,cmd,ex]=process.argv.slice(1);const json={session_id:"s1",cwd:c,hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:cmd}};if(ex)Object.assign(json,JSON.parse(ex));process.stdout.write(JSON.stringify(json))' "$cwd" "$command" "$json_extra" | node "$GATE" 2>&1); local got=$?
  if [ "$got" = "$esp" ]; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava $esp, veio $got"; echo "$saida" | sed 's/^/         /' | head -5; fi
}


echo "== Caso (a): config com verificador que reprova SEGREDO staged =="
CASE_A_POSIX="$SANDBOXES_POSIX/case-a"
CASE_A="$(cygpath -m "$CASE_A_POSIX" 2>/dev/null || printf '%s' "$CASE_A_POSIX")"
mkdir -p "$CASE_A_POSIX"
mkdir -p "$CASE_A_POSIX/.rainforest"
mkdir -p "$CASE_A_POSIX/scripts"
git init -q "$CASE_A_POSIX"
git -C "$CASE_A_POSIX" config user.email test@test
git -C "$CASE_A_POSIX" config user.name test
git -C "$CASE_A_POSIX" config core.autocrlf false
echo "base" > "$CASE_A_POSIX/arquivo.txt"
git -C "$CASE_A_POSIX" add arquivo.txt
git -C "$CASE_A_POSIX" commit -qm "base"
cat > "$CASE_A_POSIX/.rainforest/config.json" <<'EOF'
{"verificador-staged": "bash scripts/verifica.sh"}
EOF
# Script verificador que reprova se algum argumento contém SEGREDO
cat > "$CASE_A_POSIX/scripts/verifica.sh" << 'EOF'
#!/bin/bash
for arquivo in "$@"; do
  if grep -q "SEGREDO" "$arquivo" 2>/dev/null; then
    echo "encontrado: SEGREDO no arquivo"
    exit 1
  fi
done
exit 0
EOF
chmod +x "$CASE_A_POSIX/scripts/verifica.sh"
# Stage arquivo com SEGREDO
echo "contato: SEGREDO" > "$CASE_A_POSIX/arquivo.txt"
git -C "$CASE_A_POSIX" add arquivo.txt
gate "case-a: SEGREDO staged" "$CASE_A" "git commit -m x" 2

echo
echo "== Caso (b): SEGREDO no working tree mas não staged =="
CASE_B_POSIX="$SANDBOXES_POSIX/case-b"
CASE_B="$(cygpath -m "$CASE_B_POSIX" 2>/dev/null || printf '%s' "$CASE_B_POSIX")"
mkdir -p "$CASE_B_POSIX"
mkdir -p "$CASE_B_POSIX/.rainforest"
mkdir -p "$CASE_B_POSIX/scripts"
git init -q "$CASE_B_POSIX"
git -C "$CASE_B_POSIX" config user.email test@test
git -C "$CASE_B_POSIX" config user.name test
git -C "$CASE_B_POSIX" config core.autocrlf false
echo "base" > "$CASE_B_POSIX/arquivo.txt"
git -C "$CASE_B_POSIX" add arquivo.txt
git -C "$CASE_B_POSIX" commit -qm "base"
cat > "$CASE_B_POSIX/.rainforest/config.json" <<'EOF'
{"verificador-staged": "bash scripts/verifica.sh"}
EOF
cat > "$CASE_B_POSIX/scripts/verifica.sh" << 'EOF'
#!/bin/bash
for arquivo in "$@"; do
  if grep -q "SEGREDO" "$arquivo" 2>/dev/null; then
    exit 1
  fi
done
exit 0
EOF
chmod +x "$CASE_B_POSIX/scripts/verifica.sh"
# SEGREDO APENAS no working tree, não staged
printf 'contato: clean' > "$CASE_B_POSIX/arquivo.txt"
git -C "$CASE_B_POSIX" add arquivo.txt
# Agora muda o arquivo no disco (não staged)
printf 'contato: SEGREDO' > "$CASE_B_POSIX/arquivo.txt"
gate "case-b: SEGREDO não staged" "$CASE_B" "git commit -m x" 0

echo
echo "== Caso (c): scripts/check-personal-data.py presente (dublê) =="
CASE_C_POSIX="$SANDBOXES_POSIX/case-c"
CASE_C="$(cygpath -m "$CASE_C_POSIX" 2>/dev/null || printf '%s' "$CASE_C_POSIX")"
mkdir -p "$CASE_C_POSIX"
git init -q "$CASE_C_POSIX"
git -C "$CASE_C_POSIX" config user.email test@test
git -C "$CASE_C_POSIX" config user.name test
git -C "$CASE_C_POSIX" config core.autocrlf false
echo "base" > "$CASE_C_POSIX/arquivo.txt"
git -C "$CASE_C_POSIX" add arquivo.txt
git -C "$CASE_C_POSIX" commit -qm "base"
# Dublê que grava os argumentos num arquivo
mkdir -p "$CASE_C_POSIX/scripts"
cat > "$CASE_C_POSIX/scripts/check-personal-data.py" << 'EOF'
#!/usr/bin/env python3
import sys
import os
try:
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "duble-chamado.txt"), "w") as f:
        for arg in sys.argv[1:]:
            f.write(arg + "\n")
except:
    print("(pulado: sem python)")
sys.exit(0)
EOF
chmod +x "$CASE_C_POSIX/scripts/check-personal-data.py"
# Stage um arquivo
echo "contato: info" > "$CASE_C_POSIX/arquivo.txt"
git -C "$CASE_C_POSIX" add arquivo.txt
rm -f "$CASE_C_POSIX/scripts/duble-chamado.txt"
gate "case-c: check-personal-data.py chamado" "$CASE_C" "git commit -m x" 0
# Verifica se o dublê foi chamado
if [ -f "$CASE_C_POSIX/scripts/duble-chamado.txt" ] && grep -q "arquivo.txt" "$CASE_C_POSIX/scripts/duble-chamado.txt"; then
  echo "  ok   case-c: dublê foi chamado com caminhos"
  ok=$((ok+1))
else
  echo "  FALHA case-c: dublê não foi chamado ou não recebeu caminhos"
  falhou=$((falhou+1))
fi

echo
echo "== Caso (d): sem verificador nenhum =="
CASE_D_POSIX="$SANDBOXES_POSIX/case-d"
CASE_D="$(cygpath -m "$CASE_D_POSIX" 2>/dev/null || printf '%s' "$CASE_D_POSIX")"
mkdir -p "$CASE_D_POSIX"
git init -q "$CASE_D_POSIX"
git -C "$CASE_D_POSIX" config user.email test@test
git -C "$CASE_D_POSIX" config user.name test
git -C "$CASE_D_POSIX" config core.autocrlf false
echo "base" > "$CASE_D_POSIX/arquivo.txt"
git -C "$CASE_D_POSIX" add arquivo.txt
git -C "$CASE_D_POSIX" commit -qm "base"
# Sem verificador de nenhum tipo
echo "qualquer coisa" > "$CASE_D_POSIX/arquivo.txt"
git -C "$CASE_D_POSIX" add arquivo.txt
gate "case-d: sem verificador" "$CASE_D" "git commit -m x" 0

echo
echo "== Caso (e): git status (não git commit) =="
CASE_E_POSIX="$SANDBOXES_POSIX/case-e"
CASE_E="$(cygpath -m "$CASE_E_POSIX" 2>/dev/null || printf '%s' "$CASE_E_POSIX")"
mkdir -p "$CASE_E_POSIX"
mkdir -p "$CASE_E_POSIX/.rainforest"
mkdir -p "$CASE_E_POSIX/scripts"
git init -q "$CASE_E_POSIX"
git -C "$CASE_E_POSIX" config user.email test@test
git -C "$CASE_E_POSIX" config user.name test
git -C "$CASE_E_POSIX" config core.autocrlf false
echo "base" > "$CASE_E_POSIX/arquivo.txt"
git -C "$CASE_E_POSIX" add arquivo.txt
git -C "$CASE_E_POSIX" commit -qm "base"
cat > "$CASE_E_POSIX/.rainforest/config.json" <<'EOF'
{"verificador-staged": "bash scripts/verifica.sh"}
EOF
cat > "$CASE_E_POSIX/scripts/verifica.sh" << 'EOF'
#!/bin/bash
exit 1
EOF
chmod +x "$CASE_E_POSIX/scripts/verifica.sh"
echo "qualquer coisa" > "$CASE_E_POSIX/arquivo.txt"
git -C "$CASE_E_POSIX" add arquivo.txt
# Comando NÃO é git commit
gate "case-e: git status (não git commit)" "$CASE_E" "git status" 0

echo
echo "== Caso (f): agent_id no payload =="
CASE_F_POSIX="$SANDBOXES_POSIX/case-f"
CASE_F="$(cygpath -m "$CASE_F_POSIX" 2>/dev/null || printf '%s' "$CASE_F_POSIX")"
mkdir -p "$CASE_F_POSIX"
git init -q "$CASE_F_POSIX"
git -C "$CASE_F_POSIX" config user.email test@test
git -C "$CASE_F_POSIX" config user.name test
git -C "$CASE_F_POSIX" config core.autocrlf false
echo "base" > "$CASE_F_POSIX/arquivo.txt"
git -C "$CASE_F_POSIX" add arquivo.txt
git -C "$CASE_F_POSIX" commit -qm "base"
mkdir -p "$CASE_F_POSIX/.rainforest"
mkdir -p "$CASE_F_POSIX/scripts"
cat > "$CASE_F_POSIX/.rainforest/config.json" <<'EOF'
{"verificador-staged": "bash scripts/verifica.sh"}
EOF
cat > "$CASE_F_POSIX/scripts/verifica.sh" << 'EOF'
#!/bin/bash
exit 1
EOF
chmod +x "$CASE_F_POSIX/scripts/verifica.sh"
echo "qualquer coisa" > "$CASE_F_POSIX/arquivo.txt"
git -C "$CASE_F_POSIX" add arquivo.txt
# Payload COM agent_id
msg=$(node -e 'const c=process.argv[1];process.stdout.write(JSON.stringify({session_id:"s1",cwd:c,hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:"git commit -m x"},agent_id:"agent-1",agent_type:"executor"}))' "$CASE_F" | node "$GATE" 2>&1); rc=$?
if [ "$rc" = 2 ] && ! printf '%s' "$msg" | grep -q "\.rainforest-gate-off\|RAINFOREST_GATE_OFF"; then
  echo "  ok   case-f: agent_id não nomeia escotilhas"
  ok=$((ok+1))
else
  echo "  FALHA case-f: agent_id não funcionou ou contém escotilhas"
  printf '%s' "$msg" | sed 's/^/         /' | head -5
  falhou=$((falhou+1))
fi

echo
echo "== Caso (g): RAINFOREST_GATE_OFF=1 =="
CASE_G_POSIX="$SANDBOXES_POSIX/case-g"
CASE_G="$(cygpath -m "$CASE_G_POSIX" 2>/dev/null || printf '%s' "$CASE_G_POSIX")"
mkdir -p "$CASE_G_POSIX"
git init -q "$CASE_G_POSIX"
git -C "$CASE_G_POSIX" config user.email test@test
git -C "$CASE_G_POSIX" config user.name test
git -C "$CASE_G_POSIX" config core.autocrlf false
echo "base" > "$CASE_G_POSIX/arquivo.txt"
git -C "$CASE_G_POSIX" add arquivo.txt
git -C "$CASE_G_POSIX" commit -qm "base"
mkdir -p "$CASE_G_POSIX/.rainforest"
mkdir -p "$CASE_G_POSIX/scripts"
cat > "$CASE_G_POSIX/.rainforest/config.json" <<'EOF'
{"verificador-staged": "bash scripts/verifica.sh"}
EOF
cat > "$CASE_G_POSIX/scripts/verifica.sh" << 'EOF'
#!/bin/bash
exit 1
EOF
chmod +x "$CASE_G_POSIX/scripts/verifica.sh"
echo "contato: SEGREDO" > "$CASE_G_POSIX/arquivo.txt"
git -C "$CASE_G_POSIX" add arquivo.txt
# Com RAINFOREST_GATE_OFF=1
msg=$(node -e 'const c=process.argv[1];process.stdout.write(JSON.stringify({session_id:"s1",cwd:c,hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:"git commit -m x"}}))' "$CASE_G" | RAINFOREST_GATE_OFF=1 node "$GATE" 2>&1); rc=$?
if [ "$rc" = 0 ]; then
  echo "  ok   case-g: RAINFOREST_GATE_OFF=1 derrota tudo"
  ok=$((ok+1))
else
  echo "  FALHA case-g: RAINFOREST_GATE_OFF=1 não funcionou (exit $rc)"
  falhou=$((falhou+1))
fi
# #417: o arquivo .rainforest-gate-off presente NÃO desliga mais
touch "$CASE_G_POSIX/.rainforest-gate-off"
msg=$(node -e 'const c=process.argv[1];process.stdout.write(JSON.stringify({session_id:"s1",cwd:c,hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:"git commit -m x"}}))' "$CASE_G" | node "$GATE" 2>&1); rc=$?
rm -f "$CASE_G_POSIX/.rainforest-gate-off"
if [ "$rc" = 2 ]; then
  echo "  ok   case-g: arquivo .rainforest-gate-off presente NÃO desliga (exit 2)"
  ok=$((ok+1))
else
  echo "  FALHA case-g: arquivo presente desligou o gate (exit $rc)"
  falhou=$((falhou+1))
fi

echo
echo "== Caso (h): merge trazendo segredo.txt idêntico ao MERGE_HEAD da branch mesclada =="
CASE_H_POSIX="$SANDBOXES_POSIX/case-h"
CASE_H="$(cygpath -m "$CASE_H_POSIX" 2>/dev/null || printf '%s' "$CASE_H_POSIX")"
mkdir -p "$CASE_H_POSIX"
git init -q -b master "$CASE_H_POSIX"
git -C "$CASE_H_POSIX" config user.email test@test
git -C "$CASE_H_POSIX" config user.name test
git -C "$CASE_H_POSIX" config core.autocrlf false
echo "meu" > "$CASE_H_POSIX/meu.txt"
git -C "$CASE_H_POSIX" add meu.txt
git -C "$CASE_H_POSIX" commit -qm "base (master)"
git -C "$CASE_H_POSIX" branch -q outra
git -C "$CASE_H_POSIX" checkout -q outra
echo "contato: SEGREDO" > "$CASE_H_POSIX/segredo.txt"
git -C "$CASE_H_POSIX" add segredo.txt
git -C "$CASE_H_POSIX" commit -qm "segredo (outra)"
git -C "$CASE_H_POSIX" checkout -q master
git -C "$CASE_H_POSIX" merge -q --no-commit --no-ff outra
mkdir -p "$CASE_H_POSIX/.rainforest" "$CASE_H_POSIX/scripts"
cat > "$CASE_H_POSIX/.rainforest/config.json" <<'EOF'
{"verificador-staged": "bash scripts/verifica.sh"}
EOF
cat > "$CASE_H_POSIX/scripts/verifica.sh" << 'EOF'
#!/bin/bash
for arquivo in "$@"; do
  if grep -q "SEGREDO" "$arquivo" 2>/dev/null; then
    echo "encontrado: SEGREDO em $(basename "$arquivo")"
    exit 1
  fi
done
exit 0
EOF
chmod +x "$CASE_H_POSIX/scripts/verifica.sh"
gate "case-h: merge com segredo.txt idêntico ao MERGE_HEAD" "$CASE_H" "git commit -m x" 0
# Acrescenta um segundo arquivo staged sem correspondente em HEAD nem MERGE_HEAD:
# continua bloqueando, citando o arquivo novo.
echo "contato: SEGREDO novo" > "$CASE_H_POSIX/novo-segredo.txt"
git -C "$CASE_H_POSIX" add novo-segredo.txt
msg=$(node -e 'const c=process.argv[1];process.stdout.write(JSON.stringify({session_id:"s1",cwd:c,hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:"git commit -m x"}}))' "$CASE_H" | node "$GATE" 2>&1); rc=$?
if [ "$rc" = 2 ] && printf '%s' "$msg" | grep -q "novo-segredo.txt"; then
  echo "  ok   case-h: novo-segredo.txt (sem correspondente) continua bloqueando"
  ok=$((ok+1))
else
  echo "  FALHA case-h: esperava exit 2 citando novo-segredo.txt, veio exit $rc"
  printf '%s' "$msg" | sed 's/^/         /' | head -5
  falhou=$((falhou+1))
fi

echo
echo "== Caso (i): marcador nas 5 primeiras linhas do STAGED dispensa o arquivo =="
CASE_I_POSIX="$SANDBOXES_POSIX/case-i"
CASE_I="$(cygpath -m "$CASE_I_POSIX" 2>/dev/null || printf '%s' "$CASE_I_POSIX")"
mkdir -p "$CASE_I_POSIX"
mkdir -p "$CASE_I_POSIX/.rainforest"
mkdir -p "$CASE_I_POSIX/scripts"
git init -q "$CASE_I_POSIX"
git -C "$CASE_I_POSIX" config user.email test@test
git -C "$CASE_I_POSIX" config user.name test
git -C "$CASE_I_POSIX" config core.autocrlf false
echo "base" > "$CASE_I_POSIX/arquivo.txt"
git -C "$CASE_I_POSIX" add arquivo.txt
git -C "$CASE_I_POSIX" commit -qm "base"
cat > "$CASE_I_POSIX/.rainforest/config.json" <<'EOF'
{"verificador-staged": "bash scripts/verifica.sh"}
EOF
cat > "$CASE_I_POSIX/scripts/verifica.sh" << 'EOF'
#!/bin/bash
for arquivo in "$@"; do
  if grep -q "SEGREDO" "$arquivo" 2>/dev/null; then
    echo "encontrado: SEGREDO no arquivo"
    exit 1
  fi
done
exit 0
EOF
chmod +x "$CASE_I_POSIX/scripts/verifica.sh"
# Marcador na primeira linha, SEGREDO na segunda -> dispensado
printf '# rainforest-gate: dados-de-exemplo\ncontato: SEGREDO\n' > "$CASE_I_POSIX/arquivo.txt"
git -C "$CASE_I_POSIX" add arquivo.txt
gate "case-i: marcador dispensa arquivo com SEGREDO" "$CASE_I" "git commit -m x" 0
# Mesmo conteudo sem a linha do marcador continua barrando
printf 'contato: SEGREDO\n' > "$CASE_I_POSIX/arquivo.txt"
git -C "$CASE_I_POSIX" add arquivo.txt
gate "case-i: sem marcador, SEGREDO continua barrado" "$CASE_I" "git commit -m x" 2

echo
echo "== Caso (j): \"gate-verificador-staged\": false desliga o gate =="
CASE_J_POSIX="$SANDBOXES_POSIX/case-j"
CASE_J="$(cygpath -m "$CASE_J_POSIX" 2>/dev/null || printf '%s' "$CASE_J_POSIX")"
mkdir -p "$CASE_J_POSIX"
mkdir -p "$CASE_J_POSIX/.rainforest"
mkdir -p "$CASE_J_POSIX/scripts"
git init -q "$CASE_J_POSIX"
git -C "$CASE_J_POSIX" config user.email test@test
git -C "$CASE_J_POSIX" config user.name test
git -C "$CASE_J_POSIX" config core.autocrlf false
echo "base" > "$CASE_J_POSIX/arquivo.txt"
git -C "$CASE_J_POSIX" add arquivo.txt
git -C "$CASE_J_POSIX" commit -qm "base"
cat > "$CASE_J_POSIX/scripts/verifica.sh" << 'EOF'
#!/bin/bash
for arquivo in "$@"; do
  if grep -q "SEGREDO" "$arquivo" 2>/dev/null; then
    echo "encontrado: SEGREDO no arquivo"
    exit 1
  fi
done
exit 0
EOF
chmod +x "$CASE_J_POSIX/scripts/verifica.sh"
echo "contato: SEGREDO" > "$CASE_J_POSIX/arquivo.txt"
git -C "$CASE_J_POSIX" add arquivo.txt
cat > "$CASE_J_POSIX/.rainforest/config.json" <<'EOF'
{"verificador-staged": "bash scripts/verifica.sh", "gate-verificador-staged": false}
EOF
gate "case-j: gate-verificador-staged false desliga (exit 0)" "$CASE_J" "git commit -m x" 0
cat > "$CASE_J_POSIX/.rainforest/config.json" <<'EOF'
{"verificador-staged": "bash scripts/verifica.sh", "gate-verificador-staged": true}
EOF
gate "case-j: gate-verificador-staged true continua barrando (exit 2)" "$CASE_J" "git commit -m x" 2
cat > "$CASE_J_POSIX/.rainforest/config.json" <<'EOF'
{"verificador-staged": "bash scripts/verifica.sh"}
EOF
gate "case-j: chave ausente continua barrando (exit 2)" "$CASE_J" "git commit -m x" 2

echo
echo "== Caso (k): comando com aspas duplas no campo barra com SEGREDO =="
CASE_K_POSIX="$SANDBOXES_POSIX/case-k"
CASE_K="$(cygpath -m "$CASE_K_POSIX" 2>/dev/null || printf '%s' "$CASE_K_POSIX")"
mkdir -p "$CASE_K_POSIX"
mkdir -p "$CASE_K_POSIX/.rainforest"
mkdir -p "$CASE_K_POSIX/scripts"
git init -q "$CASE_K_POSIX"
git -C "$CASE_K_POSIX" config user.email test@test
git -C "$CASE_K_POSIX" config user.name test
git -C "$CASE_K_POSIX" config core.autocrlf false
echo "base" > "$CASE_K_POSIX/arquivo.txt"
git -C "$CASE_K_POSIX" add arquivo.txt
git -C "$CASE_K_POSIX" commit -qm "base"
cat > "$CASE_K_POSIX/.rainforest/config.json" <<'EOF'
{"verificador-staged": "bash scripts/verifica.sh"}
EOF
cat > "$CASE_K_POSIX/scripts/verifica.sh" << 'EOF'
#!/bin/bash
for arquivo in "$@"; do
  if grep -q "SEGREDO" "$arquivo" 2>/dev/null; then
    exit 1
  fi
done
exit 0
EOF
chmod +x "$CASE_K_POSIX/scripts/verifica.sh"
echo "contato: SEGREDO" > "$CASE_K_POSIX/arquivo.txt"
git -C "$CASE_K_POSIX" add arquivo.txt
gate "case-k: comando com aspas duplas no campo: git commit barra" "$CASE_K" 'git commit -m "msg com aspas"' 2

echo
echo "== Caso (l): add e -a na mesma linha do commit (#868) =="
CASE_L_POSIX="$SANDBOXES_POSIX/case-l"
CASE_L="$(cygpath -m "$CASE_L_POSIX" 2>/dev/null || printf '%s' "$CASE_L_POSIX")"
mkdir -p "$CASE_L_POSIX/scripts" "$CASE_L_POSIX/sub"
git init -q "$CASE_L_POSIX"
git -C "$CASE_L_POSIX" config user.email test@test
git -C "$CASE_L_POSIX" config user.name test
git -C "$CASE_L_POSIX" config core.autocrlf false
cat > "$CASE_L_POSIX/scripts/check-personal-data.cjs" << 'EOF'
const fs = require("fs");
for (const a of process.argv.slice(2)) {
  if (fs.readFileSync(a, "utf8").includes("SEGREDO")) { console.log("achou em " + a); process.exit(1); }
}
EOF
echo "limpo" > "$CASE_L_POSIX/rastreado.txt"
git -C "$CASE_L_POSIX" add scripts rastreado.txt
git -C "$CASE_L_POSIX" commit -qm "base"
git -C "$CASE_L_POSIX" worktree add -q "$CASE_L/wt" -b outra
echo "wt/" >> "$CASE_L_POSIX/.git/info/exclude"
# limpo.txt e rastreado.txt sem SEGREDO: a linha normal passa
echo "ok" > "$CASE_L_POSIX/limpo.txt"
echo "mudou" >> "$CASE_L_POSIX/rastreado.txt"
gate "l: -am com rastreado limpo passa" "$CASE_L" "git commit -am 'x'" 0
gate "l: caminho com variável e árvore limpa passa" "$CASE_L" 'git add "$F" && git commit -m x' 0
echo "SEGREDO" > "$CASE_L_POSIX/a.txt"
echo "SEGREDO" > "$CASE_L_POSIX/sub/s.txt"
gate "l: add do arquivo proibido && commit" "$CASE_L" "git add a.txt && git commit -m 'x'" 2
gate "l: add do arquivo limpo && commit passa" "$CASE_L" "git add limpo.txt && git commit -m 'x'" 0
gate "l: commit sem add, proibido fora do índice, passa" "$CASE_L" "git commit -m 'x'" 0
gate "l: -am não leva arquivo não rastreado" "$CASE_L" "git commit -am 'x'" 0
gate "l: add depois do commit não conta" "$CASE_L" "git commit -m x && git add a.txt" 0
gate "l: git commit só no texto do echo passa" "$CASE_L" "git add a.txt; echo 'git commit'" 0
gate "l: add em linhas separadas" "$CASE_L" $'git add limpo.txt\ngit add a.txt\ngit commit -m x' 2
gate "l: add com continuação de linha" "$CASE_L" $'git add limpo.txt \\\n  a.txt && git commit -m x' 2
gate "l: add -A" "$CASE_L" "git add -A && git commit -m x" 2
gate "l: git stage" "$CASE_L" "git stage a.txt && git commit -m x" 2
gate "l: curinga" "$CASE_L" "git add '*.txt' && git commit -m x" 2
gate "l: cd e add na subpasta" "$CASE_L" "cd sub && git add s.txt && git commit -m x" 2
gate "l: cd na subpasta e add do limpo passa" "$CASE_L" "cd sub && git add ../limpo.txt && git commit -m x" 0
gate "l: -C na subpasta" "$CASE_L" "git -C sub add s.txt && git commit -m x" 2
gate "l: dentro de bash -c" "$CASE_L" 'bash -c "git add a.txt && git commit -m x"' 2
gate "l: dentro de subshell" "$CASE_L" "(git add a.txt && git commit -m x)" 2
gate "l: caminho com variável confere tudo" "$CASE_L" 'git add "$F" && git commit -m x' 2
gate "l: xargs confere tudo" "$CASE_L" "ls *.txt | xargs git add && git commit -m x" 2
gate "l: add limpo no worktree do mesmo repositório" "$CASE_L" "cd wt && git add rastreado.txt && git commit -m x" 0
echo "SEGREDO" >> "$CASE_L_POSIX/wt/rastreado.txt"
gate "l: add proibido no worktree do mesmo repositório" "$CASE_L" "cd wt && git add rastreado.txt && git commit -m x" 2
echo "SEGREDO" >> "$CASE_L_POSIX/rastreado.txt"
gate "l: -am com rastreado proibido" "$CASE_L" "git commit -am 'x'" 2
gate "l: -a -m com rastreado proibido" "$CASE_L" "git commit -a -m 'x'" 2
gate "l: --all com rastreado proibido" "$CASE_L" "git commit --all -m 'x'" 2
gate "l: commit com caminho leva o disco" "$CASE_L" "git commit rastreado.txt -m 'x'" 2
gate "l: -ma é a mensagem 'a', não o -a" "$CASE_L" "git commit -ma" 0
gate "l: valor de --author não é caminho" "$CASE_L" "git commit --author rastreado.txt -m x" 0
# O staged é conferido sempre, mesmo com o disco já consertado: o que decide se o add grava antes
# do commit é o shell, e o gate não adivinha
echo "SEGREDO" > "$CASE_L_POSIX/limpo.txt"
git -C "$CASE_L_POSIX" add limpo.txt
echo "ok de novo" > "$CASE_L_POSIX/limpo.txt"
gate "l: staged proibido sem o add barra" "$CASE_L" "git commit -m x" 2
gate "l: staged proibido com o disco consertado manda separar" "$CASE_L" "git add limpo.txt && git commit -m x" 2
echo "SEGREDO" > "$CASE_L_POSIX/sub/i.txt"
git -C "$CASE_L_POSIX" add limpo.txt sub/i.txt
echo "ok" > "$CASE_L_POSIX/sub/i.txt"
gate "l: add com curinga do shell não alcança a subpasta" "$CASE_L" "git add *.txt && git commit -m x" 2
git -C "$CASE_L_POSIX" add sub/i.txt
gate "l: depois do add separado, o commit passa" "$CASE_L" "git commit -m x" 0
gate "l: add com redirecionamento do limpo passa" "$CASE_L" "git add limpo.txt >/dev/null 2>&1 && git commit -m x" 0
git -C "$CASE_L_POSIX" reset -q
# Redirecionamento, caminho fora do repositório e contrabarra não escondem o arquivo
echo "SEGREDO" > "$CASE_L_POSIX/b c.txt"
gate "l: add > /dev/null" "$CASE_L" "git add a.txt > /dev/null && git commit -m x" 2
gate "l: add 2> arquivo" "$CASE_L" "git add a.txt 2> /tmp/l868 && git commit -m x" 2
gate "l: add do limpo > /dev/null passa" "$CASE_L" "git add limpo.txt > /dev/null && git commit -m x" 0
gate "l: caminho fora do repositório na lista" "$CASE_L" "git add a.txt /nao/existe; git commit -m x" 2
gate "l: espaço escapado com contrabarra" "$CASE_L" "git add b\\ c.txt && git commit -m x" 2
rm -f "$CASE_L_POSIX/b c.txt"
# Pasta em variável: o proibido está só no outro worktree
mv "$CASE_L_POSIX/a.txt" "$CASE_L_POSIX/sub/s.txt" "$SANDBOXES_POSIX/"
git -C "$CASE_L_POSIX" checkout -q -- rastreado.txt
gate "l: cd em variável confere os outros worktrees" "$CASE_L" 'cd "$WT" && git add rastreado.txt && git commit -m x' 2
gate "l: -C em variável confere os outros worktrees" "$CASE_L" 'git -C "$WT" add rastreado.txt && git -C "$WT" commit -m x' 2
gate "l: pasta por extenso não olha os outros worktrees" "$CASE_L" "git add limpo.txt && git commit -m x" 0
git -C "$CASE_L_POSIX/wt" checkout -q -- rastreado.txt
gate "l: cd em variável com tudo limpo passa" "$CASE_L" 'cd "$WT" && git add rastreado.txt && git commit -m x' 0
# Aspa escapada na mensagem não esconde o que vem depois dela
echo "SEGREDO" >> "$CASE_L_POSIX/rastreado.txt"
gate "l: -a depois de mensagem com aspa escapada e seta" "$CASE_L" 'git commit -m "x \"a -> b\"" -a' 2
gate "l: caminho depois de mensagem com aspa escapada e seta" "$CASE_L" 'git commit -m "x \"a -> b\"" rastreado.txt' 2
gate "l: aspa escapada e seta sem -a passa" "$CASE_L" 'git commit -m "x \"a -> b\""' 0
gate "l: aspa escapada e > /dev/null sem -a passa" "$CASE_L" 'git commit -m "x \"y\"" > /dev/null 2>&1' 0
gate "l: aspa escapada, > /dev/null e -a" "$CASE_L" 'git commit -m "x \"a -> b\"" > /dev/null 2>&1 -a' 2
gate "l: sinal de menor escapado na mensagem não esconde o -a" "$CASE_L" 'git commit -m \<wip\> -a' 2
gate "l: contrabarra e > /dev/null no add do limpo passa" "$CASE_L" 'git add limpo\.txt > /dev/null && git commit -m x' 0
git -C "$CASE_L_POSIX" checkout -q -- rastreado.txt
# O commit de um link leva o destino escrito nele. Sem permissão para criar link (Windows), não há caso.
if node -e 'require("fs").symlinkSync("SEGREDO-destino", process.argv[1])' "$CASE_L/atalho" 2>/dev/null; then
  gate "l: destino proibido de link simbólico" "$CASE_L" "git add atalho && git commit -m x" 2
  rm -f "$CASE_L_POSIX/atalho"
fi
# O repositório pode ter uma pasta com qualquer nome, e um arquivo pode virar pasta
mkdir -p "$CASE_L_POSIX/do-disco"
echo "SEGREDO" > "$CASE_L_POSIX/do-disco/limpo.txt"
echo "ok, versão do índice" > "$CASE_L_POSIX/limpo.txt"
git -C "$CASE_L_POSIX" add do-disco/limpo.txt limpo.txt
echo "ok, versão do disco" > "$CASE_L_POSIX/limpo.txt"
gate "l: pasta do-disco no repositório" "$CASE_L" "git add limpo.txt && git commit -m x" 2
git -C "$CASE_L_POSIX" reset -q
rm -rf "$CASE_L_POSIX/do-disco"
git -C "$CASE_L_POSIX" add limpo.txt
mv "$CASE_L_POSIX/limpo.txt" "$CASE_L_POSIX/guarda"; mkdir "$CASE_L_POSIX/limpo.txt"; echo "SEGREDO" > "$CASE_L_POSIX/limpo.txt/x"
gate "l: arquivo do índice que virou pasta no disco" "$CASE_L" "git add limpo.txt/x && git commit -m x" 2
rm -rf "$CASE_L_POSIX/limpo.txt"; mv "$CASE_L_POSIX/guarda" "$CASE_L_POSIX/limpo.txt"
# Arquivo acima de 1 MB, que é o limite padrão da saída lida do git
node -e 'require("fs").writeFileSync(process.argv[1], "ok\n".repeat(500000) + "SEGREDO\n")' "$CASE_L/grande.txt"
git -C "$CASE_L_POSIX" add grande.txt
gate "l: arquivo staged acima de 1 MB é conferido" "$CASE_L" "git commit -m x" 2
git -C "$CASE_L_POSIX" reset -q
rm -f "$CASE_L_POSIX/grande.txt"
# Verificador que reprova com mais de 1 MB de saída
cp "$CASE_L_POSIX/scripts/check-personal-data.cjs" "$SANDBOXES_POSIX/verificador-l"
echo 'require("fs").writeSync(1, "x\n".repeat(2000000)); process.exit(1);' > "$CASE_L_POSIX/scripts/check-personal-data.cjs"
git -C "$CASE_L_POSIX" add limpo.txt
gate "l: verificador com mais de 1 MB de saída reprova" "$CASE_L" "git commit -m x" 2
cp "$SANDBOXES_POSIX/verificador-l" "$CASE_L_POSIX/scripts/check-personal-data.cjs"
# Submódulo não tem conteúdo no índice; arquivo que virou link é lido
git -C "$CASE_L_POSIX" update-index --add --cacheinfo "160000,1111111111111111111111111111111111111111,modulo"
gate "l: submódulo staged passa" "$CASE_L" "git commit -m x" 0
alvo=$(printf 'SEGREDO' | git -C "$CASE_L_POSIX" hash-object -w --stdin)
git -C "$CASE_L_POSIX" update-index --cacheinfo "120000,$alvo,rastreado.txt"
gate "l: arquivo que virou link é conferido" "$CASE_L" "git commit -m x" 2
git -C "$CASE_L_POSIX" reset -q
# Linha de argumentos acima do que o Windows aceita: o verificador roda em lotes e acha o proibido
node -e '
const fs = require("fs"), d = process.argv[1] + "/muitos"; fs.mkdirSync(d);
for (let i = 0; i < 300; i++) fs.writeFileSync(d + "/" + "n".repeat(110) + i + ".txt", i === 299 ? "SEGREDO" : "ok");' "$CASE_L"
gate "l: mais de 32 mil caracteres de nomes" "$CASE_L" "git add muitos && git commit -m x" 2
rm -f "$CASE_L_POSIX"/muitos/*299.txt
gate "l: 299 arquivos limpos passam" "$CASE_L" "git add muitos && git commit -m x" 0
node -e '
const fs = require("fs"), d = process.argv[1] + "/muitos"; for (let i = 0; i < 1000; i++) fs.writeFileSync(d + "/m" + i, "ok");' "$CASE_L"
gate "l: acima de 1000 arquivos manda separar" "$CASE_L" "git add muitos && git commit -m x" 2
rm -rf "$CASE_L_POSIX/muitos"
mv "$SANDBOXES_POSIX/a.txt" "$CASE_L_POSIX/"
echo "SEGREDO" > "$CASE_L_POSIX/ação.txt"
git -C "$CASE_L_POSIX" add ação.txt
gate "l: staged com acento no nome" "$CASE_L" "git commit -m x" 2
git -C "$CASE_L_POSIX" reset -q
msg=$(node -e 'process.stdout.write(JSON.stringify({session_id:"s1",cwd:process.argv[1],hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:"git add a.txt && git commit -m x"}}))' "$CASE_L" | node "$GATE" 2>&1)
if printf '%s' "$msg" | grep -q "achou em a.txt" && printf '%s' "$msg" | grep -q "separe:"; then
  echo "  ok   l: a mensagem cita o arquivo e manda separar"; ok=$((ok+1))
else
  echo "  FALHA l: a mensagem não cita o arquivo ou não manda separar"; falhou=$((falhou+1))
  printf '%s' "$msg" | sed 's/^/         /' | head -12
fi

# Letras juntas no `git add`, vírgula do PowerShell e wrapper que não se abre
rm -f "$CASE_L_POSIX/a.txt" "$CASE_L_POSIX/ação.txt"
PS='{"tool_name":"PowerShell"}'
echo "ignorado.log" >> "$CASE_L_POSIX/.git/info/exclude"
echo "SEGREDO" > "$CASE_L_POSIX/ignorado.log"
gate "l: -Af leva o arquivo ignorado" "$CASE_L" "git add -Af && git commit -m x" 2
gate "l: -fA leva o arquivo ignorado" "$CASE_L" "git add -fA && git commit -m x" 2
gate "l: -A deixa o arquivo ignorado de fora" "$CASE_L" "git add -A && git commit -m x" 0
gate "l: --f abreviado leva o arquivo ignorado" "$CASE_L" "git add --f ignorado.log && git commit -m x" 2
gate "l: bash com opção em variável e -f leva o ignorado" "$CASE_L" 'bash $F -c "git add -f ignorado.log && git commit -m x"' 2
gate "l: bash com opção em variável, -f depois de um commit" "$CASE_L" 'bash $F -c "git commit -m a; git add -f ignorado.log; git commit -m x"' 2
gate "l: bash com opção em variável, sem -f, deixa o ignorado" "$CASE_L" 'bash $F -c "git add -A && git commit -m x"' 0
rm -f "$CASE_L_POSIX/ignorado.log"
echo "SEGREDO" > "$CASE_L_POSIX/b.txt"
gate "l: vírgula do PowerShell separa caminhos" "$CASE_L" "git add limpo.txt,b.txt; git commit -m x" 2 "$PS"
gate "l: vírgula na mensagem do PowerShell não conta" "$CASE_L" "git add limpo.txt; git commit -m 'a,b'" 0 "$PS"
gate "l: bash com opção em variável confere tudo" "$CASE_L" 'bash $F -c "git add b.txt && git commit -m x"' 2
gate "l: bash com opção em variável só no add confere tudo" "$CASE_L" 'bash $F -c "git add b.txt" && git commit -m x' 2
rm -f "$CASE_L_POSIX/b.txt"
gate "l: bash com opção em variável, tudo limpo, passa" "$CASE_L" 'bash $F -c "git add limpo.txt && git commit -m x"' 0

echo
echo "== Resultado: $ok ok   $falhou falha(s) =="
[ "$falhou" = 0 ]
