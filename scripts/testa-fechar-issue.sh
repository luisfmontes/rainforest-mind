#!/bin/bash
# Bateria para scripts/fechar-issue.cjs com trava: verifica que gh é do sandbox

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SBP="$(mktemp -d)"
trap 'rm -rf "$SBP"' EXIT
echo "(caixa de areia: $SBP)"

ok=0; falhou=0
test_ok() { ok=$((ok+1)); echo "  ok   $1"; }
test_fail() { falhou=$((falhou+1)); echo "  FALHA $1"; }

# Criar repositório git na caixa de areia (para validação de caminho)
(cd "$SBP" && git init . >/dev/null 2>&1 && git config user.email "t@t" && git config user.name "Test")

# Criar stub em batch
mkdir -p "$SBP/bin"
cat > "$SBP/bin/gh.cmd" <<'STUB'
@node "%~dp0gh-stub.js" %*
STUB
# Irmao `gh` sem extensao, para o resolver do Linux (que nao acha .cmd).
cat > "$SBP/bin/gh" <<'STUB'
#!/bin/sh
exec node "$(dirname "$0")/gh-stub.js" "$@"
STUB
chmod +x "$SBP/bin/gh"
# Stub em Node, nao em batch: o batch com `enabledelayedexpansion` escrevia o log
# num arquivo chamado literalmente `!GH_LOG!` quando rodava sob a suite inteira
# (expansao atrasada nao valia), e a bateria ficava vermelha so em paralelo.
cat > "$SBP/bin/gh-stub.js" <<'STUB'
const fs = require("fs");
const args = process.argv.slice(2);
const log = process.env.GH_LOG;
const EOL = require("os").EOL;
if (log) {
  fs.appendFileSync(log, "CHAMADA: gh " + args.join(" ") + EOL);
  const i = args.indexOf("--body-file");
  if (i >= 0 && args[i + 1]) {
    fs.appendFileSync(log, "CORPO:" + EOL + fs.readFileSync(args[i + 1], "utf8") + EOL + "---" + EOL);
  }
}
if (args[0] === "issue" && args[1] === "comment" && process.env.GH_COMMENT_FAIL) process.exit(1);
if (args[0] === "issue" && args[1] === "view" && args[3] === "--json" && args[4] === "body") {
  const com = process.env.GH_CORPO_COM_CRITERIO === "1";
  const semParenteses = process.env.GH_CORPO_SEM_PARENTESES === "1";
  const caret = process.env.GH_CORPO_CARET === "1";
  const canonico = process.env.GH_CORPO_CANONICO === "1";
  const prontoH2 = process.env.GH_CORPO_PRONTO_H2 === "1";
  const prontoNegrito = process.env.GH_CORPO_PRONTO_NEGRITO === "1";
  const prontoLinha = process.env.GH_CORPO_PRONTO_LINHA === "1";
  let body;
  if (semParenteses) {
    body = "Como reproduzir: passo1 passo2\n## Criterio de pronto falsificavel\ncomando esperado";
  } else if (caret) {
    body = "Como reproduzir: passo1 passo2\n## Critério de pronto ^falsificável^\ncomando esperado";
  } else if (canonico) {
    body = "Como reproduzir: passo1 passo2\n## Critério de pronto (falsificável)\ncomando esperado";
  } else if (com) {
    body = "Como reproduzir: passo1 passo2\n## Criterio de pronto (falsificavel)\ncomando esperado";
  } else if (prontoH2) {
    body = "Como reproduzir: passo1 passo2\n## Pronto quando\ncomando esperado";
  } else if (prontoNegrito) {
    body = "Como reproduzir: passo1 passo2\n**Pronto quando:** comando esperado";
  } else if (prontoLinha) {
    body = "Como reproduzir: passo1 passo2\nPronto quando: comando esperado";
  } else if (process.env.GH_CORPO_PRONTO_H3 === "1") {
    body = "Como reproduzir: passo1 passo2\n### Pronto quando\ncomando esperado";
  } else if (process.env.GH_CORPO_PRONTO_LISTA === "1") {
    body = "Como reproduzir: passo1 passo2\n- **Pronto quando:** comando esperado";
  } else if (process.env.GH_CORPO_PRONTO_QUEBRA === "1") {
    body = "Como reproduzir: passo1 passo2\n##\nPronto quando a sessao terminar";
  } else {
    body = "Como reproduzir: passo1 passo2";
  }
  process.stdout.write(JSON.stringify({ body }) + EOL);
  process.exit(0);
}
process.exit(0);
STUB

