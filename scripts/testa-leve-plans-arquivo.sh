#!/bin/bash
# Bateria da guarda de `docs/plans` quando é ARQUIVO (2026-12-04-verificar-baratas, D3).
# Uso: timeout 300 bash scripts/testa-leve-plans-arquivo.sh
#
# Antes: `estado.cjs leve` caía com ENOTDIR no readdirSync de docs/plans, e
# `temPastaDePlans` aceitava arquivo por existsSync. Agora a recusa do leve diz o
# que falta, e o leitor só aceita diretório.
#
# Caixa git REAL em mktemp -d, apagada por trap. Sem caso pulado.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

SANDBOXES=()
novo_sandbox() { local d; d=$(mktemp -d); SANDBOXES+=("$d"); printf -v "$1" '%s' "$d"; }
cleanup() { for d in "${SANDBOXES[@]}"; do rm -rf "$d" 2>/dev/null || true; done; }
trap cleanup EXIT

# No Git Bash, /c/... e /tmp/... não atravessam o node pelo ambiente: cygpath -m dá C:/...
misto() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
SRC_M="$(misto "$SRC")"
novo_sandbox SBX0
SBX="$(misto "$SBX0")"

# Isolamento: nada de ~/.rainforest nem de CLAUDE_PROJECT_DIR da sessão.
unset CLAUDE_PROJECT_DIR RFM_ESTADO_ROOT
export HOME="$SBX/home" USERPROFILE="$SBX/home"
mkdir -p "$SBX/home"

FALHAS=0
passou() { echo "  PASSOU: $1"; }
falhou() { echo "  FALHOU: $1 — $2"; FALHAS=$((FALHAS + 1)); }

REPO="$SBX/repo"
mkdir -p "$REPO/docs"
(cd "$REPO" && git init -q && git symbolic-ref HEAD refs/heads/fluxo/x)
# docs/plans como ARQUIVO, e sem docs/rainforest/estado.
printf 'nao sou pasta\n' > "$REPO/docs/plans"

echo "=== docs/plans é arquivo: leve recusa com a mensagem do trilho, sem ENOTDIR ==="
ERR="$SBX/err-leve"
(cd "$REPO" && RFM_ESTADO_ROOT="$REPO" node "$SRC_M/scripts/estado.cjs" leve --motivo teste --repo "$(misto "$REPO")" >/dev/null 2>"$ERR")
RC=$?
if [ "$RC" -eq 2 ] && grep -q "RECUSADO: nem docs/rainforest/estado/" "$ERR" && ! grep -q "ENOTDIR" "$ERR"; then
  passou "leve recusa exit 2 com RECUSADO e sem ENOTDIR (exit=$RC)"
else
  falhou "leve com docs/plans arquivo" "exit=$RC stderr=$(cat "$ERR")"
fi

echo "=== temPastaDePlans: arquivo -> false; diretório -> true ==="
ler_tem() { # $1 = repo; imprime o retorno de temPastaDePlans
  node -e 'process.stdout.write(String(require(process.argv[1]).temPastaDePlans(process.argv[2])))' "$SRC_M/hooks/lib/caminho-leve.cjs" "$1"
}
VAL_ARQ="$(ler_tem "$REPO")"
if [ "$VAL_ARQ" = "false" ]; then
  passou "temPastaDePlans com docs/plans arquivo imprime false"
else
  falhou "temPastaDePlans com docs/plans arquivo" "saiu '$VAL_ARQ', esperado 'false'"
fi

rm -f "$REPO/docs/plans"
mkdir "$REPO/docs/plans"
VAL_DIR="$(ler_tem "$REPO")"
if [ "$VAL_DIR" = "true" ]; then
  passou "temPastaDePlans com docs/plans diretório imprime true"
else
  falhou "temPastaDePlans com docs/plans diretório" "saiu '$VAL_DIR', esperado 'true'"
fi

echo "=== resultado: $((2 - FALHAS)) de 2 casos passaram ==="
[ "$FALHAS" -eq 0 ]
