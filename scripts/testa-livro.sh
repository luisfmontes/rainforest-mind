#!/bin/bash
# Bateria do livro de repos (scripts/livro.cjs). Roda numa caixa de areia isolada:
# nada aqui toca o livro real do usuario. Uso: bash scripts/testa-livro.sh
#
# A caixa de areia e a raiz: RFM_ROOT aponta para dentro dela, e os arquivos
# copiados sao exatamente os que o script exige. Cada caso confere a saida real
# (exit e trecho da mensagem), e o arquivo do livro e conferido por contagem e
# por texto exato das linhas.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP="$(mktemp -d)"
SB="$TMP/sandbox"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$SB/scripts/lib" "$SB/hooks/lib" "$SB/vazia"
cp "$SRC/scripts/livro.cjs" "$SB/scripts/"
cp "$SRC/scripts/conferir-livro-de-repos.cjs" "$SB/scripts/"
cp "$SRC/scripts/lib/backup-rotativo.cjs" "$SB/scripts/lib/"
cp "$SRC/hooks/lib/trava-jsonl.cjs" "$SB/hooks/lib/"
# Sem a raiz.cjs na caixa, o require da raiz falha, o script cai na pasta do
# plugin e o RFM_ROOT e ignorado — o livro iria para a caixa por engano, e os
# casos pareceriam ok. Copiar a lib faz a cadeia de niveis valer de verdade.
cp "$SRC/hooks/lib/raiz.cjs" "$SB/hooks/lib/"
cd "$SB" || exit 1

# No Git Bash o caminho /tmp chega ao node em forma que ele nao resolve igual
# ao bash: a raiz vai em forma Windows (cygpath -m) quando o cygpath existe.
if command -v cygpath >/dev/null 2>&1; then SB_NODE="$(cygpath -m "$SB")"; else SB_NODE="$SB"; fi
export RFM_ROOT="$SB_NODE/raiz"
ALVO="$SB/raiz/livro-de-repos.jsonl"

A='{"repo":"a/b","data":"2026-12-01","veredito":"Instalar: instala","reprovou_em":"—","ultimo_push":"2026-11-30"}'

ok=0; falhou=0
SAIDA=""; EXIT=0

roda() { # entrada (stdin), argumentos do livro.cjs
  local entrada="$1"; shift
  SAIDA=$(printf '%s' "$entrada" | node scripts/livro.cjs "$@" 2>&1); EXIT=$?
}
roda_sem_stdin() { # argumentos do livro.cjs, sem entrada
  SAIDA=$(node scripts/livro.cjs "$@" 2>&1 </dev/null); EXIT=$?
}
verifica() { # nome, exit esperado, trecho que a saida tem de conter ("" = nao confere)
  local nome="$1" esp="$2" trecho="$3"
  if [ "$EXIT" = "$esp" ] && { [ -z "$trecho" ] || printf '%s\n' "$SAIDA" | grep -qF -- "$trecho"; }; then
    ok=$((ok+1)); echo "  ok   $nome (exit $EXIT)"
  else
    falhou=$((falhou+1)); echo "  FALHA $nome: esperava exit $esp e trecho [$trecho], veio exit $EXIT"
    printf '%s\n' "$SAIDA" | sed 's/^/         /'
  fi
}
linhas_do_livro() { # quantas linhas nao vazias o livro tem agora
  if [ -f "$ALVO" ]; then grep -c . "$ALVO"; else echo 0; fi
}

echo "== 1. registrar: entrada valida grava, duplicata e revisita =="
roda "$A" registrar
verifica "registrar grava a primeira linha" 0 "registrado: a/b (1 linhas no livro)"
[ "$(linhas_do_livro)" = "1" ] && { ok=$((ok+1)); echo "  ok   o livro tem 1 linha depois da primeira gravacao"; } \
  || { falhou=$((falhou+1)); echo "  FALHA o livro nao tem 1 linha: $(linhas_do_livro)"; }

roda "$A" registrar
verifica "mesma entrada de novo e recusada sem --revisita" 2 "repo já registrado em 2026-12-01; use --revisita"