# TRAVA: verificar que gh resolvido é do sandbox, não do sistema
echo "== TRAVA: verificar que gh é do sandbox =="
(
  export PATH="$SBP/bin:$PATH"
  node "$SRC/scripts/fechar-issue.cjs" --verificar-gh "$SBP/bin"
) >/dev/null 2>&1
if [ $? -eq 0 ]; then
  echo "  ok   gh é do sandbox"
else
  echo "  FALHA gh NÃO é do sandbox ou não encontrado"
  echo "== resultado: 0 ok, 1 falha(s) =="
  exit 1
fi

# Caso (a): corpo COM a seção → comenta e fecha
echo
echo "== (a) corpo COM critério de pronto → comenta e fecha =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-a"
  export GH_CORPO_COM_CRITERIO=1
  node "$SRC/scripts/fechar-issue.cjs" 999901 --comando "git log -1" --saida "commit abc123"
) >/dev/null 2>&1
[ $? -eq 0 ] && test_ok "exit 0" || test_fail "exit code"
LOG_A="$(cat "$SBP/log-a" 2>/dev/null || echo '')"
[ -n "$LOG_A" ] && {
  echo "$LOG_A" | grep -q "issue view" && test_ok "issue view chamado" || test_fail "issue view"
  echo "$LOG_A" | grep -q "issue comment" && test_ok "issue comment chamado" || test_fail "issue comment"
  echo "$LOG_A" | grep -q "issue close" && test_ok "issue close chamado" || test_fail "issue close"
  echo "$LOG_A" | grep -q "<!-- rainforest-evidencia -->" && test_ok "marcador" || test_fail "marcador"
  echo "$LOG_A" | grep -q "git log -1" && test_ok "comando" || test_fail "comando"
  echo "$LOG_A" | grep -q "commit abc123" && test_ok "saída" || test_fail "saída"
} || {
  test_fail "log vazio"
  test_fail "issue view"
  test_fail "issue comment"
  test_fail "issue close"
  test_fail "marcador"
  test_fail "comando"
  test_fail "saída"
}

# Caso (b): corpo SEM a seção → exit 2, sem comentário
echo
echo "== (b) corpo SEM critério de pronto → exit 2, sem comentar nem fechar =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-b"
  unset GH_CORPO_COM_CRITERIO
  node "$SRC/scripts/fechar-issue.cjs" 999902 --comando "echo teste" --saida "ok" 2>&1
) >/dev/null
[ $? -eq 2 ] && test_ok "exit 2" || test_fail "exit code"
LOG_B="$(cat "$SBP/log-b" 2>/dev/null || echo '')"
[ -n "$LOG_B" ] && {
  echo "$LOG_B" | grep -q "issue view" && test_ok "issue view chamado" || test_fail "issue view"
  echo "$LOG_B" | grep -q "issue comment" && test_fail "issue comment foi chamado!" || test_ok "issue comment ausente"
  echo "$LOG_B" | grep -q "issue close" && test_fail "issue close foi chamado!" || test_ok "issue close ausente"
} || {
  test_fail "log vazio"
}

# Caso (c): verificar que commands/issue.md tem a seção no template
echo
echo "== (c) commands/issue.md contém a seção no template =="
grep -nF "## Critério de pronto (falsificável)" "$SRC/commands/issue.md" >/dev/null 2>&1
[ $? -eq 0 ] && test_ok "seção no template" || test_fail "seção não encontrada"

