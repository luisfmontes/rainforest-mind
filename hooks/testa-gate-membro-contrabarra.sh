#!/bin/bash
# Bateria da classe de segmento de RE_API_SO_MEMBRO (2026-12-04-verificar-baratas, D4).
# Uso: timeout 300 bash hooks/testa-gate-membro-contrabarra.sh
#
# A isenção de membro (#761) libera `gh api` de convite e filiação a org, mesmo com
# termo privado no corpo. Antes, a classe de segmento aceitava contrabarra: `..\x`
# passava pela negação de `.`/`..` e era liberado. Agora o segmento recusa contrabarra,
# e o caso com termo no corpo sai 2 em vez de 0.
#
# Caixa em mktemp -d, apagada por trap. Os casos que deviam ser liberados seguem 0.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GATE="$SRC/hooks/gate-publicacao-destino.cjs"
RAIZ_POSIX="$(mktemp -d)"
RAIZ="$(cygpath -m "$RAIZ_POSIX" 2>/dev/null || printf '%s' "$RAIZ_POSIX")"
trap 'rm -rf "$RAIZ_POSIX"' EXIT

FALHAS=0
caso() { # nome, exit esperado, comando
  local nome="$1" esp="$2" cmd="$3" p s rc
  p=$(node -e 'const [c,cmd]=process.argv.slice(1);console.log(JSON.stringify({cwd:c,hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:cmd}}))' "$REPO" "$cmd")
  s=$(printf '%s' "$p" | env HOME="$H" RFM_ROOT="$D" GH_RESPONSE='{"isPrivate":false}' RAINFOREST_GH="node $D/gh-stub.cjs" GH_INVOCATIONS_FILE="$D/inv" node "$GATE" 2>&1); rc=$?
  if [ "$rc" = "$esp" ]; then
    echo "  ok   $nome (exit $rc)"
  else
    FALHAS=$((FALHAS + 1))
    echo "  FALHA $nome: esperava $esp, veio $rc"
    echo "$s" | sed 's/^/         /' | head -6
  fi
}

# Caixa: home com lista privada (termo sintético), repo com remoto público, stub de gh.
H="$RAIZ/home"; mkdir -p "$H/.rainforest"
printf '%s\n' "termo702" > "$H/.rainforest/termos-proibidos.txt"
D="$RAIZ/dados"; mkdir -p "$D"
REPO="$RAIZ/repo"; mkdir -p "$REPO"
(cd "$REPO" && git init -q && git config user.email t@t && git config user.name t && git config commit.gpgsign false \
  && echo x > ok.md && git add ok.md && git commit -qm base && git remote add origin https://github.com/dono/publico.git)
cat > "$D/gh-stub.cjs" <<'EOF'
process.stdout.write('{"isPrivate":false}');
EOF

BARRA="$(printf '\\')"

echo "== (D4) segmento de membro recusa contrabarra; o resto da isenção segue =="
caso "membro sem contrabarra com termo no corpo segue liberado" 0 \
  "gh api -X PUT orgs/o/memberships/u -f role=termo702"
caso "login com contrabarra (..\\x) com termo no corpo NÃO é liberado" 2 \
  "gh api -X PUT 'orgs/o/memberships/..${BARRA}x' -f role=termo702"
caso "org com contrabarra (..\\x) com termo no corpo NÃO é liberado" 2 \
  "gh api -X PUT 'orgs/..${BARRA}x/memberships/u' -f role=termo702"
caso "time com contrabarra no login NÃO é liberado" 2 \
  "gh api -X PUT 'orgs/o/teams/t/memberships/..${BARRA}x' -f role=termo702"

echo "== resultado: $((4 - FALHAS)) de 4 casos ok =="
[ "$FALHAS" -eq 0 ]