roda "$(echo "$A" | sed 's/"repo":"a\/b"/"repo":"A\/B"/')" registrar
verifica "repo com caixa diferente conta como o mesmo repo" 2 "use --revisita"

roda "$A" registrar --revisita
verifica "com --revisita grava a segunda linha" 0 "(2 linhas no livro)"
if sed -n 2p "$ALVO" | grep -qF '"revisita_de":"2026-12-01"'; then
  ok=$((ok+1)); echo "  ok   a linha 2 traz revisita_de 2026-12-01"
else
  falhou=$((falhou+1)); echo "  FALHA a linha 2 nao traz revisita_de: $(sed -n 2p "$ALVO")"
fi
if sed -n 1p "$ALVO" | grep -q revisita_de; then
  falhou=$((falhou+1)); echo "  FALHA a linha 1 ganhou revisita_de sem ser revisita"
else
  ok=$((ok+1)); echo "  ok   a linha 1 ficou intacta (sem revisita_de)"
fi

echo
echo "== 2. vocabulario do veredito, depois do corte =="
roda '{"repo":"c/d","data":"2026-12-01","veredito":"Instalar: talvez"}' registrar
verifica "registrar recusa veredito fora do vocabulario pos-corte" 2 "instala | nao instala"
verifica "registrar recusa veredito: mensagem comeca por veredito recusado:" 2 "veredito recusado:"
roda '{"repo":"c/d","data":"2026-12-01","veredito":"talvez"}' registrar
verifica "registrar recusa veredito sem trilha, pos-corte" 2 "nenhum caminho de cascata declarado"
roda '{"repo":"antigo/r","data":"2026-08-01","veredito":"qualquer coisa"}' registrar
verifica "data no corte ou antes dele nao passa pelo vocabulario" 0 "(3 linhas no livro)"

echo
echo "== 3. entrada recusada antes de tocar o arquivo =="
md5_antes=$(md5sum "$ALVO" | cut -d' ' -f1)
roda '{nao json' registrar
verifica "stdin nao JSON" 2 "entrada não é um objeto JSON"
roda '[1,2]' registrar
verifica "stdin JSON que nao e objeto (array)" 2 "entrada não é um objeto JSON"
roda '{"repo":"x/y","data":"2026-12-01","veredito":"Instalar: instala","zz":1}' registrar
verifica "campo fora da lista aceita" 2 "campo desconhecido: zz"
roda '{"data":"2026-12-01","veredito":"Instalar: instala"}' registrar
verifica "campo obrigatorio ausente" 2 "campo obrigatório ausente: repo"
roda '{"repo":"","data":"2026-12-01","veredito":"Instalar: instala"}' registrar
verifica "campo obrigatorio como string vazia" 2 "campo obrigatório ausente: repo"
roda '{"repo":"x/y","data":"2026/12/01","veredito":"Instalar: instala"}' registrar
verifica "data fora do formato AAAA-MM-DD" 2 "data inválida"
roda '{"repo":"x/y","data":"2026-12-01","veredito":"Instalar: instala","relatorio":7}' registrar
verifica "campo opcional que nao e string" 2 "campo relatorio deve ser string"
roda '{"repo":"x/y","data":"2026-12-01","veredito":"Instalar: instala"}' registrar --revisita
verifica "--revisita sem registro anterior" 2 "--revisita sem registro anterior de x/y"

if [ "$md5_antes" = "$(md5sum "$ALVO" | cut -d' ' -f1)" ]; then
  ok=$((ok+1)); echo "  ok   o arquivo ficou identico apos as recusas (md5 igual)"
else
  falhou=$((falhou+1)); echo "  FALHA o arquivo mudou apesar das recusas"
fi

echo
echo "== 4. listar, contar e buscar =="
roda_sem_stdin listar
verifica "listar imprime as linhas" 0 "a/b"
if [ "$(printf '%s\n' "$SAIDA" | grep -c .)" = "3" ]; then
  ok=$((ok+1)); echo "  ok   listar imprimiu as 3 linhas do livro"