# Caso (d): Ordem: issue comment antes de issue close
echo
echo "== (d) gh issue comment com sucesso → gh issue close é chamado (ORDEM verificada) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-d"
  export GH_CORPO_COM_CRITERIO=1
  node "$SRC/scripts/fechar-issue.cjs" 999903 --comando "git log -1" --saida "commit abc123"
) >/dev/null 2>&1
[ $? -eq 0 ] && test_ok "exit 0" || test_fail "exit code"
LOG_D="$(cat "$SBP/log-d" 2>/dev/null || echo '')"
[ -n "$LOG_D" ] && {
  # Verificar ordem: comment deve vir antes de close
  COMMENT_LINE=$(echo "$LOG_D" | grep -n "issue comment" | cut -d: -f1 | head -1)
  CLOSE_LINE=$(echo "$LOG_D" | grep -n "issue close" | cut -d: -f1 | head -1)
  if [ -n "$COMMENT_LINE" ] && [ -n "$CLOSE_LINE" ] && [ "$COMMENT_LINE" -lt "$CLOSE_LINE" ]; then
    test_ok "order: comment antes de close"
  else
    test_fail "order: comment antes de close"
  fi
  echo "$LOG_D" | grep -q "<!-- rainforest-evidencia -->" && test_ok "marcador" || test_fail "marcador"
} || {
  test_fail "log vazio"
}

# Caso (e): comment falha, exit != 0
echo
echo "== (e) gh issue comment falha → gh issue close NUNCA é chamado =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-e"
  export GH_COMMENT_FAIL=1
  export GH_CORPO_COM_CRITERIO=1
  node "$SRC/scripts/fechar-issue.cjs" 999904 --comando "echo teste" --saida "ok"
) >/dev/null 2>&1
[ $? -ne 0 ] && test_ok "exit != 0" || test_fail "exit code"
LOG_E="$(cat "$SBP/log-e" 2>/dev/null || echo '')"
[ -n "$LOG_E" ] && {
  echo "$LOG_E" | grep -q "issue comment" && test_ok "issue comment chamado" || test_fail "issue comment"
  echo "$LOG_E" | grep -q "issue close" && test_fail "issue close exists" || test_ok "issue close ausente"
} || {
  test_fail "log vazio"
  test_fail "issue comment"
}

# Caso (f): --saida-arquivo lé arquivo
echo
echo "== (f) --saida-arquivo lê arquivo e coloca no comentário =="
echo "resultado: sucesso" > "$SBP/arquivo.txt"
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-f"
  export GH_CORPO_COM_CRITERIO=1
  cd "$SBP"  # Estar no repositório para que git rev-parse funcione
  node "$SRC/scripts/fechar-issue.cjs" 999905 --comando "bash teste.sh" --saida-arquivo "$SBP/arquivo.txt"
) >/dev/null 2>&1
[ $? -eq 0 ] && test_ok "exit 0" || test_fail "exit code"
LOG_F="$(cat "$SBP/log-f" 2>/dev/null || echo '')"
[ -n "$LOG_F" ] && {
  echo "$LOG_F" | grep -q "resultado: sucesso" && test_ok "arquivo lido" || test_fail "arquivo lido"
  echo "$LOG_F" | grep -q "<!-- rainforest-evidencia -->" && test_ok "marcador" || test_fail "marcador"
  echo "$LOG_F" | grep -q "bash teste.sh" && test_ok "comando" || test_fail "comando"
} || {
  test_fail "log vazio"
  test_fail "arquivo lido"
  test_fail "marcador"
  test_fail "comando"
}

# Caso (g): --saida com caminho de arquivo que existe de verdade → RECUSADO (Issue #269)
echo
echo "== (g) --saida '.env' (arquivo que existe) → exit 2, RECUSADO antes de chamar gh =="
echo "SECRET_KEY=segredo" > "$SBP/.env"
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-g"
  export GH_CORPO_COM_CRITERIO=1
  cd "$SBP"
  node "$SRC/scripts/fechar-issue.cjs" 999906 --comando "test" --saida ".env" 2>&1
) >/dev/null
[ $? -eq 2 ] && test_ok "exit 2" || test_fail "exit code"
LOG_G="$(cat "$SBP/log-g" 2>/dev/null || echo '')"
if [ -n "$LOG_G" ]; then
  echo "$LOG_G" | grep -q "issue view\|issue comment\|issue close" && test_fail "gh foi chamado!" || test_ok "gh não foi chamado"
  echo "$LOG_G" | grep -q "SECRET_KEY" && test_fail "arquivo FOI lido!" || test_ok "arquivo NÃO lido"
