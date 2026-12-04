#!/bin/bash
# Bateria do `marcar --estagio plano --status ok` com caminho declarado (#771, design 2026-12-04-plano-ausente).
# Uso: timeout 600 bash scripts/testa-plano-doc-ausente.sh
#
# A: `doc` declarado e ausente é recusado, e a saída cita `declarado em 'doc'`.
# B: `arquivo` declarado e ausente segue recusado (exit 2).
# C: `plano ok` sem `--json` segue gravando (as baterias de testa-estado.sh dependem disso).
# D: `doc` declarado e existente não é recusado por `declarado em`.
#
# Caixa git REAL em mktemp -d, apagada por trap. Uma raiz por caso, para um caso não
# contaminar outro. Sem caso pulado.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

SANDBOXES=()
novo_sandbox() { local d; d=$(mktemp -d); SANDBOXES+=("$d"); printf -v "$1" '%s' "$d"; }
cleanup() { for d in "${SANDBOXES[@]}"; do rm -rf "$d" 2>/dev/null || true; done; }
trap cleanup EXIT

# No Git Bash, /tmp/... não atravessa o node pelo ambiente: cygpath -m dá C:/...
misto() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
SRC_M="$(misto "$SRC")"
novo_sandbox SBP0
SBP="$(misto "$SBP0")/caixa"
mkdir -p "$SBP/scripts/lib" "$SBP/hooks/lib"
# Um cp por arquivo, com tudo o que o estado.cjs exige: o conferir-caixas lê cada cp e confere a caixa.
cp "$SRC/scripts/estado.cjs" "$SBP/scripts/"
cp "$SRC/scripts/conferir-fluxo.cjs" "$SBP/scripts/"
cp "$SRC/scripts/conferir-mutacao.cjs" "$SBP/scripts/"
cp "$SRC/scripts/conferir-categoria.cjs" "$SBP/scripts/"
cp "$SRC/scripts/painel-fluxo.cjs" "$SBP/scripts/"
cp "$SRC/scripts/lib/primeiro-prompt-jsonl.cjs" "$SBP/scripts/lib/"
cp "$SRC/scripts/lib/extrair-veredito.cjs" "$SBP/scripts/lib/"
cp "$SRC/scripts/lib/camadas.cjs" "$SBP/scripts/lib/"
cp "$SRC/scripts/lib/uso-contexto.cjs" "$SBP/scripts/lib/"
cp "$SRC/hooks/lib/raiz.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/config.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/trava-jsonl.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/pastas-docs.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/resolver-executavel.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/caminho-real.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/contar-ocorrencias.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/teto-despachos.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/caminho-leve.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/slug-branch.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/achados-revisor.cjs" "$SBP/hooks/lib/"
cp "$SRC/hooks/lib/ledger-fluxos.cjs" "$SBP/hooks/lib/"
touch "$SBP/FOCO.md"

# Isolamento: nada de CLAUDE_PROJECT_DIR nem RFM_ESTADO_ROOT do ambiente; config dir na caixa.
unset CLAUDE_PROJECT_DIR RFM_ESTADO_ROOT
HOME_SBOX="$SBP/home"; mkdir -p "$HOME_SBOX"
export HOME="$HOME_SBOX" USERPROFILE="$HOME_SBOX" CLAUDE_CONFIG_DIR="$HOME_SBOX/.claude-personal"

FALHAS=0
afirma() { # nome, esperado, obtido
  if [ "$2" = "$3" ]; then echo "  PASSOU: $1"; else echo "  FALHOU: $1 — esperado '$2', veio '$3'"; FALHAS=$((FALHAS + 1)); fi
}

# est <raiz> <args...>: o estado.cjs com a raiz do caso (RFM_ESTADO_ROOT), a partir dela.
est() {
  local r="$1"; shift
  (cd "$r" && RFM_ESTADO_ROOT="$r" node "$SRC_M/scripts/estado.cjs" "$@")
}

# novo_repo <dir>: repositório git com um commit base.txt.
novo_repo() {
  mkdir -p "$1"
  (cd "$1" && git init -q && git config user.email t@t && git config user.name t && git config commit.gpgsign false \
    && echo base > base.txt && git add base.txt && git commit -qm base)
}

# inicia <raiz> <slug>: chega até design aprovado, sem doc. Plano fica por fechar.
inicia() {
  est "$1" iniciar --slug "$2" >/dev/null
  est "$1" marcar --slug "$2" --estagio design --status aprovado >/dev/null
}

echo "=== A: doc declarado e ausente é recusado ==="
R="$SBP/repo-a"; novo_repo "$R"
inicia "$R" plano-a
SAIDA_A="$(est "$R" marcar --slug plano-a --estagio plano --status ok --json '{"doc":"docs/rainforest/planos/nao-existe.md"}' 2>&1)"; RC_A=$?
afirma "A: marcar plano ok com doc ausente sai 2" 2 "$RC_A"
case "$SAIDA_A" in
  *RECUSADO*) echo "  PASSOU: A cita RECUSADO" ;;
  *) echo "  FALHOU: A não cita RECUSADO — saída: $SAIDA_A"; FALHAS=$((FALHAS + 1)) ;;
esac
case "$SAIDA_A" in
  *"declarado em 'doc'"*) echo "  PASSOU: A cita declarado em 'doc'" ;;
  *) echo "  FALHOU: A não cita declarado em 'doc' — saída: $SAIDA_A"; FALHAS=$((FALHAS + 1)) ;;
esac

echo "=== B: arquivo declarado e ausente segue recusado ==="
R="$SBP/repo-b"; novo_repo "$R"
inicia "$R" plano-b
SAIDA_B="$(est "$R" marcar --slug plano-b --estagio plano --status ok --json '{"arquivo":"docs/rainforest/planos/nao-existe.md"}' 2>&1)"; RC_B=$?
afirma "B: marcar plano ok com arquivo ausente sai 2" 2 "$RC_B"
case "$SAIDA_B" in
  *"declarado em 'arquivo'"*) echo "  PASSOU: B cita declarado em 'arquivo'" ;;
  *) echo "  FALHOU: B não cita declarado em 'arquivo' — saída: $SAIDA_B"; FALHAS=$((FALHAS + 1)) ;;
esac

echo "=== C: plano ok sem --json segue gravando ==="
R="$SBP/repo-c"; novo_repo "$R"
inicia "$R" plano-c
SAIDA_C="$(est "$R" marcar --slug plano-c --estagio plano --status ok 2>&1)"; RC_C=$?
afirma "C: marcar plano ok sem --json sai 0" 0 "$RC_C"
[ "$RC_C" = 0 ] || echo "         $SAIDA_C"

echo "=== D: doc declarado e existente não é recusado por 'declarado em' ==="
R="$SBP/repo-d"; novo_repo "$R"
inicia "$R" plano-d
mkdir -p "$R/docs/rainforest/planos"
echo "# plano" > "$R/docs/rainforest/planos/p.md"
SAIDA_D="$(est "$R" marcar --slug plano-d --estagio plano --status ok --json '{"doc":"docs/rainforest/planos/p.md"}' 2>&1)"; RC_D=$?
case "$SAIDA_D" in
  *"declarado em"*) echo "  FALHOU: D recusou por declarado em, com o arquivo existindo — saída: $SAIDA_D"; FALHAS=$((FALHAS + 1)) ;;
  *) echo "  PASSOU: D não recusa por declarado em (exit $RC_D)" ;;
esac

echo "=== resultado: $((7 - FALHAS)) de 7 asserções passaram ==="
[ "$FALHAS" -eq 0 ]
