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

# fixture do "pronto quando": CLAUDE.md (4000 B) com citações nas linhas 3 a 7, e outro/movido.md
montar_fixture() {
  local f="$1"
  mkdir -p "$f/docs" "$f/a" "$f/skills/x" "$f/outro"
  printf '%s\n' '# Fixture' '' 'Cita `docs/existe.md`.' 'Cita `docs/nao-existe.md`.' 'Cita `a/b.cjs:99`.' 'Cita `docs/movido.md`.' 'Cita `ZZ.prw#Fn`.' > "$f/CLAUDE.md"
  preenche "$f/CLAUDE.md" 4000
  printf '%s\n' '# existe' > "$f/docs/existe.md"
  printf '%s\n' '# movido' > "$f/outro/movido.md"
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
if [ "$EXIT_FIX" -eq 0 ] && grep -qF 'quebrado CLAUDE.md:6 -> docs/movido.md (existe em outro/movido.md)' "$T/saida.txt"; then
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
if grep -qF 'caminhos: 5 citados, 2 quebrados, 2 sem alvo no repo' "$T/saida.txt"; then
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
  && grep -qF 'caminhos: 5 citados, 2 quebrados, 2 sem alvo no repo' "$T/saida-wt.txt"; then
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

# 9. nome sem alvo no repo sai como sem-alvo (e nao como quebrado)
if grep -qF 'sem-alvo CLAUDE.md:4 -> docs/nao-existe.md' "$T/saida.txt" \
  && ! grep -q 'quebrado CLAUDE.md:4' "$T/saida.txt"; then
  passou "nome sem alvo no repo sai como sem-alvo"
else
  falhou_em "nome sem alvo no repo sai como sem-alvo"
fi

# 10. ancora de arquivo ausente sai como sem-alvo
if grep -qF 'sem-alvo ZZ.prw#Fn (em CLAUDE.md)' "$T/saida.txt"; then
  passou "ancora de arquivo ausente sai como sem-alvo"
else
  falhou_em "ancora de arquivo ausente sai como sem-alvo"
fi

# 11. raiz que nao existe sai 1
node "$LENTE" --raiz "$T/nao-existe" > "$T/saida-raiz.txt" 2> "$T/err-raiz.txt"
EXIT_RAIZ=$?
if [ "$EXIT_RAIZ" -eq 1 ]; then
  passou "raiz que nao existe sai 1"
else
  falhou_em "raiz que nao existe sai 1 (exit $EXIT_RAIZ)"
fi

# 12. citacao relativa ao arquivo que cita existe (nada na raiz com esse caminho)
REL="$T/rel"
mkdir -p "$REL/skills/x/references"
printf '%s\n' '# Skill' 'Ver `references/ok.md`.' > "$REL/skills/x/SKILL.md"
printf '%s\n' '# ok' > "$REL/skills/x/references/ok.md"
node "$LENTE" --raiz "$REL" > "$T/saida-rel.txt" 2> "$T/err-rel.txt"
EXIT_REL=$?
if [ "$EXIT_REL" -eq 0 ] && grep -qF 'caminhos: 1 citados, 0 quebrados, 0 sem alvo no repo' "$T/saida-rel.txt" \
  && ! grep -q 'references/ok.md' "$T/saida-rel.txt"; then
  passou "citacao relativa ao arquivo que cita existe"
else
  falhou_em "citacao relativa ao arquivo que cita existe (exit $EXIT_REL)"
fi

# 13. worktree aninhado sob a raiz nao e medido (worktrees, node_modules e .git ficam fora)
NI="$T/nested"
mkdir -p "$NI/.claude/worktrees/w/skills/y" "$NI/node_modules/p" "$NI/.git" "$NI/skills/ok"
printf '%s\n' '# y' > "$NI/.claude/worktrees/w/skills/y/SKILL.md"
printf '%s\n' '# p' > "$NI/node_modules/p/SKILL.md"
printf '%s\n' '# g' > "$NI/.git/SKILL.md"
printf '%s\n' '# ok' > "$NI/skills/ok/SKILL.md"
node "$LENTE" --raiz "$NI" > "$T/saida-ni.txt" 2> "$T/err-ni.txt"
EXIT_NI=$?
ROWS_NI=$(grep "$TAB" "$T/saida-ni.txt")
if [ "$EXIT_NI" -eq 0 ] && [ "$(printf '%s\n' "$ROWS_NI" | grep -c .)" -eq 1 ] \
  && printf '%s\n' "$ROWS_NI" | grep -qF 'skills/ok/SKILL.md'; then
  passou "worktree aninhado sob a raiz nao e medido"
else
  falhou_em "worktree aninhado sob a raiz nao e medido (exit $EXIT_NI)"
fi

# 14. citacao excluida nao e medida (~, /, .claude/ e <p> ficam fora da conta)
EX="$T/excl"
mkdir -p "$EX/skills/e"
printf '%s\n' '# e' 'Cita `~/x/y.md`, `/abs/y.md`, `.claude/z/y.md` e `<p>/y.md`.' > "$EX/skills/e/SKILL.md"
node "$LENTE" --raiz "$EX" > "$T/saida-ex.txt" 2> "$T/err-ex.txt"
EXIT_EX=$?
if [ "$EXIT_EX" -eq 0 ] && grep -qF 'caminhos: 0 citados, 0 quebrados, 0 sem alvo no repo' "$T/saida-ex.txt" \
  && ! grep -qF 'y.md' "$T/saida-ex.txt"; then
  passou "citacao excluida nao e medida"
else
  falhou_em "citacao excluida nao e medida (exit $EXIT_EX)"
fi

# 15. situacao abaixo: SKILL.md de 400 bytes sai com 100 tokens e situacao abaixo
AB="$T/abaixo"
mkdir -p "$AB/skills/b"
printf '%s\n' '# B' > "$AB/skills/b/SKILL.md"
preenche "$AB/skills/b/SKILL.md" 400
node "$LENTE" --raiz "$AB" > "$T/saida-ab.txt" 2> "$T/err-ab.txt"
EXIT_AB=$?
if [ "$EXIT_AB" -eq 0 ] && grep -qF "100${TAB}L2${TAB}200-500${TAB}abaixo${TAB}skills/b/SKILL.md" "$T/saida-ab.txt"; then
  passou "situacao abaixo"
else
  falhou_em "situacao abaixo (exit $EXIT_AB)"
fi

# 16. agents e context entram com a camada certa (AGENTS da raiz L0; CONTEXT e AGENTS de sub L2)
CM="$T/camadas"
mkdir -p "$CM/sub" "$CM/skills/c"
printf '%s\n' '# agents' > "$CM/AGENTS.md"
printf '%s\n' '# ctx' > "$CM/skills/c/CONTEXT.md"
printf '%s\n' '# sub' > "$CM/sub/AGENTS.md"
node "$LENTE" --raiz "$CM" > "$T/saida-cm.txt" 2> "$T/err-cm.txt"
EXIT_CM=$?
CAM_A=$(awk -F"$TAB" '$5=="AGENTS.md"{print $2}' "$T/saida-cm.txt")
CAM_C=$(awk -F"$TAB" '$5=="skills/c/CONTEXT.md"{print $2}' "$T/saida-cm.txt")
CAM_S=$(awk -F"$TAB" '$5=="sub/AGENTS.md"{print $2}' "$T/saida-cm.txt")
if [ "$EXIT_CM" -eq 0 ] && [ "$CAM_A" = L0 ] && [ "$CAM_C" = L2 ] && [ "$CAM_S" = L2 ]; then
  passou "agents e context entram com a camada certa"
else
  falhou_em "agents e context entram com a camada certa (AGENTS=$CAM_A CONTEXT=$CAM_C sub=$CAM_S exit $EXIT_CM)"
fi

# 17. span de crase dupla nao esconde a citacao seguinte
CD="$T/crase"
mkdir -p "$CD/skills/d"
printf '%s\n' '# d' 'ver ``dup`` `docs/falta3.md`' > "$CD/skills/d/SKILL.md"
node "$LENTE" --raiz "$CD" > "$T/saida-cd.txt" 2> "$T/err-cd.txt"
EXIT_CD=$?
if [ "$EXIT_CD" -eq 0 ] && grep -qF 'sem-alvo skills/d/SKILL.md:2 -> docs/falta3.md' "$T/saida-cd.txt"; then
  passou "span de crase dupla nao esconde a citacao seguinte"
else
  falhou_em "span de crase dupla nao esconde a citacao seguinte (exit $EXIT_CD)"
fi

# 18. caminho relativo a raiz do plugin (pasta com .claude-plugin/) existe; sem o marcador, quebrado
PL="$T/plugins"
mkdir -p "$PL/pa/.claude-plugin" "$PL/pa/hooks" "$PL/pa/skills/s" "$PL/pb/hooks" "$PL/pb/skills/s"
printf '%s\n' '{}' > "$PL/pa/.claude-plugin/plugin.json"
printf '%s\n' '// h' > "$PL/pa/hooks/trava-a.cjs"
printf '%s\n' '// h' > "$PL/pb/hooks/trava-b.cjs"
printf '%s\n' '# s' 'A trava (`hooks/trava-a.cjs`).' > "$PL/pa/skills/s/SKILL.md"
printf '%s\n' '# s' 'A trava (`hooks/trava-b.cjs`).' > "$PL/pb/skills/s/SKILL.md"
node "$LENTE" --raiz "$PL" > "$T/saida-pl.txt" 2> "$T/err-pl.txt"
EXIT_PL=$?
if [ "$EXIT_PL" -eq 0 ] && grep -qF 'caminhos: 2 citados, 1 quebrados, 0 sem alvo no repo' "$T/saida-pl.txt" \
  && ! grep -qF 'trava-a.cjs' "$T/saida-pl.txt" \
  && grep -qF 'quebrado pb/skills/s/SKILL.md:2 -> hooks/trava-b.cjs (existe em pb/hooks/trava-b.cjs)' "$T/saida-pl.txt"; then
  passou "caminho relativo a raiz do plugin existe; sem .claude-plugin, quebrado"
else
  falhou_em "caminho relativo a raiz do plugin existe; sem .claude-plugin, quebrado (exit $EXIT_PL)"
fi

echo "$ok ok, $falhou falha(s)"
[ "$falhou" -eq 0 ]