else
  test_ok "gh não foi chamado (log vazio)"
  test_ok "arquivo NÃO lido"
fi

# Caso (h): --saida-arquivo FORA do repositório (criando subrepo) → exit 2, SEM chamar gh
echo
echo "== (h) --saida-arquivo fora do repositório → exit 2, sem chamar gh =="
mkdir -p "$SBP/subrepo"
(cd "$SBP/subrepo" && git init . >/dev/null 2>&1 && git config user.email "t@t" && git config user.name "Test")
FORA_DO_REPO="$SBP/fora-do-repo.txt"
echo "dados secretos" > "$FORA_DO_REPO"
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-h"
  export GH_CORPO_COM_CRITERIO=1
  cd "$SBP/subrepo"  # subrepo é git init'ado, mas $FORA_DO_REPO está fora
  node "$SRC/scripts/fechar-issue.cjs" 999907 --comando "test" --saida-arquivo "$FORA_DO_REPO" 2>&1
) >/dev/null
[ $? -eq 2 ] && test_ok "exit 2" || test_fail "exit code"
LOG_H="$(cat "$SBP/log-h" 2>/dev/null || echo '')"
[ -n "$LOG_H" ] && {
  echo "$LOG_H" | grep -q "issue view\|issue comment\|issue close" && test_fail "gh foi chamado!" || test_ok "gh não foi chamado"
} || {
  test_ok "gh não foi chamado (log vazio)"
}

# Caso (i): --saida-arquivo DENTRO do repositório → segue como hoje (exit 0)
echo
echo "== (i) --saida-arquivo dentro do repositório → exit 0 como antes =="
DENTRO_DO_REPO="$SBP/resultado.txt"
echo "resultado esperado" > "$DENTRO_DO_REPO"
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-i"
  export GH_CORPO_COM_CRITERIO=1
  cd "$SBP"  # Já está no git repo que criamos no início
  node "$SRC/scripts/fechar-issue.cjs" 999908 --comando "test" --saida-arquivo "$DENTRO_DO_REPO"
) >/dev/null 2>&1
[ $? -eq 0 ] && test_ok "exit 0" || test_fail "exit code"
LOG_I="$(cat "$SBP/log-i" 2>/dev/null || echo '')"
[ -n "$LOG_I" ] && {
  echo "$LOG_I" | grep -q "resultado esperado" && test_ok "arquivo lido" || test_fail "arquivo não lido"
  echo "$LOG_I" | grep -q "issue comment" && test_ok "issue comment chamado" || test_fail "issue comment não chamado"
} || {
  test_fail "log vazio"
}

# Caso (j): corpo com "## Criterio de pronto falsificavel" SEM parênteses → RECUSADO (regressão)
echo
echo "== (j) corpo com critério de pronto SEM parênteses → exit 2 (regressão) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-j"
  export GH_CORPO_SEM_PARENTESES=1
  node "$SRC/scripts/fechar-issue.cjs" 999909 --comando "echo teste" --saida "ok" 2>&1
) >/dev/null
[ $? -eq 2 ] && test_ok "exit 2 (sem parênteses recusado)" || test_fail "exit code"

# Caso (k): corpo com "## Critério de pronto ^falsificável^" (caret) → RECUSADO (regressão)
echo
echo "== (k) corpo com critério de pronto em formato caret → exit 2 (regressão) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-k"
  export GH_CORPO_CARET=1
  node "$SRC/scripts/fechar-issue.cjs" 999910 --comando "echo teste" --saida "ok" 2>&1
) >/dev/null
[ $? -eq 2 ] && test_ok "exit 2 (caret recusado)" || test_fail "exit code"

