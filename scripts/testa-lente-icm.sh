#!/bin/bash
# Bateria da lente ICM (scripts/lente-icm.cjs). Monta fixtures num mktemp -d e
# confere a saída real do script, caso por caso.
# Uso: bash scripts/testa-lente-icm.sh

set -u
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LENTE="$DIR/scripts/lente-icm.cjs"
T="$(mktemp -d)" || exit 1
trap 'rm -rf "$T"' EXIT

ok=0; falhou=0
passou() { ok=$((ok+1)); echo "  ok   $1"; }
falhou_em() { falhou=$((falhou+1)); echo "  FALHA $1"; }
TAB=$(printf '\t')

# preenche $1 com 'x' até ter exatamente $2 bytes (o conteúdo já escrito fica no começo)
preenche() {
  local arq="$1" tam="$2" atual pad
  atual=$(wc -c < "$arq")
  pad=$((tam - atual))
  if [ "$pad" -gt 0 ]; then head -c "$pad" /dev/zero | tr '\0' x >> "$arq"; fi
}

# fixture do "pronto quando": CLAUDE.md (4000 B) com citação na linha 3, 4 e 5
montar_fixture() {
  local f="$1"
  mkdir -p "$f/docs" "$f/a" "$f/skills/x"
  printf '%s\n' '# Fixture' '' 'Cita `docs/existe.md`.' 'Cita `docs/nao-existe.md`.' 'Cita `a/b.cjs:99`.' > "$f/CLAUDE.md"
  preenche "$f/CLAUDE.md" 4000
  printf '%s\n' '# existe' > "$f/docs/existe.md"
  printf '%s\n' 'um' 'dois' 'tres' > "$f/a/b.cjs"
  printf '%s\n' '# Skill x' 'Sem citações.' > "$f/skills/x/SKILL.md"
  preenche "$f/skills/x/SKILL.md" 1200
}

FIX="$T/fixture"
montar_fixture "$FIX"
node "$LENTE" --raiz "$FIX" > "$T/saida.txt" 2> "$T/err.txt"
EXIT_FIX=$?
SAIDA=$(cat "$T/saida.txt")

# 1. caminho simples inexistente sai como quebrado
if [ "$EXIT_FIX" -eq 0 ] && grep -qF 'quebrado CLAUDE.md:4 -> docs/nao-existe.md' "$T/saida.txt"; then
  passou "caminho simples inexistente sai como quebrado"
else
  falhou_em "caminho simples inexistente sai como quebrado (exit $EXIT_FIX)"
fi

# 2. caminho que existe nao aparece
if grep -q 'docs/existe.md' "$T/saida.txt"; then
  falhou_em "caminho que existe nao aparece"
else
  passou "caminho que existe nao aparece"
fi

# 3. ancora com linha fora sai linha-fora
if grep -qF 'linha-fora a/b.cjs:99 (em CLAUDE.md)' "$T/saida.txt"; then
  passou "ancora com linha fora sai linha-fora"
else
  falhou_em "ancora com linha fora sai linha-fora"
fi

# 4. resumo conta simples e ancoras
if grep -qF 'caminhos: 3 citados, 2 quebrados' "$T/saida.txt"; then
  passou "resumo conta simples e ancoras"
else
  falhou_em "resumo conta simples e ancoras"
fi

# 5. tamanho em ordem decrescente com camada e faixa
L_CLAUDE=$(grep -nF "1000${TAB}L0${TAB}300-800${TAB}acima${TAB}CLAUDE.md" "$T/saida.txt" | cut -d: -f1)
L_SKILL=$(grep -nF "300${TAB}L2${TAB}200-500${TAB}dentro${TAB}skills/x/SKILL.md" "$T/saida.txt" | cut -d: -f1)
if [ -n "$L_CLAUDE" ] && [ -n "$L_SKILL" ] && [ "$L_CLAUDE" -lt "$L_SKILL" ]; then
  passou "tamanho em ordem decrescente com camada e faixa"
else
  falhou_em "tamanho em ordem decrescente com camada e faixa (claude=$L_CLAUDE skill=$L_SKILL)"
fi

# 6. cada secao abre com titulo e comando
L1=$(sed -n 1p "$T/saida.txt")
L2=$(sed -n 2p "$T/saida.txt")
L_TAM=$(grep -n '^TAMANHO$' "$T/saida.txt" | cut -d: -f1)
L_TAM_CMD=$(sed -n "$((L_TAM + 1))p" "$T/saida.txt" 2>/dev/null)
if [ "$L1" = "CAMINHOS" ] && [ "${L2#comando: node scripts/lente-icm.cjs --raiz }" != "$L2" ] \
  && [ -n "$L_TAM" ] && [ "${L_TAM_CMD#comando: node scripts/lente-icm.cjs --raiz }" != "$L_TAM_CMD" ]; then
  passou "cada secao abre com titulo e comando"
else
  falhou_em "cada secao abre com titulo e comando (l1=$L1)"
fi

# 7. raiz dentro de .claude/worktrees ainda mede
CASO="$T/.claude/worktrees/caso"
mkdir -p "$CASO"
cp -R "$FIX/." "$CASO/"
node "$LENTE" --raiz "$CASO" > "$T/saida-wt.txt" 2> "$T/err-wt.txt"
EXIT_WT=$?
if [ "$EXIT_WT" -eq 0 ] \
  && grep -qF "1000${TAB}L0${TAB}300-800${TAB}acima${TAB}CLAUDE.md" "$T/saida-wt.txt" \
  && grep -qF "300${TAB}L2${TAB}200-500${TAB}dentro${TAB}skills/x/SKILL.md" "$T/saida-wt.txt" \
  && grep -qF 'caminhos: 3 citados, 2 quebrados' "$T/saida-wt.txt"; then
  passou "raiz dentro de .claude/worktrees ainda mede"
else
  falhou_em "raiz dentro de .claude/worktrees ainda mede (exit $EXIT_WT)"
fi

# 8. flag desconhecida sai 1
node "$LENTE" --nao-existe > "$T/saida-flag.txt" 2> "$T/err-flag.txt"
EXIT_FLAG=$?
if [ "$EXIT_FLAG" -eq 1 ]; then
  passou "flag desconhecida sai 1"
else
  falhou_em "flag desconhecida sai 1 (exit $EXIT_FLAG)"
fi

echo "$ok ok, $falhou falha(s)"
[ "$falhou" -eq 0 ]