else
  falhou=$((falhou+1)); echo "  FALHA listar nao imprimiu 3 linhas: $(printf '%s\n' "$SAIDA" | grep -c .)"
fi
roda_sem_stdin listar --contar
if [ "$EXIT" = "0" ] && [ "$SAIDA" = "3" ]; then
  ok=$((ok+1)); echo "  ok   listar --contar imprimiu exatamente 3"
else
  falhou=$((falhou+1)); echo "  FALHA listar --contar: exit $EXIT, saida [$SAIDA]"
fi
roda_sem_stdin buscar A/B
if [ "$EXIT" = "0" ] && [ "$(printf '%s\n' "$SAIDA" | grep -c .)" = "2" ]; then
  ok=$((ok+1)); echo "  ok   buscar A/B devolve as 2 linhas do repo, sem diferenca de caixa"
else
  falhou=$((falhou+1)); echo "  FALHA buscar A/B: exit $EXIT, linhas $(printf '%s\n' "$SAIDA" | grep -c .)"
fi
roda_sem_stdin buscar zzz
verifica "buscar sem resultado imprime nenhum" 0 "nenhum"
SAIDA=$(RFM_ROOT="$SB_NODE/vazia" node scripts/livro.cjs listar 2>&1 </dev/null); EXIT=$?
verifica "listar sem o arquivo imprime livro vazio" 0 "livro vazio"

echo
echo "== 5. uso e subcomando =="
roda_sem_stdin subcomandoinexistente
verifica "subcomando desconhecido imprime erro e sai com 1" 1 "subcomando desconhecido"
roda_sem_stdin
verifica "subcomando ausente imprime erro e sai com 1" 1 "subcomando ausente"
roda_sem_stdin --help
verifica "--help imprime o uso" 0 "uso: node scripts/livro.cjs"

echo
echo "== 6. importar a tabela markdown =="
TABELA="$TMP/tabela.md"
cat > "$TABELA" <<'EOF'
# Livro de teste

## Avaliados

| Repo | Data | Veredito | Reprovou em | Último push visto |
|---|---|---|---|---|
| `x/y` | 2026-08-01 | Instalar: instala | — | 2026-07-30 |
| `x/y` | 2026-09-01 | Não instalar: trava verde | falhou no teste de escrita, ver relatorios/2026-09-01-trava-verde-que-so-testava-escrita.md | 2026-08-30 |
| `x/y` | 2026-10-01 | Instalar: instala | — | 2026-09-30 |
| `p/q` | 2026-10-10 | Instalar → Enxertar: enxerta | anti-slop, ver relatorios/2026-10-10-anti-slop-tres-repos.md | — |
EOF
TABELA_VAZIA="$TMP/vazia.md"
cat > "$TABELA_VAZIA" <<'EOF'
## Avaliados

| Repo | Data | Veredito |
|---|---|---|
EOF
if command -v cygpath >/dev/null 2>&1; then
  TABELA_NODE="$(cygpath -m "$TABELA")"; TABELA_VAZIA_NODE="$(cygpath -m "$TABELA_VAZIA")"
else
  TABELA_NODE="$TABELA"; TABELA_VAZIA_NODE="$TABELA_VAZIA"
fi
RAIZ_IMPORT="$SB_NODE/raiz-import"
IMP="$SB/raiz-import/livro-de-repos.jsonl"

importa() { # caminho da tabela (no formato do node)
  SAIDA=$(RFM_ROOT="$RAIZ_IMPORT" node scripts/livro.cjs importar --tabela "$1" 2>&1); EXIT=$?
}
linha_tem() { # numero da linha, trecho que ela tem de conter
  local n="$1" trecho="$2"
  if [ -f "$IMP" ] && sed -n "${n}p" "$IMP" | grep -qF -- "$trecho"; then
    ok=$((ok+1)); echo "  ok   linha $n do JSONL contem $trecho"
  else
    falhou=$((falhou+1)); echo "  FALHA linha $n do JSONL nao contem $trecho: $(sed -n "${n}p" "$IMP" 2>/dev/null)"
  fi
}