# Caso (l): corpo com "## Critério de pronto (falsificável)" canônico → ACEITO (regressão)
echo
echo "== (l) corpo com critério de pronto canônico (parênteses, acentuado) → exit 0 (regressão) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-l"
  export GH_CORPO_CANONICO=1
  node "$SRC/scripts/fechar-issue.cjs" 999911 --comando "echo teste" --saida "ok" 2>&1
) >/dev/null
[ $? -eq 0 ] && test_ok "exit 0 (canônico aceito)" || test_fail "exit code"

# Caso (m): sem --confirmo (D1: flag deixou de existir) → exit 0, comment antes de close
echo
echo "== (m) sem --confirmo (D1) → exit 0, issue comment antes de issue close 12 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-m"
  export GH_CORPO_COM_CRITERIO=1
  node "$SRC/scripts/fechar-issue.cjs" 12 --comando "x" --saida "y"
) >/dev/null 2>&1
[ $? -eq 0 ] && test_ok "exit 0" || test_fail "exit code"
LOG_M="$(cat "$SBP/log-m" 2>/dev/null || echo '')"
[ -n "$LOG_M" ] && {
  COMMENT_LINE=$(echo "$LOG_M" | grep -n "issue comment" | cut -d: -f1 | head -1)
  CLOSE_LINE=$(echo "$LOG_M" | grep -n "issue close 12" | cut -d: -f1 | head -1)
  if [ -n "$COMMENT_LINE" ] && [ -n "$CLOSE_LINE" ] && [ "$COMMENT_LINE" -lt "$CLOSE_LINE" ]; then
    test_ok "issue comment antes de issue close 12"
  else
    test_fail "issue comment antes de issue close 12"
  fi
} || {
  test_fail "log vazio"
}

# Caso (p): --saida com caminho de arquivo existente → RECUSADO antes de chamar gh (Issue #269)
echo
echo "== (p) --saida '<arquivo existente>' → exit 2, RECUSADO antes de chamar gh =="
ARQUIVO_P="$SBP/saida-existente.txt"
echo "conteudo de um arquivo real" > "$ARQUIVO_P"
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-p"
  export GH_CORPO_COM_CRITERIO=1
  node "$SRC/scripts/fechar-issue.cjs" 999912 --comando "x" --saida "$ARQUIVO_P" 2>&1
) >/dev/null
[ $? -eq 2 ] && test_ok "exit 2" || test_fail "exit code"
LOG_P="$(cat "$SBP/log-p" 2>/dev/null || echo '')"
if [ -n "$LOG_P" ]; then
  echo "$LOG_P" | grep -q "issue view\|issue comment\|issue close" && test_fail "gh foi chamado!" || test_ok "gh não foi chamado"
else
  test_ok "gh não foi chamado (log vazio)"
fi

# Caso (q): corpo com "## Pronto quando" (cabeçalho) → ACEITO, comenta e fecha
echo
echo "== (q) corpo com '## Pronto quando' → comenta e fecha =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-q"
  export GH_CORPO_PRONTO_H2=1
  node "$SRC/scripts/fechar-issue.cjs" 999913 --comando "echo teste" --saida "ok"
) >/dev/null 2>&1
[ $? -eq 0 ] && test_ok "exit 0" || test_fail "exit code"
LOG_Q="$(cat "$SBP/log-q" 2>/dev/null || echo '')"
[ -n "$LOG_Q" ] && {
  echo "$LOG_Q" | grep -q "issue comment" && test_ok "issue comment chamado" || test_fail "issue comment"
  echo "$LOG_Q" | grep -q "issue close" && test_ok "issue close chamado" || test_fail "issue close"
} || {
  test_fail "log vazio"
  test_fail "issue comment"
  test_fail "issue close"
}

