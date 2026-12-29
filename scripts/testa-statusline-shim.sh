#!/usr/bin/env bash
# Bateria do shim statusline/statusline-command.sh: qual interprete ele escolhe.
#
# O shim procurava so `python`. No Ubuntu existe so `python3`, e a barra sumia
# sem aviso. No Windows, `python3` pode ser o atalho da Microsoft Store, que
# existe no PATH e nao roda nada: escolher pelo nome trocaria um sumico por outro.
#
# Os interpretes sao falsos e o PATH e so da caixa de areia, entao o resultado
# nao depende do Python desta maquina.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHIM="$SRC/statusline/statusline-command.sh"
SB="$(mktemp -d)"
trap 'rm -rf "$SB"' EXIT

ok=0; falhou=0
confere() { # <nome> <esperado> <obtido>
  if [ "$2" = "$3" ]; then ok=$((ok+1)); echo "  ok   $1"
  else falhou=$((falhou+1)); echo "  FALHA $1: esperava [$2], veio [$3]"; fi
}

# So o que o shim e os falsos usam, por caminho absoluto: o PATH da caixa nao
# tem /usr/bin, onde mora o python3 de verdade no Linux.
mkdir -p "$SB/ferramentas" "$SB/cache/1.0.0/statusline"
for f in ls head cat; do
  printf '#!%s\nexec "%s" "$@"\n' "$BASH" "$(command -v "$f")" > "$SB/ferramentas/$f"
done
chmod +x "$SB"/ferramentas/*
echo "# alvo" > "$SB/cache/1.0.0/statusline/statusline.py"

# Interprete que roda. No `-c` ele engole o stdin: se a sonda do shim nao
# isolar a entrada, o JSON da barra se perde e o caso falha.
bom() { # <caminho>
  mkdir -p "$(dirname "$1")"
  cat > "$1" <<EOF
#!$BASH
if [ "\${1:-}" = "-c" ]; then echo sonda >> "$SB/sondas"; cat >/dev/null; exit 0; fi
printf '%s|%s|' "\${0##*/}" "\${1##*/}"; cat
EOF
  chmod +x "$1"
}
# Atalho da Store: com argumento, escreve o convite no stderr e sai com erro.
atalho() { # <caminho>
  mkdir -p "$(dirname "$1")"
  printf '#!%s\necho "Python was not found; run without arguments to install from the Microsoft Store" >&2\nexit 49\n' "$BASH" > "$1"
  chmod +x "$1"
}

rodar() { # <pastas do PATH, separadas por :>  -> SAIDA (stdout+stderr) e CODIGO
  rm -f "$SB/sondas"
  SAIDA="$(printf '{"a":1}' | PATH="$1:$SB/ferramentas" RAINFOREST_STATUSLINE_CACHE="$SB/cache" "$BASH" "$SHIM" 2>&1)"
  CODIGO=$?
}
sondas() { if [ -f "$SB/sondas" ]; then grep -c . "$SB/sondas"; else echo 0; fi; }

echo "== shim da statusline: escolha do interprete =="

bom "$SB/so3/python3"
rodar "$SB/so3"
confere "so python3 (Ubuntu): roda com ele e recebe o JSON" 'python3|statusline.py|{"a":1}' "$SAIDA"
confere "so python3: sem sonda, a barra nao paga outro processo" 0 "$(sondas)"

bom "$SB/so/python"
rodar "$SB/so"
confere "so python (instalador do Windows): cai para ele" 'python|statusline.py|{"a":1}' "$SAIDA"

bom "$SB/ambos/python3"; bom "$SB/ambos/python"
rodar "$SB/ambos"
confere "os dois: python3 vence" 'python3|statusline.py|{"a":1}' "$SAIDA"

LOJA="$SB/Microsoft/WindowsApps"
atalho "$LOJA/python3"
rodar "$LOJA:$SB/so"
confere "python3 e o atalho da Store e python e de verdade: usa python" 'python|statusline.py|{"a":1}' "$SAIDA"

atalho "$LOJA/python"
rodar "$LOJA"
confere "so os dois atalhos da Store: calado" "" "$SAIDA"
confere "so os dois atalhos da Store: exit 0" 0 "$CODIGO"

bom "$SB/real/WindowsApps/python3"
rodar "$SB/real/WindowsApps"
confere "Python instalado pela Store: usa, e a sonda nao come o JSON" 'python3|statusline.py|{"a":1}' "$SAIDA"
confere "Python instalado pela Store: foi sondado" 1 "$(sondas)"

mkdir -p "$SB/vazio"
rodar "$SB/vazio"
confere "nenhum interprete: calado" "" "$SAIDA"
confere "nenhum interprete: exit 0" 0 "$CODIGO"

echo "-----------------------------------------"
echo "ok: $ok   falhou: $falhou"
[ "$falhou" = 0 ]