importa "$TABELA_NODE"
verifica "importar grava a tabela num livro vazio" 0 "importadas: 4"
linha_tem 2 '"revisita_de":"2026-08-01"'
linha_tem 3 '"revisita_de":"2026-09-01"'
if [ -f "$IMP" ] && sed -n 1p "$IMP" | grep -q revisita_de; then
  falhou=$((falhou+1)); echo "  FALHA a primeira ocorrencia de x/y ganhou revisita_de"
else
  ok=$((ok+1)); echo "  ok   a primeira ocorrencia de x/y nao tem revisita_de"
fi
linha_tem 2 '"relatorio":"relatorios/2026-09-01-trava-verde-que-so-testava-escrita.md"'
linha_tem 4 '"relatorio":"relatorios-repos/2026-10-10-anti-slop-tres-repos.md"'
linha_tem 2 '"reprovou_em":"falhou no teste de escrita, ver relatorios/2026-09-01-trava-verde-que-so-testava-escrita.md"'
linha_tem 4 '"reprovou_em":"anti-slop, ver relatorios/2026-10-10-anti-slop-tres-repos.md"'
if [ -f "$IMP" ] && [ "$(grep -c . "$IMP")" = "4" ]; then
  ok=$((ok+1)); echo "  ok   o JSONL tem as 4 linhas da tabela"
else
  falhou=$((falhou+1)); echo "  FALHA o JSONL nao tem 4 linhas"
fi

sha_antes=$(sha256sum "$IMP" | cut -d' ' -f1)
importa "$TABELA_NODE"
verifica "importar de novo recusa destino que ja tem linhas" 2 "importar só grava em livro vazio"
sha_depois=$(sha256sum "$IMP" | cut -d' ' -f1)
if [ "$sha_antes" = "$sha_depois" ]; then
  ok=$((ok+1)); echo "  ok   o JSONL ficou identico (sha256 igual) depois da recusa"
else
  falhou=$((falhou+1)); echo "  FALHA o JSONL mudou depois da recusa"
fi

importa "$TABELA_VAZIA_NODE"
verifica "tabela sem linhas de dados sai com 1" 1 "não tem linhas de dados"
importa "$SB_NODE/nao-existe.md"
verifica "tabela inexistente sai com 1" 1 "tabela não encontrada"
roda_sem_stdin importar
verifica "importar sem --tabela imprime o uso e sai com 1" 1 "importar precisa de --tabela"
roda_sem_stdin --help
verifica "--help cita o subcomando importar" 0 "importar --tabela"

echo
echo "== 6b. importar confere a tabela antes de gravar; livro corrompido sai sem stack =="
# Cada recusa sai antes de criar a raiz de teste: se o livro aparecer, gravou errado.
RAIZ_RECUSA="$SB/raiz-recusa"
cat > "$SB/tab-ordem.md" <<'EOF'
## Avaliados

| Data | Repo | Veredito |
|---|---|---|
| `x/y` | 2026-08-01 | Instalar: instala |
EOF
cat > "$SB/tab-sem-cabecalho.md" <<'EOF'
## Avaliados

| `x/y` | 2026-08-01 | Instalar: instala |
| `p/q` | 2026-08-02 | Instalar: instala |
EOF
cat > "$SB/tab-data-ruim.md" <<'EOF'
## Avaliados

| Repo | Data | Veredito |
|---|---|---|
| `x/y` | 01/08/2026 | Instalar: instala |
EOF