# Caso (r): corpo com "**Pronto quando:**" (negrito) → ACEITO, comenta e fecha
echo
echo "== (r) corpo com '**Pronto quando:**' → comenta e fecha =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-r"
  export GH_CORPO_PRONTO_NEGRITO=1
  node "$SRC/scripts/fechar-issue.cjs" 999914 --comando "echo teste" --saida "ok"
) >/dev/null 2>&1
[ $? -eq 0 ] && test_ok "exit 0" || test_fail "exit code"
LOG_R="$(cat "$SBP/log-r" 2>/dev/null || echo '')"
[ -n "$LOG_R" ] && {
  echo "$LOG_R" | grep -q "issue comment" && test_ok "issue comment chamado" || test_fail "issue comment"
  echo "$LOG_R" | grep -q "issue close" && test_ok "issue close chamado" || test_fail "issue close"
} || {
  test_fail "log vazio"
  test_fail "issue comment"
  test_fail "issue close"
}

# Caso (s): linha "Pronto quando: ..." no início da linha → ACEITO, comenta e fecha
echo
echo "== (s) corpo com 'Pronto quando:' no início da linha → comenta e fecha =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-s"
  export GH_CORPO_PRONTO_LINHA=1
  node "$SRC/scripts/fechar-issue.cjs" 999915 --comando "echo teste" --saida "ok"
) >/dev/null 2>&1
[ $? -eq 0 ] && test_ok "exit 0" || test_fail "exit code"
LOG_S="$(cat "$SBP/log-s" 2>/dev/null || echo '')"
[ -n "$LOG_S" ] && {
  echo "$LOG_S" | grep -q "issue comment" && test_ok "issue comment chamado" || test_fail "issue comment"
  echo "$LOG_S" | grep -q "issue close" && test_ok "issue close chamado" || test_fail "issue close"
} || {
  test_fail "log vazio"
  test_fail "issue comment"
  test_fail "issue close"
}

# Caso (t): corpo SEM critério nem "Pronto quando" → exit 2, recusa cita "Pronto quando"
echo
echo "== (u) corpo com '### Pronto quando' → comenta e fecha =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-u"
  export GH_CORPO_PRONTO_H3=1
  node "$SRC/scripts/fechar-issue.cjs" 999917 --comando "echo teste" --saida "ok"
) >/dev/null 2>&1
[ $? -eq 0 ] && test_ok "(u) exit 0" || test_fail "(u) exit code"
grep -q "issue close" "$SBP/log-u" 2>/dev/null && test_ok "(u) issue close chamado" || test_fail "(u) issue close"

echo "== (v) corpo com '- **Pronto quando:**' → comenta e fecha =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-v"
  export GH_CORPO_PRONTO_LISTA=1
  node "$SRC/scripts/fechar-issue.cjs" 999918 --comando "echo teste" --saida "ok"
) >/dev/null 2>&1
[ $? -eq 0 ] && test_ok "(v) exit 0" || test_fail "(v) exit code"
grep -q "issue close" "$SBP/log-v" 2>/dev/null && test_ok "(v) issue close chamado" || test_fail "(v) issue close"

echo "== (w) '##' vazio e 'Pronto quando' na linha seguinte → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-w"
  export GH_CORPO_PRONTO_QUEBRA=1
  node "$SRC/scripts/fechar-issue.cjs" 999919 --comando "echo teste" --saida "ok"
) >/dev/null 2>&1
[ $? -eq 2 ] && test_ok "(w) exit 2" || test_fail "(w) exit code"
grep -q "issue close" "$SBP/log-w" 2>/dev/null && test_fail "(w) fechou sem criterio" || test_ok "(w) nao fechou"

echo "== (t) corpo sem critério → exit 2, recusa cita 'Pronto quando' =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-t"
  node "$SRC/scripts/fechar-issue.cjs" 999916 --comando "echo teste" --saida "ok" 2>"$SBP/err-t"
) >/dev/null
[ $? -eq 2 ] && test_ok "exit 2" || test_fail "exit code"
grep -q "Pronto quando" "$SBP/err-t" && test_ok "recusa cita 'Pronto quando'" || test_fail "recusa sem 'Pronto quando'"

