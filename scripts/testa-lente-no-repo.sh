#!/usr/bin/env bash
# Trava do repo real: a lente (scripts/lente-icm.cjs) não pode achar caminho quebrado
# nem achado que nasça do AGENTS.md da raiz. A lente sai com exit 0 mesmo com achados,
# por isso o veredito lê o texto da saída.
# Uso: bash scripts/testa-lente-no-repo.sh

set -u
RAIZ="$(git rev-parse --show-toplevel)"
TMP="$(mktemp -d)" || exit 1
trap 'rm -rf "$TMP"' EXIT

ok=0; falhou=0
passou() { ok=$((ok+1)); echo "ok $1"; }
falhou_em() { falhou=$((falhou+1)); echo "FALHOU $1"; }

# veredito_lente ARQUIVO EXIT: imprime as linhas que reprovaram e devolve 1 se reprovou, 0 se aprovou
veredito_lente() {
  local arq="$1" saida_lente="$2" reprovou=0 linha achados
  if [ "$saida_lente" -ne 0 ]; then
    echo "exit da lente $saida_lente"
    reprovou=1
  fi
  linha=$(grep -m1 '^caminhos: ' "$arq")
  if [ -z "$linha" ]; then
    echo "sem linha caminhos:"
    reprovou=1
  elif [[ "$linha" != *", 0 quebrados,"* ]]; then
    echo "$linha"
    grep '^quebrado ' "$arq"
    reprovou=1
  fi
  achados=$(grep -E '^[a-z-]+ AGENTS\.md:|\(em AGENTS\.md\)$' "$arq")
  if [ -n "$achados" ]; then
    printf '%s\n' "$achados"
    reprovou=1
  fi
  return $reprovou
}

# (a) repo real sem caminho quebrado
node "$RAIZ/scripts/lente-icm.cjs" --raiz "$RAIZ" > "$TMP/real.txt" 2>&1
EXIT_REAL=$?
if veredito_lente "$TMP/real.txt" "$EXIT_REAL"; then
  passou "repo real sem caminho quebrado"
else
  falhou_em "repo real sem caminho quebrado"
fi

# (b) quebrado em SKILL.md reprova
F="$TMP/b"
mkdir -p "$F/outro" "$F/skills/x"
printf '%s\n' '# alvo' > "$F/outro/alvo.md"
printf '%s\n' '# x' 'ver `docs/alvo.md`' > "$F/skills/x/SKILL.md"
node "$RAIZ/scripts/lente-icm.cjs" --raiz "$F" > "$TMP/b.txt" 2>&1
EXIT_B=$?
if veredito_lente "$TMP/b.txt" "$EXIT_B"; then
  falhou_em "quebrado em SKILL.md reprova"
else
  passou "quebrado em SKILL.md reprova"
fi

# (c) sem-alvo no AGENTS.md da raiz reprova
F="$TMP/c"
mkdir -p "$F"
printf '%s\n' '# raiz' '- ver `docs/nao-existe.md`' > "$F/AGENTS.md"
node "$RAIZ/scripts/lente-icm.cjs" --raiz "$F" > "$TMP/c.txt" 2>&1
EXIT_C=$?
if veredito_lente "$TMP/c.txt" "$EXIT_C"; then
  falhou_em "sem-alvo no AGENTS.md da raiz reprova"
else
  passou "sem-alvo no AGENTS.md da raiz reprova"
fi

# (d) sem-alvo fora do AGENTS.md passa
F="$TMP/d"
mkdir -p "$F/skills/x"
printf '%s\n' '# x' 'ver `docs/nao-existe.md`' > "$F/skills/x/SKILL.md"
node "$RAIZ/scripts/lente-icm.cjs" --raiz "$F" > "$TMP/d.txt" 2>&1
EXIT_D=$?
if veredito_lente "$TMP/d.txt" "$EXIT_D"; then
  passou "sem-alvo fora do AGENTS.md passa"
else
  falhou_em "sem-alvo fora do AGENTS.md passa"
fi

# (e) a (h): saída da lente fixa, para os ramos do veredito que o repo e as
# fixtures acima não alcançam. Cada caso grava a saída num arquivo e passa o exit.
saida_fixa() { # <nome> <exit da lente> <esperado: aprova|reprova> <linhas...>
  local nome="$1" exit_lente="$2" esperado="$3"; shift 3
  printf '%s
' "$@" > "$TMP/fixa.txt"
  if veredito_lente "$TMP/fixa.txt" "$exit_lente" > /dev/null; then obtido=aprova; else obtido=reprova; fi
  if [ "$obtido" = "$esperado" ]; then passou "$nome"; else falhou_em "$nome"; fi
}
saida_fixa "10 quebrados reprova" 0 reprova 'caminhos: 12 citados, 10 quebrados, 0 sem alvo no repo'
saida_fixa "sem linha caminhos reprova" 0 reprova 'CAMINHOS'
saida_fixa "exit da lente diferente de 0 reprova" 1 reprova 'caminhos: 1 citados, 0 quebrados, 0 sem alvo no repo'
saida_fixa "AGENTS.md fora da raiz nao conta" 0 aprova 'sem-alvo skills/x/AGENTS.md:1 -> docs/n.md' 'caminhos: 1 citados, 0 quebrados, 1 sem alvo no repo'

echo "== resultado: $ok ok, $falhou falha(s) =="
[ "$ok" -eq 8 ] && [ "$falhou" -eq 0 ]