SAIDA=$(RFM_ROOT="$SB_NODE/raiz-recusa" node scripts/livro.cjs importar --tabela "$SB_NODE/tab-ordem.md" 2>&1); EXIT=$?
verifica "importar recusa tabela com cabecalho fora da ordem" 1 "cabeçalho da tabela inesperado"
SAIDA=$(RFM_ROOT="$SB_NODE/raiz-recusa" node scripts/livro.cjs importar --tabela "$SB_NODE/tab-sem-cabecalho.md" 2>&1); EXIT=$?
verifica "importar recusa tabela sem cabecalho" 1 "cabeçalho da tabela inesperado"
SAIDA=$(RFM_ROOT="$SB_NODE/raiz-recusa" node scripts/livro.cjs importar --tabela "$SB_NODE/tab-data-ruim.md" 2>&1); EXIT=$?
verifica "importar recusa linha de dado sem data valida" 1 "data fora de AAAA-MM-DD"
if [ ! -e "$RAIZ_RECUSA/livro-de-repos.jsonl" ]; then
  ok=$((ok+1)); echo "  ok   as tres recusas de importar nao gravaram nada"
else
  falhou=$((falhou+1)); echo "  FALHA uma recusa de importar gravou o livro"
fi

RAIZ_NULL="$SB/raiz-null"
mkdir -p "$RAIZ_NULL"
printf 'null\n' > "$RAIZ_NULL/livro-de-repos.jsonl"
SAIDA=$(RFM_ROOT="$SB_NODE/raiz-null" node scripts/livro.cjs listar 2>&1 </dev/null); EXIT=$?
if [ "$EXIT" = "1" ] && printf '%s\n' "$SAIDA" | grep -qF "erro: livro corrompido na linha 1" && ! printf '%s\n' "$SAIDA" | grep -qF '    at '; then
  ok=$((ok+1)); echo "  ok   livro com linha null sai 1 sem stack (exit $EXIT)"
else
  falhou=$((falhou+1)); echo "  FALHA livro com linha null sai 1 sem stack: exit $EXIT"
  printf '%s\n' "$SAIDA" | sed 's/^/         /'
fi

ANTES_DATA=$(linhas_do_livro)
roda '{"repo":"a/b","data":"2026-13-45","veredito":"Instalar: instala"}' registrar
verifica "registrar recusa data 2026-13-45" 2 "data inválida"
if [ "$(linhas_do_livro)" = "$ANTES_DATA" ]; then
  ok=$((ok+1)); echo "  ok   a data impossivel nao entrou no livro"
else
  falhou=$((falhou+1)); echo "  FALHA a data impossivel entrou no livro"
fi

echo
echo "== 7. sem RFM_ROOT nem marcador, o livro vai para o HOME =="
# Sem a variavel, sem CLAUDE_PROJECT_DIR, com cwd vazio e sem marcador na copia do
# plugin, a cadeia de raiz cai no HOME. Se o fallback apontar para o plugin, o livro
# cai na caixa e este caso fica vermelho.
CASA="$TMP/casa"; CWD_VAZIO="$TMP/cwd-vazio"
mkdir -p "$CASA" "$CWD_VAZIO"
if command -v cygpath >/dev/null 2>&1; then CASA_NODE="$(cygpath -m "$CASA")"; SCRIPT_NODE="$(cygpath -m "$SB")/scripts/livro.cjs"; else CASA_NODE="$CASA"; SCRIPT_NODE="$SB/scripts/livro.cjs"; fi
SAIDA=$(cd "$CWD_VAZIO" && printf '%s' "$A" | env -u RFM_ROOT -u CLAUDE_PROJECT_DIR HOME="$CASA_NODE" USERPROFILE="$CASA_NODE" node "$SCRIPT_NODE" registrar 2>&1); EXIT=$?
verifica "sem RFM_ROOT nem marcador, registrar grava em HOME/.rainforest" 0 "registrado: a/b (1 linhas no livro)"
if [ -f "$CASA/.rainforest/livro-de-repos.jsonl" ] && [ "$(grep -c . "$CASA/.rainforest/livro-de-repos.jsonl")" = "1" ] && [ ! -e "$SB/livro-de-repos.jsonl" ]; then
  ok=$((ok+1)); echo "  ok   HOME/.rainforest tem 1 linha e a pasta do plugin nao recebeu livro"
else
  falhou=$((falhou+1)); echo "  FALHA livro fora do HOME/.rainforest, ou gravado na pasta do plugin"
fi

echo
echo "== placar =="
echo "  $ok ok, $falhou falha(s)"
[ "$falhou" = "0" ]