echo "== (x) --cancelada com motivo, corpo SEM critério → comenta e fecha como not planned =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_LOG="$SBP/log-x"
  node "$SRC/scripts/fechar-issue.cjs" 999920 --cancelada --motivo "nenhum cliente usa a rotina"
) >/dev/null 2>&1
[ $? -eq 0 ] && test_ok "(x) exit 0" || test_fail "(x) exit code"
grep -q "nenhum cliente usa a rotina" "$SBP/log-x" 2>/dev/null && test_ok "(x) motivo no comentário" || test_fail "(x) motivo"
grep -qF "api -X PATCH repos/{owner}/{repo}/issues/999920 -f state=closed -f state_reason=not_planned" "$SBP/log-x" 2>/dev/null && test_ok "(x) fecha como not planned" || test_fail "(x) not planned"
grep -q "rainforest-evidencia" "$SBP/log-x" 2>/dev/null && test_fail "(x) cancelamento levou o marcador de evidência" || test_ok "(x) sem marcador de evidência"

echo "== (y) --cancelada mal usada → exit 2, sem chamar gh =="
caso_y() {
  local nome="$1"; shift
  ( export PATH="$SBP/bin:$PATH" GH_LOG="$SBP/log-y"; node "$SRC/scripts/fechar-issue.cjs" 999921 "$@" ) >/dev/null 2>&1
  [ $? -eq 2 ] && test_ok "(y) $nome" || test_fail "(y) $nome"
}
caso_y "sem motivo" --cancelada --comando "echo x" --saida "ok"
caso_y "motivo em branco" --cancelada --motivo "   "
caso_y "motivo que é outra opção" --cancelada --motivo --saida "ok"
caso_y "motivo sem --cancelada" --motivo "por quê" --comando "echo x" --saida "ok"
caso_y "misturada com evidência" --cancelada --motivo "por quê" --comando "echo x" --saida "ok"
caso_y "--comando sem valor" --cancelada --motivo "por quê" --comando
caso_y "--saida sem valor" --cancelada --motivo "por quê" --saida
caso_y "--comando vazio" --cancelada --motivo "por quê" --comando ""
GH_CORPO_COM_CRITERIO=1 caso_y "--motivo sem valor no fechamento com evidência" --comando "echo x" --saida "ok" --motivo
caso_y "motivo com o marcador de evidência" --cancelada --motivo "colei <!-- rainforest-evidencia --> aqui"
[ -e "$SBP/log-y" ] && test_fail "(y) chamou o gh" || test_ok "(y) não chamou o gh"

echo "== (z) recusa por falta de critério ensina a cancelar; fechamento normal não vira not planned =="
grep -q -- "--cancelada --motivo" "$SBP/err-t" && test_ok "(z) recusa cita --cancelada" || test_fail "(z) recusa sem --cancelada"
grep -q "not_planned" "$SBP/log-a" && test_fail "(z) fechamento com evidência saiu como not planned" || test_ok "(z) fechamento com evidência segue completed"

echo "== (aa) --cancelada com comentário que falha → não fecha =="
( export PATH="$SBP/bin:$PATH" GH_LOG="$SBP/log-aa" GH_COMMENT_FAIL=1; node "$SRC/scripts/fechar-issue.cjs" 999923 --cancelada --motivo "sem uso" ) >/dev/null 2>&1
[ $? -ne 0 ] && test_ok "(aa) exit != 0" || test_fail "(aa) exit code"
grep -q "issue comment 999923" "$SBP/log-aa" && test_ok "(aa) tentou comentar" || test_fail "(aa) não comentou"
grep -q "state=closed" "$SBP/log-aa" && test_fail "(aa) fechou sem o comentário" || test_ok "(aa) não fechou"

printf %s '{"tool_name":"Bash","tool_input":{"command":"gh issue close 999922"}}' | node "$SRC/hooks/gate-fechar-issue.cjs" > "$SBP/gate-z" 2>&1
grep -q -- "--cancelada --motivo" "$SBP/gate-z" && test_ok "(z) recusa do gate cita --cancelada" || test_fail "(z) recusa do gate sem --cancelada"

echo
echo "== resultado: $ok ok, $falhou falha(s) =="
[ "$falhou" -eq 0 ]
