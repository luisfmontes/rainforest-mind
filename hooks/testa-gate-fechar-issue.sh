#!/bin/bash
# Bateria para hooks/gate-fechar-issue.cjs com trava

set -u
# cygpath so existe no Windows: fora dele o caminho segue como veio.
cyg() { cygpath "$@" 2>/dev/null || printf '%s' "${!#}"; }
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Forma Windows de $SRC, para `require()` do Node quando o cwd do processo
# node não é $SRC (rodada 19, lote 3: casos (bz5)/(bz6) rodam com `cd "$SBP"`).
SRC_WIN="$(cyg -m "$SRC")"
SBP="$(mktemp -d)"
trap 'rm -rf "$SBP"' EXIT
# Converter para forma Windows para payloads (cwd em Windows)
SBP_WIN="$(cyg -m "$SBP")"
echo "(caixa de areia: $SBP)"

ok=0; falhou=0
test_ok() { ok=$((ok+1)); echo "  ok   $1"; }
test_fail() { falhou=$((falhou+1)); echo "  FALHA $1"; }

# Criar stub compatível com Windows
mkdir -p "$SBP/bin"

# Criar versão em Node.js como executável (sem extensão, para bash)
cat > "$SBP/bin/gh" <<'STUB'
#!/usr/bin/env node
if (process.argv[2] === 'issue' && process.argv[3] === 'view') {
  // (#594) com GH_ISSUE_VIEW_EXIGE_REPO=1, o issue view só funciona com --repo caixa/repo.
  const iRepo = process.argv.indexOf('--repo');
  if (process.env.GH_ISSUE_VIEW_EXIGE_REPO === '1' && !(iRepo !== -1 && process.argv[iRepo + 1] === 'caixa/repo')) {
    process.stderr.write('failed to run git: fatal: not a git repository\n');
    process.exit(1);
  }
  if (process.env.GH_COM_MARCADOR === '1') {
    console.log(JSON.stringify({comments:[{body:'<!-- rainforest-evidencia --> Marcador presente'}]}));
  } else {
    console.log(JSON.stringify({comments:[{body:'Sem marcador aqui'}]}));
  }
  process.exit(0);
}
process.exit(0);
STUB
chmod +x "$SBP/bin/gh"

# Criar versão .cmd para Windows (fallback) — é esta que o resolvedor
# (ordem de extensões .cmd/.bat/.exe/'') de fato escolhe nesta caixa.
cat > "$SBP/bin/gh.cmd" <<'STUB'
@echo off
rem #594 com GH_ISSUE_VIEW_EXIGE_REPO=1, o issue view so funciona com --repo caixa/repo.
rem GH_ISSUE_VIEW_SAIDA=vazio (exit 0, stdout vazio) ou lixo (exit 0, nao e JSON) simula leitura sem conteudo.
if "%1"=="issue" if "%2"=="view" (
  rem (#614) STUB_LOG registra a leitura; GH_MARCADOR_REPO+GH_MARCADOR_NUM dao marcador so ao par (repo, numero).
  if defined STUB_LOG echo %*>>"%STUB_LOG%"
  if defined GH_MARCADOR_NUM (
    echo %* | findstr /C:"--repo %GH_MARCADOR_REPO%" >nul && if "%3"=="%GH_MARCADOR_NUM%" goto :marcadorpar
    echo {"comments":[{"body":"Sem marcador aqui"}]}
    exit /b 0
  )
  if "%GH_ISSUE_VIEW_EXIGE_REPO%"=="1" (
    echo %* | findstr /C:"--repo caixa/repo" >nul || goto :semrepo
  )
  if "%GH_ISSUE_VIEW_SAIDA%"=="vazio" exit /b 0
  if "%GH_ISSUE_VIEW_SAIDA%"=="lixo" (
    echo nao e json
    exit /b 0
  )
  if "%GH_ISSUE_VIEW_SAIDA%"=="objeto" (
    echo {}
    exit /b 0
  )
  rem #594 merge por URL: com GH_MARCADOR_SO_SEM_REPO=1 o marcador so aparece SEM --repo.
  if "%GH_MARCADOR_SO_SEM_REPO%"=="1" (
    echo %* | findstr /C:"--repo" >nul && goto :issuecomrepo
    echo {"comments":[{"body":"<!-- rainforest-evidencia --> Marcador presente"}]}
    exit /b 0
  )
  if "%GH_COM_MARCADOR%"=="1" (
    echo {"comments":[{"body":"<!-- rainforest-evidencia --> Marcador presente"}]}
  ) else (
    echo {"comments":[{"body":"Sem marcador aqui"}]}
  )
  exit /b 0
)
if "%1"=="pr" if "%2"=="view" (
  if "%GH_PR_VIEW_FAIL%"=="1" (
    exit /b 1
  )
  if defined GH_PR_VIEW_EXIGE (
    echo %* | findstr /C:"%GH_PR_VIEW_EXIGE%" >nul || exit /b 1
  )
  if defined GH_PR_VIEW_PROIBE (
    echo %* | findstr /C:"%GH_PR_VIEW_PROIBE%" >nul && exit /b 1
  )
  node -e "console.log(JSON.stringify({body: process.env.GH_PR_VIEW_BODY || ''}))"
  exit /b 0
)
exit /b 0
:semrepo
>&2 echo failed to run git: fatal: not a git repository
exit /b 1
:issuecomrepo
echo {"comments":[{"body":"Sem marcador aqui"}]}
exit /b 0
:marcadorpar
echo {"comments":[{"body":"<!-- rainforest-evidencia --> Marcador presente"}]}
exit /b 0
STUB

# Também criar versão shell para bash, caso resolvedor procure sem extensão
cat > "$SBP/bin/gh" <<'STUB'
#!/bin/bash
if [ "$1" = "issue" ] && [ "$2" = "view" ]; then
  # (#614) STUB_LOG registra a leitura; GH_MARCADOR_REPO+GH_MARCADOR_NUM dao marcador so ao par (repo, numero).
  if [ -n "${STUB_LOG:-}" ]; then echo "issue view ${*:3}" >> "$STUB_LOG"; fi
  if [ -n "${GH_MARCADOR_NUM:-}" ]; then
    rep=""; prev=""
    for a in "$@"; do if [ "$prev" = "--repo" ]; then rep="$a"; fi; prev="$a"; done
    if [ "$3" = "$GH_MARCADOR_NUM" ] && [ "$rep" = "${GH_MARCADOR_REPO:-}" ]; then
      echo '{"comments":[{"body":"<!-- rainforest-evidencia --> Marcador presente"}]}'
    else
      echo '{"comments":[{"body":"Sem marcador aqui"}]}'
    fi
    exit 0
  fi
  # (#594) com GH_ISSUE_VIEW_EXIGE_REPO=1, o issue view só funciona com --repo caixa/repo.
  if [ "${GH_ISSUE_VIEW_EXIGE_REPO:-}" = "1" ]; then
    case " $* " in *" --repo caixa/repo "*) ;; *) echo "failed to run git: fatal: not a git repository" >&2; exit 1 ;; esac
  fi
  if [ "${GH_ISSUE_VIEW_SAIDA:-}" = "vazio" ]; then exit 0; fi
  if [ "${GH_ISSUE_VIEW_SAIDA:-}" = "lixo" ]; then echo "nao e json"; exit 0; fi
  if [ "${GH_ISSUE_VIEW_SAIDA:-}" = "objeto" ]; then echo '{}'; exit 0; fi
  # (#594 merge por URL) com GH_MARCADOR_SO_SEM_REPO=1 o marcador so aparece SEM --repo.
  if [ "${GH_MARCADOR_SO_SEM_REPO:-}" = "1" ]; then
    case " $* " in *" --repo "*) echo '{"comments":[{"body":"Sem marcador aqui"}]}' ;; *) echo '{"comments":[{"body":"<!-- rainforest-evidencia --> Marcador presente"}]}' ;; esac
    exit 0
  fi
  if [ "$GH_COM_MARCADOR" = "1" ]; then
    echo '{"comments":[{"body":"<!-- rainforest-evidencia --> Marcador presente"}]}'
  else
    echo '{"comments":[{"body":"Sem marcador aqui"}]}'
  fi
  exit 0
fi
if [ "$1" = "pr" ] && [ "$2" = "view" ]; then
  if [ "$GH_PR_VIEW_FAIL" = "1" ]; then
    exit 1
  fi
  # (#496) o PR so "existe" se o pr view vier com estes argumentos.
  if [ -n "${GH_PR_VIEW_EXIGE:-}" ]; then
    case " $* " in *"$GH_PR_VIEW_EXIGE"*) ;; *) exit 1 ;; esac
  fi
  # (#496) ...e deixa de existir se vier com estes.
  if [ -n "${GH_PR_VIEW_PROIBE:-}" ]; then
    case " $* " in *"$GH_PR_VIEW_PROIBE"*) exit 1 ;; esac
  fi
  node -e "console.log(JSON.stringify({body: process.env.GH_PR_VIEW_BODY || ''}))"
  exit 0
fi
if [ "$1" = "issue" ] && [ "$2" = "close" ]; then
  # (#339) registra a chamada, só quando a bateria pede (GH_LOG_CHAMADAS
  # setada) — sem a variável, comportamento idêntico ao de antes (exit 0).
  if [ -n "${GH_LOG_CHAMADAS:-}" ]; then
    echo "issue close $3" >> "$GH_LOG_CHAMADAS"
  fi
  exit 0
fi
exit 0
STUB
chmod +x "$SBP/bin/gh"

# TRAVA: verificar que gh é do sandbox usando resolverExecutavel
echo "== TRAVA: verificar que gh é do sandbox =="
if ! (
  export PATH="$SBP/bin:$PATH"
  # Converter SRC para caminho absoluto real (remove /c/ etc)
  SRC_ABS="$(cd "$SRC" && pwd)"
  RESOLVED="$(node -e "const { resolverExecutavel } = require('./hooks/lib/resolver-executavel.cjs'); const exe = resolverExecutavel('gh'); console.log(exe || 'NOT_FOUND');" 2>&1)"
  if [[ "$RESOLVED" == *"bin"*"gh"* ]]; then
    echo "  ok   gh resolvido para sandbox"
  else
    echo "  FALHA gh não resolvido para sandbox (veio: $RESOLVED)"
    exit 1
  fi
); then
  echo "== resultado: 0 ok, 1 falha(s) =="
  exit 1
fi

# Caso (a): `gh issue close 12` → exit 2, stderr aponta scripts/fechar-issue.cjs
echo
echo "== (a) gh issue close <n> direto → exit 2, stderr aponta script =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-a"
EXIT_A=$?
[ $EXIT_A -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_A)"
ERR_A="$(cat "$SBP/err-a")"
echo "$ERR_A" | grep -q "scripts/fechar-issue.cjs" && test_ok "stderr aponta script" || test_fail "stderr não aponta script"

# Caso (b): `gh pr create --body "closes #12"` sem marcador → exit 2
echo
echo "== (b) gh pr create com closes #12 SEM marcador → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"closes #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-b"
EXIT_B=$?
[ $EXIT_B -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_B)"
# A recusa ensina o caminho do PR: o marcador literal e o comentário sem
# fechar. Em 2026-10-01 a mensagem só apontava o fechar-issue.cjs, que fecha a
# Issue antes do PR existir, e a sessão gastou três tentativas até achar o marcador.
ERR_B="$(cat "$SBP/err-b")"
echo "$ERR_B" | grep -qF "<!-- rainforest-evidencia -->" && test_ok "stderr nomeia o marcador" || test_fail "stderr não nomeia o marcador ($ERR_B)"
echo "$ERR_B" | grep -qF "gh issue comment 12" && test_ok "stderr ensina comentar sem fechar" || test_fail "stderr não ensina comentar sem fechar ($ERR_B)"

# Caso (c): `gh pr create --body "closes #12"` COM marcador → exit 0
echo
echo "== (c) gh pr create com closes #12 COM marcador → exit 0 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"closes #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-c"
EXIT_C=$?
[ $EXIT_C -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_C)"

# Caso (d): `gh pr create --body-file arquivo` lendo closes #12
echo
echo "== (d) gh pr create --body-file com closes #12 → mesma checagem =="
echo "closes #99" > "$SBP/corpo.txt"
SBP_WIN_CORPO="$(cyg -m "$SBP/corpo.txt")"
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body-file '"$SBP_WIN_CORPO"'"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-d"
EXIT_D=$?
[ $EXIT_D -eq 2 ] && test_ok "exit 2 sem marcador" || test_fail "exit code sem marcador (foi $EXIT_D)"

# Caso (d2): Mesmo arquivo, COM marcador
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body-file '"$SBP_WIN_CORPO"'"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-d2"
EXIT_D2=$?
[ $EXIT_D2 -eq 0 ] && test_ok "exit 0 com marcador" || test_fail "exit code com marcador (foi $EXIT_D2)"

# Caso (e): RAINFOREST_GATE_OFF=1 → libera tudo
echo
echo "== (e) RAINFOREST_GATE_OFF=1 libera gh issue close =="
(
  export PATH="$SBP/bin:$PATH"
  export RAINFOREST_GATE_OFF=1
  PAYLOAD='{"cwd":"'"$SBP"'","tool_name":"Bash","tool_input":{"command":"gh issue close 999"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-e"
EXIT_E=$?
[ $EXIT_E -eq 0 ] && test_ok "exit 0 (emergência ativa)" || test_fail "exit code (foi $EXIT_E)"

# Caso (f): .rainforest-gate-off na raiz NÃO libera mais (#417) — só RAINFOREST_GATE_OFF (caso e)
echo
echo "== (f) .rainforest-gate-off presente NAO libera gh issue close =="
mkdir -p "$SBP/repo"
cd "$SBP/repo"
git init . >/dev/null 2>&1
touch "$SBP/repo/.rainforest-gate-off"
SBP_WIN_REPO="$(cyg -m "$SBP/repo")"
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN_REPO"'","tool_name":"Bash","tool_input":{"command":"gh issue close 888"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-f"
EXIT_F=$?
[ $EXIT_F -eq 2 ] && test_ok "arquivo presente nao desliga: exit 2" || test_fail "arquivo presente nao desliga (foi $EXIT_F)"

# Caso (g): `gh.exe issue close 999921` → exit 2 (exe com extensão)
echo
echo "== (g) gh.exe issue close 999921 → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh.exe issue close 999921"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-g"
EXIT_G=$?
[ $EXIT_G -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_G)"

# Caso (h): `"gh" issue close 999921` → exit 2 (com aspas)
echo
echo "== (h) \"gh\" issue close 999921 → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"\"gh\" issue close 999921"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-h"
EXIT_H=$?
[ $EXIT_H -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_H)"

# Caso (i): `gh pr create --body "$(printf 'closes #999922')"` → exit 2 (corpo com $())
echo
echo "== (i) gh pr create --body \"\\$(printf ...)\" → exit 2 (corpo ilegível) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"\\$(printf '\''closes #999922'\'')\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-i"
EXIT_I=$?
[ $EXIT_I -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_I)"
ERR_I="$(cat "$SBP/err-i")"
echo "$ERR_I" | grep -q "substituição de comando" && test_ok "mensagem de corpo ilegível" || test_fail "mensagem incorreta"

# Caso (j): `C:\qualquer\gh.exe pr merge --body "closes #999923"` SEM marcador → exit 2
# (D15, 15ª revisão: o `--body` do merge NÃO é mais a fonte — o gate lê a
# descrição real via `gh pr view --json body`, aqui simulada por GH_PR_VIEW_BODY;
# o `--body` deste comando vira só a mensagem do merge commit, e é ignorado.)
echo
echo "== (j) C:\\qualquer\\gh.exe pr merge com closes (sem marcador) → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_BODY="closes #999923"
  # Caminho com barra invertida so existe no Windows; em Linux a barra e a mesma com /.
  case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) EXE_J='C:\\\\qualquer\\\\gh.exe' ;; *) EXE_J='C:/qualquer/gh.exe' ;; esac
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"'"$EXE_J"' pr merge --body \"closes #999923\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-j"
EXIT_J=$?
[ $EXIT_J -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_J)"

# Caso (k): `cd /tmp && gh issue close 12` → exit 2 (evasão por segmento cd)
echo
echo "== (k) cd /tmp && gh issue close 12 → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"cd /tmp && gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-k"
EXIT_K=$?
[ $EXIT_K -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_K)"

# Caso (l): `true && gh issue close 12` → exit 2
echo
echo "== (l) true && gh issue close 12 → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"true && gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-l"
EXIT_L=$?
[ $EXIT_L -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_L)"

# Caso (m): `echo oi; gh issue close 12` → exit 2
echo
echo "== (m) echo oi; gh issue close 12 → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"echo oi; gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-m"
EXIT_M=$?
[ $EXIT_M -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_M)"

# Caso (n): `bash -c "gh issue close 12"` → exit 2 (recursiona na string interna)
echo
echo "== (n) bash -c \"gh issue close 12\" → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash -c \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-n"
EXIT_N=$?
[ $EXIT_N -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_N)"
ERR_N="$(cat "$SBP/err-n")"
echo "$ERR_N" | grep -q "scripts/fechar-issue.cjs" && test_ok "stderr aponta script" || test_fail "stderr não aponta script"

# Caso (o): `true && gh pr create --body "closes #999"` SEM marcador → exit 2
echo
echo "== (o) true && gh pr create --body \"closes #999\" sem marcador → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"true && gh pr create --body \"closes #999\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-o"
EXIT_O=$?
[ $EXIT_O -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_O)"

# Caso (p): `bash -c "$CMD"` → exit 2 (string interna ilegível: variável)
echo
echo "== (p) bash -c \"\$CMD\" → exit 2 (ilegível) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash -c \"$CMD\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-p"
EXIT_P=$?
[ $EXIT_P -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_P)"
ERR_P="$(cat "$SBP/err-p")"
echo "$ERR_P" | grep -q "ilegível" && test_ok "mensagem de encapsulamento ilegível" || test_fail "mensagem incorreta"

# Caso (q): `echo "gh issue close 12"` → exit 0 (texto citado em posição de argumento)
echo
echo "== (q) echo \"gh issue close 12\" → exit 0 (não é comando) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"echo \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-q"
EXIT_Q=$?
[ $EXIT_Q -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_Q)"

# Caso (r): `echo x; gh issue view 12` → exit 0 (view é leitura, nunca barrada)
echo
echo "== (r) echo x; gh issue view 12 → exit 0 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"echo x; gh issue view 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-r"
EXIT_R=$?
[ $EXIT_R -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_R)"

# Caso (s): `true && gh pr create --body "...MARCADOR... closes #7"` COM marcador → exit 0
echo
echo "== (s) true && gh pr create --body com closes #7 COM marcador → exit 0 (caminho feliz encadeado) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"true && gh pr create --body \"resumo da entrega, closes #7\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-s"
EXIT_S=$?
[ $EXIT_S -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_S)"

# Caso (t): `(gh issue close 12)` → exit 2 (grupo/subshell vira segmento)
echo
echo "== (t) (gh issue close 12) → exit 2 (grupo) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"(gh issue close 12)"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-t"
EXIT_T=$?
[ $EXIT_T -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_T)"

# Caso (u): `x=$(gh issue close 12)` → exit 2 (substituição de comando vira segmento)
echo
echo "== (u) x=\$(gh issue close 12) → exit 2 (substituição) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"x=$(gh issue close 12)"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-u"
EXIT_U=$?
[ $EXIT_U -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_U)"

# Caso (v): `{ gh issue close 12; }` → exit 2 (grupo com chaves vira segmento)
echo
echo "== (v) { gh issue close 12; } → exit 2 (grupo com chaves) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"{ gh issue close 12; }"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-v"
EXIT_V=$?
[ $EXIT_V -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_V)"

# Caso (w): `env gh issue close 12` → exit 2 (prefixo que repassa o comando)
echo
echo "== (w) env gh issue close 12 → exit 2 (prefixo env) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"env gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-w"
EXIT_W=$?
[ $EXIT_W -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_W)"

# Caso (x): `command gh issue close 12` → exit 2 (prefixo command)
echo
echo "== (x) command gh issue close 12 → exit 2 (prefixo command) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"command gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-x"
EXIT_X=$?
[ $EXIT_X -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_X)"

# Caso (y): `eval "gh issue close 12"` → exit 2 (recursiona no conteúdo do eval)
echo
echo "== (y) eval \"gh issue close 12\" → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"eval \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-y"
EXIT_Y=$?
[ $EXIT_Y -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_Y)"
ERR_Y="$(cat "$SBP/err-y")"
echo "$ERR_Y" | grep -q "scripts/fechar-issue.cjs" && test_ok "stderr aponta script" || test_fail "stderr não aponta script"

# Caso (z): `nohup gh issue close 12` → exit 2 (prefixo nohup)
echo
echo "== (z) nohup gh issue close 12 → exit 2 (prefixo nohup) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"nohup gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-z"
EXIT_Z=$?
[ $EXIT_Z -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_Z)"

# Caso (aa): `timeout 5 gh issue close 12` → exit 2 (prefixo timeout + duração)
echo
echo "== (aa) timeout 5 gh issue close 12 → exit 2 (prefixo timeout) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"timeout 5 gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-aa"
EXIT_AA=$?
[ $EXIT_AA -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AA)"

# Caso (ab): `xargs gh issue close 12` → exit 2 (prefixo xargs)
echo
echo "== (ab) xargs gh issue close 12 → exit 2 (prefixo xargs) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"xargs gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ab"
EXIT_AB=$?
[ $EXIT_AB -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AB)"

# Caso (ac): `pwsh -c "gh issue close 12"` → exit 2 (flag -Command abreviada)
echo
echo "== (ac) pwsh -c \"gh issue close 12\" → exit 2 (flag abreviada) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"pwsh -c \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ac"
EXIT_AC=$?
[ $EXIT_AC -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AC)"
ERR_AC="$(cat "$SBP/err-ac")"
echo "$ERR_AC" | grep -q "scripts/fechar-issue.cjs" && test_ok "stderr aponta script" || test_fail "stderr não aponta script"

# Caso (ad): `powershell -EncodedCommand <base64>` → exit 2 (ilegível, base64)
echo
echo "== (ad) powershell -EncodedCommand <base64> → exit 2 (ilegível) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"powershell -EncodedCommand Z2ggaXNzdWUgY2xvc2UgMTI="}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ad"
EXIT_AD=$?
[ $EXIT_AD -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AD)"
ERR_AD="$(cat "$SBP/err-ad")"
echo "$ERR_AD" | grep -q "ilegível" && test_ok "mensagem de -EncodedCommand ilegível" || test_fail "mensagem incorreta"

# Caso (ae): `X=1 gh pr create --body "... closes #7"` COM marcador → exit 0
# (prefixo de atribuição não muda o caminho feliz)
echo
echo "== (ae) X=1 gh pr create --body com closes #7 COM marcador → exit 0 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"X=1 gh pr create --body \"resumo da entrega, closes #7\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ae"
EXIT_AE=$?
[ $EXIT_AE -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_AE)"

# Caso (af): `git commit -m "(gh issue close 12)"` → exit 0 (citado, é texto)
echo
echo "== (af) git commit -m \"(gh issue close 12)\" → exit 0 (citado) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"git commit -m \"(gh issue close 12)\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-af"
EXIT_AF=$?
[ $EXIT_AF -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_AF)"

# K1 do auditor (rodada 6, lote 3, 2026-09-03): '&' simples nao separava
# segmento em `segmentosParaGate`. `pularPrefixos` parava no `&` (nao e
# atribuicao, nem exe conhecido), e como `tokens[0]` (`sudo`/`true`) ERA um
# prefixo conhecido, a rede de seguranca de "wrapper desconhecido"
# (`ehPrefixoOuWrapperConhecido`) tambem pulava o segmento inteiro — o
# `gh issue close`/`gh pr merge` direto escapava sem checagem nenhuma.
# Caso (ag): `sudo & gh issue close 42` → exit 2
echo
echo "== (ag) sudo & gh issue close 42 → exit 2 (K1) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"sudo & gh issue close 42"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ag"
EXIT_AG=$?
[ $EXIT_AG -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AG)"

# Caso (ah): `true & gh pr merge 7 --body "closes #7"` SEM marcador → exit 2
# (D15, 15ª revisão: descrição real via GH_PR_VIEW_BODY, não o --body do merge.)
echo
echo "== (ah) true & gh pr merge 7 com closes #7 sem marcador → exit 2 (K1) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_BODY="closes #7"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"true & gh pr merge 7 --body \"closes #7\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ah"
EXIT_AH=$?
[ $EXIT_AH -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AH)"

# Caso (ai): `gh issue view 12 2>&1` → exit 0 (leitura; 2>&1 nao e separador)
echo
echo "== (ai) gh issue view 12 2>&1 → exit 0 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh issue view 12 2>&1"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ai"
EXIT_AI=$?
[ $EXIT_AI -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_AI)"

# Caso (aj): `gh pr create --body "...closes #7" 2>&1` COM marcador → exit 0
echo
echo "== (aj) gh pr create com closes #7 COM marcador 2>&1 → exit 0 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"resumo da entrega, closes #7\" 2>&1"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-aj"
EXIT_AJ=$?
[ $EXIT_AJ -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_AJ)"

# M2 (auditor, 5a revisao, 2026-09-03): o GitHub tambem fecha Issue quando o
# corpo cita a URL COMPLETA, nao so `#N` — `extrairIssuesCitadas` so casava
# `#N` ate aqui.
# Caso (ak): `gh pr create --body "Closes https://github.com/org/repo/issues/42"`
# sem marcador → exit 2 citando #42
echo
echo "== (ak) gh pr create com Closes <URL completa da Issue 42> SEM marcador → exit 2 citando #42 (M2) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"Closes https://github.com/org/repo/issues/42\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ak"
EXIT_AK=$?
[ $EXIT_AK -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AK)"
ERR_AK="$(cat "$SBP/err-ak")"
echo "$ERR_AK" | grep -q "#42" && test_ok "stderr cita #42" || test_fail "stderr não cita #42"

# Caso (al): `gh pr create --body "Fixed <URL completa da Issue 42>"` COM marcador → exit 0
echo
echo "== (al) gh pr create com Fixed <URL completa da Issue 42> COM marcador → exit 0 (M2) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"Fixed https://github.com/org/repo/issues/42\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-al"
EXIT_AL=$?
[ $EXIT_AL -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_AL)"

# Caso (am): `gh pr create --body "veja <URL da Issue 42>"` (sem palavra-chave) → exit 0
echo
echo "== (am) gh pr create com URL da Issue 42 SEM palavra-chave de fechamento → exit 0 (M2) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"veja https://github.com/org/repo/issues/42\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-am"
EXIT_AM=$?
[ $EXIT_AM -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_AM)"

# P1 (rodada 8, lote 3, 2026-09-04): `env -u` parava a busca na PROPRIA
# flag (so `-C`/`--chdir` eram conhecidas) — `gh issue close` direto atras
# dela escapava. P2: este gate agora usa a MESMA tabela de tokens-comando.cjs
# dos outros dois gates, entao o conserto vale aqui tambem.
# Caso (an): `env -u FOO gh issue close 12` → exit 2
echo
echo "== (an) env -u FOO gh issue close 12 → exit 2 (P1/P2) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"env -u FOO gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-an"
EXIT_AN=$?
[ $EXIT_AN -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AN)"

# P3 (rodada 8, lote 3, 2026-09-04): o regex antigo, `/--body\s+["']([^"']+)["']/i`,
# parava no PRIMEIRO apostrofo — `--body "don't forget: closes #42"` capturava
# so `don`, o `closes #42` sumia, e o gate liberava. Apostrofo em prosa e
# rotina, nao ataque — o caso mais grave dos cinco achados.
# Caso (ao): `gh pr create --body "don't forget: closes #42"` SEM marcador → exit 2 citando #42
echo
echo "== (ao) gh pr create --body com apostrofo (don't) e closes #42 SEM marcador → exit 2 citando #42 (P3) =="
COMANDO_AO=$'gh pr create --body "don\'t forget: closes #42"'
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_AO")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ao"
EXIT_AO=$?
[ $EXIT_AO -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AO)"
ERR_AO="$(cat "$SBP/err-ao")"
echo "$ERR_AO" | grep -q "#42" && test_ok "stderr cita #42" || test_fail "stderr não cita #42"

# Caso (ap): `gh pr create --body "it's done, closes #7"` COM marcador (stub
# devolvendo comentário marcado) → exit 0 — o mesmo apostrofo, caminho feliz.
echo
echo "== (ap) gh pr create --body com apostrofo (it's) e closes #7 COM marcador → exit 0 (P3) =="
COMANDO_AP=$'gh pr create --body "it\'s done, closes #7"'
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_AP")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ap"
EXIT_AP=$?
[ $EXIT_AP -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_AP)"

# Caso (aq): `gh pr create --body='closes #42'` (forma com `=`) SEM marcador → exit 2
echo
echo "== (aq) gh pr create --body='closes #42' SEM marcador → exit 2 (P3) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body='"'"'closes #42'"'"'"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-aq"
EXIT_AQ=$?
[ $EXIT_AQ -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AQ)"

# P4 (rodada 8, lote 3, 2026-09-04): `$(...)` DENTRO de aspas DUPLAS e
# executado pelo bash mesmo citado — `segmentosParaGate` nao descia nele, e
# `echo "$(gh issue close 42)"` escapava por inteiro. Aspas SIMPLES nao
# expandem `$(...)`, entao o mesmo texto ali tem que PASSAR.
# Caso (ar): `echo "$(gh issue close 42)"` → exit 2
echo
echo "== (ar) echo \"\$(gh issue close 42)\" → exit 2 (P4, aspas duplas executam) =="
COMANDO_AR='echo "$(gh issue close 42)"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_AR")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ar"
EXIT_AR=$?
[ $EXIT_AR -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AR)"

# Caso (as): `echo '$(gh issue close 42)'` (aspas simples) → exit 0
echo
echo "== (as) echo '\$(gh issue close 42)' → exit 0 (P4, aspas simples NAO executam) =="
COMANDO_AS=$'echo \'$(gh issue close 42)\''
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_AS")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-as"
EXIT_AS=$?
[ $EXIT_AS -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_AS)"

# Caso (crase-1): crase dentro de aspas duplas executa o comando de dentro → exit 2 (Issue #685)
echo
echo "== (crase-1) crase dentro de aspas duplas com gh issue close → exit 2 =="
COMANDO_CRASE_1=$'echo "`gh issue close 12`"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_1")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-1"
EXIT_CRASE_1=$?
[ $EXIT_CRASE_1 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CRASE_1)"

# Caso (crase-2): crase sem aspas executa o comando de dentro → exit 2 (Issue #685)
echo
echo "== (crase-2) crase sem aspas com gh issue close → exit 2 =="
COMANDO_CRASE_2=$'echo `gh issue close 12`'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_2")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-2"
EXIT_CRASE_2=$?
[ $EXIT_CRASE_2 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CRASE_2)"

# Caso (crase-3): crase dentro de aspas duplas com gh pr merge → exit 2 (Issue #685)
echo
echo "== (crase-3) crase dentro de aspas duplas com gh pr merge → exit 2 =="
COMANDO_CRASE_3=$'echo "`gh pr merge 5 --squash`"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_3")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-3"
EXIT_CRASE_3=$?
[ $EXIT_CRASE_3 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CRASE_3)"

# Caso (crase-4): crase dentro de aspas duplas com comando sem gh de fechar → exit 0 (Issue #685)
echo
echo "== (crase-4) crase dentro de aspas duplas com git log → exit 0 =="
COMANDO_CRASE_4=$'echo "`git log -1`"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_4")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-4"
EXIT_CRASE_4=$?
[ $EXIT_CRASE_4 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CRASE_4)"

# Caso (crase-5): crase dentro de aspas simples NAO executa → exit 0 (Issue #685)
echo
echo "== (crase-5) crase dentro de aspas simples com gh issue close → exit 0 (aspas simples nao executam) =="
COMANDO_CRASE_5=$'echo \'`gh issue close 12`\''
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_5")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-5"
EXIT_CRASE_5=$?
[ $EXIT_CRASE_5 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CRASE_5)"

# Caso (crase-6): PowerShell, crase e escape (`n), texto seguro → exit 0 (Issue #685)
echo
echo "== (crase-6) PowerShell Write-Host com crase de escape → exit 0 =="
COMANDO_CRASE_6=$'Write-Host "a`nb"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"PowerShell",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_6")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-6"
EXIT_CRASE_6=$?
[ $EXIT_CRASE_6 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CRASE_6)"

# Caso (crase-7): crase sem par ate o fim do comando → exit 2 (Issue #685)
echo
echo "== (crase-7) crase sem par com gh issue close ate o fim → exit 2 =="
COMANDO_CRASE_7=$'echo `gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_7")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-7"
EXIT_CRASE_7=$?
[ $EXIT_CRASE_7 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CRASE_7)"

# Caso (crase-8): aspa DENTRO da crase nao abre aspa fora (D4, revisao de
# seguranca do commit): sem isso o `; gh issue close` ficava "citado" → exit 2
echo
echo "== (crase-8) aspa dentro da crase seguida de gh issue close → exit 2 =="
COMANDO_CRASE_8=$'echo `echo "`; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_8")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-8"
EXIT_CRASE_8=$?
[ $EXIT_CRASE_8 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CRASE_8)"

# Caso (crase-9): crase aninhada com \\` (o bash desescapa) com gh issue close → exit 2 (D5 de gate-crase)
echo
echo "== (crase-9) crase aninhada com crase (o bash desescapa) com gh issue close → exit 2 =="
COMANDO_CRASE_9=$'echo `echo \\`gh issue close 12\\``'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_9")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-9"
EXIT_CRASE_9=$?
[ $EXIT_CRASE_9 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CRASE_9)"

# Caso (crase-10): duas contrabarras antes da crase (contrabarra literal + crase viva) → exit 2 (D5 de gate-crase)
echo
echo "== (crase-10) duas contrabarras antes da crase (contrabarra literal + crase viva) → exit 2 =="
COMANDO_CRASE_10=$'echo \\\\`gh issue close 12`'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_10")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-10"
EXIT_CRASE_10=$?
[ $EXIT_CRASE_10 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CRASE_10)"

# Caso (crase-11): crase escapada com uma contrabarra nao executa → exit 0 (D5 de gate-crase)
echo
echo "== (crase-11) crase escapada com uma contrabarra nao executa → exit 0 =="
COMANDO_CRASE_11=$'echo \\`gh issue close 12\\`'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_11")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-11"
EXIT_CRASE_11=$?
[ $EXIT_CRASE_11 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CRASE_11)"

# Caso (crase-12): commit por heredoc canonico que cita gh de escrita em crase → exit 0 (D6 de gate-segmentador:
# o corpo de heredoc citado e literal; desfaz o falso positivo do D7 de gate-crase)
echo
echo "== (crase-12) commit por heredoc canonico que cita gh de escrita em crase → exit 0 =="
COMANDO_CRASE_12=$'git commit -m "$(cat <<\'EOF\'\nfix: gate barra `gh issue close` em crase\nEOF\n)"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_12")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-12"
EXIT_CRASE_12=$?
[ $EXIT_CRASE_12 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CRASE_12)"

# Caso (crase-13): crase dentro de $(...) entre aspas duplas → exit 2 (D6 de gate-crase)
echo
echo "== (crase-13) crase dentro de dolar-parenteses entre aspas duplas → exit 2 =="
COMANDO_CRASE_13=$'echo "$(echo `gh issue close 12`)"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_13")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-13"
EXIT_CRASE_13=$?
[ $EXIT_CRASE_13 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CRASE_13)"

# Caso (crase-14): parentese entre aspas simples dentro de dolar-parenteses nao esconde a crase → exit 2 (D7 de gate-crase)
echo
echo "== (crase-14) parentese entre aspas simples dentro de dolar-parenteses nao esconde a crase → exit 2 =="
COMANDO_CRASE_14=$'echo "$(echo \'(\' ) \'`gh issue close 12`\' "'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_14")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-14"
EXIT_CRASE_14=$?
[ $EXIT_CRASE_14 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CRASE_14)"

# Caso (crase-15): dolar-parenteses aninhado 20 vezes sem gh → exit 0 (D4d de zerar-issues-14: o teto
# de chamadas virou orcamento de caracteres, e sem gh de escrita o gate libera)
echo
echo "== (crase-15) dolar-parenteses aninhado 20 vezes sem gh → exit 0 =="
COMANDO_CRASE_15=$'echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo "$(echo x)")")")")")")")")")")")")")")")")")")")"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_15")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-15"
EXIT_CRASE_15=$?
[ $EXIT_CRASE_15 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CRASE_15)"

# Caso (crase-16): commit por heredoc citado com crase de texto que nao e gh → exit 0 (D7 de gate-crase)
echo
echo "== (crase-16) commit por heredoc citado com crase de texto que nao e gh → exit 0 =="
COMANDO_CRASE_16=$'git commit -m "$(cat <<\'EOF\'\nfix: ajusta `git log` no texto\nEOF\n)"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CRASE_16")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-crase-16"
EXIT_CRASE_16=$?
[ $EXIT_CRASE_16 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CRASE_16)"

# Caso (hs-1): here-string com crase de gh de escrita → exit 2 (D1 de gate-segmentador)
echo
echo "== (hs-1) here-string com crase de gh de escrita → exit 2 =="
COMANDO_HS_1=$'cat <<< `gh issue close 12`'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_HS_1")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hs-1"
EXIT_HS_1=$?
[ $EXIT_HS_1 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HS_1)"

# Caso (hs-2): here-string com crase dentro de aspas duplas de gh de escrita → exit 2 (D1 de gate-segmentador)
echo
echo "== (hs-2) here-string com crase dentro de aspas duplas de gh de escrita → exit 2 =="
COMANDO_HS_2=$'cat <<< "`gh issue close 12`"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_HS_2")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hs-2"
EXIT_HS_2=$?
[ $EXIT_HS_2 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HS_2)"

# Caso (hs-3): here-string com $(gh issue close) → exit 2 (D1 de gate-segmentador)
echo
echo "== (hs-3) here-string com \$(gh issue close) → exit 2 =="
COMANDO_HS_3=$'cat <<< $(gh issue close 12)'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_HS_3")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hs-3"
EXIT_HS_3=$?
[ $EXIT_HS_3 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HS_3)"

# Caso (hs-4): here-string com texto comum entre aspas duplas → exit 0 (D1 de gate-segmentador)
echo
echo "== (hs-4) here-string com texto comum entre aspas duplas → exit 0 =="
COMANDO_HS_4=$'cat <<< "texto comum"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_HS_4")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hs-4"
EXIT_HS_4=$?
[ $EXIT_HS_4 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_HS_4)"

# Caso (cb-1): contrabarra fora de aspas escapa a aspa e esconde gh issue close → exit 2 (D2 de gate-segmentador)
echo
echo "== (cb-1) Bash: contrabarra fora de aspas escapa aspa e esconde gh issue close → exit 2 =="
COMANDO_CB_1=$'echo \\"; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CB_1")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cb-1"
EXIT_CB_1=$?
[ $EXIT_CB_1 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CB_1)"

# Caso (cb-2): contrabarra fora de aspas escapa a aspa simples antes de crase de gh de escrita → exit 2 (D2 de gate-segmentador)
echo
echo "== (cb-2) Bash: contrabarra fora de aspas escapa aspa simples antes de crase de gh de escrita → exit 2 =="
COMANDO_CB_2=$'echo \\\'`gh issue close 12`'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CB_2")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cb-2"
EXIT_CB_2=$?
[ $EXIT_CB_2 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CB_2)"

# Caso (cb-3): contrabarra fora de aspas em texto comum com aspas escapadas → exit 0 (D2 de gate-segmentador)
echo
echo "== (cb-3) Bash: contrabarra fora de aspas em texto comum com aspas escapadas → exit 0 =="
COMANDO_CB_3=$'echo \\"oi\\"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CB_3")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cb-3"
EXIT_CB_3=$?
[ $EXIT_CB_3 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CB_3)"

# Caso (cb-4): contrabarra dentro de aspa simples nao escapa, mas a aspa escapada fora dela esconde gh → exit 2 (D2 de gate-segmentador)
echo
echo "== (cb-4) Bash: aspa simples com contrabarra final nao escapa, gh issue close depois → exit 2 =="
COMANDO_CB_4=$'echo \'a\\\'; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CB_4")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cb-4"
EXIT_CB_4=$?
[ $EXIT_CB_4 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CB_4)"

# Caso (cb-5): PowerShell, contrabarra fora de aspas e literal (cd C:\x\ ; gh issue close) → exit 2 (D2 de gate-segmentador)
echo
echo "== (cb-5) PowerShell: contrabarra fora de aspas e literal, gh issue close depois → exit 2 =="
COMANDO_CB_5=$'cd C:\\x\\; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"PowerShell",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CB_5")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cb-5"
EXIT_CB_5=$?
[ $EXIT_CB_5 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CB_5)"

# Caso (cb-6): PowerShell, contrabarra antes de aspa dupla e literal (Write-Host "C:\"; gh issue close) → exit 2 (D2 de gate-segmentador)
echo
echo "== (cb-6) PowerShell: contrabarra antes de aspa dupla e literal, gh issue close depois → exit 2 =="
COMANDO_CB_6=$'Write-Host "C:\\"; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"PowerShell",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CB_6")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cb-6"
EXIT_CB_6=$?
[ $EXIT_CB_6 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CB_6)"

# Caso (ad-1): aspa dupla com aspa escapada dentro e gh issue close depois → exit 2 (D2 de gate-segmentador)
echo
echo "== (ad-1) Bash: aspa dupla com aspa escapada dentro e gh issue close depois → exit 2 =="
COMANDO_AD_1=$'echo "\\""; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_AD_1")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ad-1"
EXIT_AD_1=$?
[ $EXIT_AD_1 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AD_1)"

# Caso (ad-2): ANSI-C com aspa escapada e gh issue close depois → exit 2 (D2 de gate-segmentador)
echo
echo "== (ad-2) Bash: ANSI-C com aspa escapada e gh issue close depois → exit 2 =="
COMANDO_AD_2=$'echo $\'\\\'\'; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_AD_2")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ad-2"
EXIT_AD_2=$?
[ $EXIT_AD_2 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AD_2)"

# Caso (ad-3): aspas duplas com aspas escapadas e texto comum → exit 0 (D2 de gate-segmentador)
echo
echo "== (ad-3) Bash: aspas duplas com aspas escapadas e texto comum → exit 0 =="
COMANDO_AD_3=$'echo "say \\"oi\\""'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_AD_3")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ad-3"
EXIT_AD_3=$?
[ $EXIT_AD_3 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_AD_3)"

# Caso (ad-4): ANSI-C com crase de gh de escrita, crase literal → exit 0 (D2 de gate-segmentador)
echo
echo "== (ad-4) Bash: ANSI-C com crase de gh de escrita, crase literal → exit 0 =="
COMANDO_AD_4=$'echo $\'`gh issue close 12`\''
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_AD_4")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ad-4"
EXIT_AD_4=$?
[ $EXIT_AD_4 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_AD_4)"

# Caso (ad-5): ANSI-C com cifrao escapado e aspa escapada antes de gh issue close → exit 2 (D2 de gate-segmentador)
echo
echo "== (ad-5) Bash: ANSI-C com cifrao escapado e aspa escapada antes de gh issue close → exit 2 =="
COMANDO_AD_5=$'echo \\$\'a\\\'; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_AD_5")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ad-5"
EXIT_AD_5=$?
[ $EXIT_AD_5 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AD_5)"

# Caso (ad-6): $$ (PID) seguido de aspa simples nao abre ANSI-C → exit 2 (revisao 4 de gate-segmentador)
echo
echo "== (ad-6) Bash: \$\$ seguido de aspa simples e gh dentro de bash -c → exit 2 =="
COMANDO_AD_6=$'echo $$\'\\\'; bash -c \'gh issue close 12\'; echo \'\\\''
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_AD_6")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ad-6"
EXIT_AD_6=$?
[ $EXIT_AD_6 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AD_6)"

# Caso (ad-7): $$$ seguido de aspa abre ANSI-C ($$ e $'...') e gh depois → exit 2 (revisao 4 de gate-segmentador)
echo
echo "== (ad-7) Bash: \$\$\$ com ANSI-C de aspa escapada e gh issue close depois → exit 2 =="
COMANDO_AD_7=$'echo $$$\'\\\'\'; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_AD_7")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ad-7"
EXIT_AD_7=$?
[ $EXIT_AD_7 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AD_7)"

# Caso (ps-1): "$(...)" com ponto e virgula e aspa simples no interior, gh issue close depois → exit 2 (D3 de gate-segmentador)
echo
echo "== (ps-1) Bash: \$(...) com aspa simples no interior e gh issue close depois → exit 2 =="
COMANDO_PS_1=$'echo "$(echo \')\' ; gh issue close 12)"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_PS_1")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ps-1"
EXIT_PS_1=$?
[ $EXIT_PS_1 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_PS_1)"

# Caso (ps-2): "$(...)" com aspa simples no interior e && gh issue close depois → exit 2 (D3 de gate-segmentador)
echo
echo "== (ps-2) Bash: \$(...) com aspa simples no interior e && gh issue close depois → exit 2 =="
COMANDO_PS_2=$'echo "$(echo \')\' && gh issue close 12)"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_PS_2")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ps-2"
EXIT_PS_2=$?
[ $EXIT_PS_2 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_PS_2)"

# Caso (ps-3): "$(...)" com aspa simples no interior e gh pr merge depois → exit 2 (D3 de gate-segmentador)
echo
echo "== (ps-3) Bash: \$(...) com aspa simples no interior e gh pr merge depois → exit 2 =="
COMANDO_PS_3=$'echo "$(echo \')\' ; gh pr merge 5)"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_PS_3")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ps-3"
EXIT_PS_3=$?
[ $EXIT_PS_3 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_PS_3)"

# Caso (ps-4): "$(...)" com aspa dupla e simples no interior, gh issue close depois do fecho → exit 2 (D3 de gate-segmentador)
echo
echo "== (ps-4) Bash: \$(...) com aspa dupla e simples no interior, gh issue close depois do fecho → exit 2 =="
COMANDO_PS_4=$'echo "$(echo "\'")"; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_PS_4")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ps-4"
EXIT_PS_4=$?
[ $EXIT_PS_4 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_PS_4)"

# Caso (ps-5): "$(...)" com aspa simples no interior e so echo depois, sem gh de escrita → exit 0 (D3 de gate-segmentador)
echo
echo "== (ps-5) Bash: \$(...) com aspa simples no interior e so echo depois, sem gh de escrita → exit 0 =="
COMANDO_PS_5=$'echo "$(echo \')\' ; echo oi)"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_PS_5")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ps-5"
EXIT_PS_5=$?
[ $EXIT_PS_5 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_PS_5)"

# Caso (ps-6): commit por heredoc com apostrofo e parenteses soltos no corpo, sem gh → exit 0 (D3 de gate-segmentador)
echo
echo "== (ps-6) commit por heredoc com apostrofo e parenteses soltos no corpo, sem gh → exit 0 =="
COMANDO_PS_6=$'git commit -m "$(cat <<\'EOF\'\ndon\'t ) solto\nEOF\n)"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_PS_6")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ps-6"
EXIT_PS_6=$?
[ $EXIT_PS_6 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_PS_6)"

# Caso (hc-1): commit por heredoc canonico seguido de gh de comentario → exit 0 (D6 de gate-segmentador)
echo
echo "== (hc-1) commit por heredoc canonico seguido de gh issue comment → exit 0 =="
COMANDO_HC_1=$'git commit -m "$(cat <<\'EOF\'\nfix: ajusta o texto\nEOF\n)" && gh issue comment 5 --body ok'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_HC_1")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hc-1"
EXIT_HC_1=$?
[ $EXIT_HC_1 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_HC_1)"

# Caso (hc-2): commit por heredoc canonico com aspa no corpo seguido de gh de escrita → exit 2 (D6 de gate-segmentador)
echo
echo "== (hc-2) commit por heredoc canonico com aspa no corpo seguido de gh issue close → exit 2 =="
COMANDO_HC_2=$'git commit -m "$(cat <<\'EOF\'\nfoo " bar\nEOF\n)"; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_HC_2")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hc-2"
EXIT_HC_2=$?
[ $EXIT_HC_2 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HC_2)"

# Caso (wd-1): bash -c pela PowerShell, aspa escapada dentro do wrapper → exit 2 (D7 de gate-segmentador)
echo
echo "== (wd-1) bash -c pela PowerShell com aspa escapada dentro do wrapper → exit 2 =="
COMANDO_WD_1=$'bash -c \'echo \\"; gh issue close 12\''
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"PowerShell",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_WD_1")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-wd-1"
EXIT_WD_1=$?
[ $EXIT_WD_1 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_WD_1)"

# Caso (wd-2): bash -c pela PowerShell com aspa escapada e texto comum → exit 0 (D7 de gate-segmentador)
echo
echo "== (wd-2) bash -c pela PowerShell com aspa escapada e texto comum → exit 0 =="
COMANDO_WD_2=$'bash -c \'echo \\"oi\\"\''
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"PowerShell",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_WD_2")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-wd-2"
EXIT_WD_2=$?
[ $EXIT_WD_2 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_WD_2)"

# Caso (wd-3): pwsh -Command pelo Bash com contrabarra literal dentro do wrapper → exit 2 (D7 de gate-segmentador)
echo
echo "== (wd-3) pwsh -Command pelo Bash com contrabarra literal dentro do wrapper → exit 2 =="
COMANDO_WD_3=$'pwsh -Command \'Write-Host "C:\\"; gh issue close 12\''
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_WD_3")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-wd-3"
EXIT_WD_3=$?
[ $EXIT_WD_3 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_WD_3)"

# Caso (wd-4): pwsh -Command pelo Bash com texto comum → exit 0 (D7 de gate-segmentador)
echo
echo "== (wd-4) pwsh -Command pelo Bash com texto comum → exit 0 =="
COMANDO_WD_4=$'pwsh -Command \'Write-Host "oi"\''
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_WD_4")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-wd-4"
EXIT_WD_4=$?
[ $EXIT_WD_4 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_WD_4)"

# Caso (hc-3): "$(cat <<'EOF'" com EOF falso antes do ")" nao esconde o gh depois → exit 2 (D6 de gate-segmentador, revisao 1)
echo
echo "== (hc-3) EOF falso antes do \")\" nao esconde o gh depois → exit 2 =="
COMANDO_HC_3=$'echo "$(cat <<\'EOF\'\nx\nEOF\necho \'\nEOF\n)\'\ngh issue close 12\necho \')\')"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_HC_3")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hc-3"
EXIT_HC_3=$?
[ $EXIT_HC_3 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HC_3)"

# Caso (cw-1): bash -c com aspa escapada e gh de escrita dentro → exit 2 (D8 de gate-segmentador)
echo
echo "== (cw-1) bash -c com aspa escapada e gh de escrita dentro → exit 2 =="
COMANDO_CW_1=$'bash -c "echo \\\\\\"; gh issue close 12"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CW_1")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cw-1"
EXIT_CW_1=$?
[ $EXIT_CW_1 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CW_1)"

# Caso (cw-2): eval com aspa escapada e gh de escrita dentro → exit 2 (D8 de gate-segmentador)
echo
echo "== (cw-2) eval com aspa escapada e gh de escrita dentro → exit 2 =="
COMANDO_CW_2=$'eval "echo \\\\\\"; gh issue close 12"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CW_2")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cw-2"
EXIT_CW_2=$?
[ $EXIT_CW_2 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CW_2)"

# Caso (cw-3): sh -c com aspa escapada e gh de escrita dentro → exit 2 (D8 de gate-segmentador)
echo
echo "== (cw-3) sh -c com aspa escapada e gh de escrita dentro → exit 2 =="
COMANDO_CW_3=$'sh -c "echo \\\\\\"; gh pr merge 5"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CW_3")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cw-3"
EXIT_CW_3=$?
[ $EXIT_CW_3 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CW_3)"

# Caso (cw-4): bash -c com aspa escapada e texto comum → exit 0 (D8 de gate-segmentador)
echo
echo "== (cw-4) bash -c com aspa escapada e texto comum → exit 0 =="
COMANDO_CW_4=$'bash -c "echo \\"oi\\""'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CW_4")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cw-4"
EXIT_CW_4=$?
[ $EXIT_CW_4 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CW_4)"

# Caso (cm-3): # no meio de palavra nao e comentario (echo a#b; echo 'x') → exit 0 (D9 de gate-segmentador)
echo
echo "== (cm-3) # no meio de palavra nao e comentario → exit 0 =="
COMANDO_CM_3=$'echo a#b; echo \'x\''
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CM_3")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cm-3"
EXIT_CM_3=$?
[ $EXIT_CM_3 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CM_3)"

# Caso (cm-4): comentario no fim da linha de comando comum → exit 0 (D9 de gate-segmentador)
echo
echo "== (cm-4) comentario no fim da linha de comando comum → exit 0 =="
COMANDO_CM_4=$'echo hi # comentario'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CM_4")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cm-4"
EXIT_CM_4=$?
[ $EXIT_CM_4 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CM_4)"

# Caso (cw-5): eval com palavra unica por contrabarra fora de aspas → exit 2 (D8 de gate-segmentador)
echo
echo "== (cw-5) eval com gh issue close numa palavra so, por contrabarra → exit 2 =="
COMANDO_CW_5=$'eval gh\\ issue\\ close\\ 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CW_5")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cw-5"
EXIT_CW_5=$?
[ $EXIT_CW_5 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CW_5)"

# Caso (cw-6): bash -c com palavra unica por contrabarra fora de aspas → exit 2 (D8 de gate-segmentador)
echo
echo "== (cw-6) bash -c com gh pr merge numa palavra so, por contrabarra → exit 2 =="
COMANDO_CW_6=$'bash -c gh\\ pr\\ merge\\ 5'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CW_6")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cw-6"
EXIT_CW_6=$?
[ $EXIT_CW_6 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CW_6)"

# Caso (cw-7): eval de leitura numa palavra so → exit 0 (D8 de gate-segmentador)
echo
echo "== (cw-7) eval com gh issue view numa palavra so → exit 0 =="
COMANDO_CW_7=$'eval gh\\ issue\\ view\\ 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CW_7")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cw-7"
EXIT_CW_7=$?
[ $EXIT_CW_7 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CW_7)"

# Caso (cw-8): eval com palavra escapada que junta ; e gh pr merge → exit 2 (revisao 5 de gate-segmentador, D8)
echo
echo "== (cw-8) eval com palavra escapada que junta ; e gh pr merge → exit 2 =="
COMANDO_CW_8=$'eval echo\\ x\\;gh pr merge 5'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CW_8")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cw-8"
EXIT_CW_8=$?
[ $EXIT_CW_8 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CW_8)"

# Caso (cw-9): eval com ; escapado na palavra seguinte e gh issue close → exit 2 (revisao 5 de gate-segmentador, D8)
echo
echo "== (cw-9) eval com ; escapado na palavra seguinte e gh issue close → exit 2 =="
COMANDO_CW_9=$'eval x \\;\\ gh\\ issue\\ close\\ 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CW_9")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cw-9"
EXIT_CW_9=$?
[ $EXIT_CW_9 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CW_9)"

# Caso (cw-10): eval com apostrofo escapado e gh issue close na mesma palavra → exit 2 (revisao 5 de gate-segmentador, D8)
echo
echo "== (cw-10) eval com apostrofo escapado e gh issue close na mesma palavra → exit 2 =="
COMANDO_CW_10=$'eval echo\\ \\\'x\\\'\\;\\ gh\\ issue\\ close\\ 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CW_10")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cw-10"
EXIT_CW_10=$?
[ $EXIT_CW_10 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CW_10)"

# Caso (cw-11): bash -c com apostrofo escapado e gh issue close na mesma palavra → exit 2 (revisao 5 de gate-segmentador, D8)
echo
echo "== (cw-11) bash -c com apostrofo escapado e gh issue close na mesma palavra → exit 2 =="
COMANDO_CW_11=$'bash -c echo\\ \\\'x\\\'\\;\\ gh\\ issue\\ close\\ 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CW_11")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cw-11"
EXIT_CW_11=$?
[ $EXIT_CW_11 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CW_11)"

# Caso (cw-12): eval com apostrofo escapado e gh de leitura → exit 0 (revisao 5 de gate-segmentador, D8)
echo
echo "== (cw-12) eval com apostrofo escapado e gh de leitura → exit 0 =="
COMANDO_CW_12=$'eval echo\\ \\\'oi\\\'\\;\\ gh\\ issue\\ view\\ 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CW_12")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cw-12"
EXIT_CW_12=$?
[ $EXIT_CW_12 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CW_12)"

# Caso (cw-13): bash -c com apostrofo escapado sem gh → exit 0 (revisao 5 de gate-segmentador, D8)
echo
echo "== (cw-13) bash -c com apostrofo escapado sem gh → exit 0 =="
COMANDO_CW_13=$'bash -c echo\\ \\\'oi\\\''
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CW_13")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cw-13"
EXIT_CW_13=$?
[ $EXIT_CW_13 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CW_13)"

# Casos (mx) e (ac): revisao 6 de gate-segmentador (Q1 A). (mx) palavra de aspas mistas com
# contrabarra dentro de eval/bash -c: o bash reduz cada trecho pela propria aspa, o gate reduzia
# a palavra inteira pela primeira; com gh que escreve, ilegivel. (ac) a rede do D3 decodifica o
# ANSI-C ($'\xHH', octal) antes de procurar o gh. Os vizinhos de exit 0 sao legitimos.
caso_gate() { # $1 rotulo, $2 exit esperado, $3 comando
  local rot="$1" esp="$2" cmd="$3" ex
  echo
  echo "== ($rot) exit $esp: $cmd =="
  (
    export PATH="$SBP/bin:$PATH"
    PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$cmd")
    echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
  ) 2>"$SBP/err-$rot"
  ex=$?
  [ $ex -eq "$esp" ] && test_ok "$rot exit $esp" || test_fail "$rot exit $esp (foi $ex: $(cat "$SBP/err-$rot"))"
}
caso_gate mx-1 2 $'eval "echo"\' \\"; gh issue close 12\''
caso_gate mx-2 2 $'bash -c "echo"\' \\"; gh issue close 12\''
caso_gate mx-3 2 $'eval ""\'echo \\"; gh pr merge 5\''
caso_gate mx-4 2 $'time eval "echo"\' \\"; gh issue close 12\''
caso_gate mx-5 2 $'eval "e"\'cho \\"\'"; gh pr merge 5"'
caso_gate mx-6 2 $'eval "echo"\' \\"oi\''
caso_gate mx-7 2 $'bash -c "gh issue view 12"\' --json \\"title\\"\''
caso_gate mx-8 0 $'echo "a"\' \\"; gh issue close 12\''
caso_gate ac-4 0 $'echo "$(echo \')\' ; echo $\'clo\\x73e\')"'
# Revisao 7 (Q1 B): sem decodificar ANSI-C, um `$'` falso antes do `gh` nao esconde o `issue`.
caso_gate r8-1 2 $'echo "$(echo \')\' ; echo \'$\' ; gh iss\\ue close 12 ; echo \'x\')"'
caso_gate_ps() { # $1 rotulo, $2 exit esperado, $3 comando (ferramenta PowerShell)
  local rot="$1" esp="$2" cmd="$3" ex
  echo
  echo "== ($rot) PowerShell exit $esp: $cmd =="
  (
    export PATH="$SBP/bin:$PATH"
    PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"PowerShell",tool_input:{command:cmd}}))' "$SBP_WIN" "$cmd")
    echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
  ) 2>"$SBP/err-$rot"
  ex=$?
  [ $ex -eq "$esp" ] && test_ok "$rot exit $esp" || test_fail "$rot exit $esp (foi $ex: $(cat "$SBP/err-$rot"))"
}
# Revisao 7 (Q1 B): no PowerShell a contrabarra e literal; palavra mista com caminho Windows passa.
caso_gate_ps r8-2 0 '& "C:\Microsiga\advpls.exe" appre x.prw -I"C:\Microsiga\includes"'
caso_gate_ps r8-3 0 'cmd /c dir "C:\Program Files"\foo'
caso_gate_ps r8-4 0 '& "C:\Program Files\nodejs\node.exe" --out="C:\x y\z"'
# Revisao de seguranca do commit b2db757a: a isencao segue o dialeto do wrapper, nao a ferramenta.
caso_gate_ps r8-5 2 $'bash -c "echo"\' \\"; gh issue close 12\''
# Revisao de seguranca do commit 60835732: o gh fora da palavra mista, e o \U de 8 digitos.
caso_gate mx-9 2 $'eval "echo"\' \\"; gh\' issue close 12'
caso_gate mx-10 2 $'eval "echo"\' \\";\' gh issue close 12'
# Revisao de seguranca do commit f06775e7: flag entre substantivo e verbo, e expansao de chaves.
caso_gate mx-11 2 $'eval "echo"\' \\"; gh issue -R o/r close 12\''
caso_gate mx-12 2 $'eval "echo"\' \\"; gh issue {close,} 12\''
caso_gate mx-13 2 $'eval "echo"\' \\"; gh pr --repo o/r merge 5\''
# Revisao de seguranca do commit 5513b4d3: ANSI-C montando o gh dentro do wrapper com palavra mista.
caso_gate mx-14 2 $'eval "echo"\' \\"; \'$\'\\x67h\'\' issue close 12\''
caso_gate mx-15 2 $'eval "echo"\' \\"; \'$\'\\147h\'\' issue close 12\''

# Caso (cm-5): espaco escapado antes do # nao abre comentario → exit 2 (D9 de gate-segmentador)
echo
echo "== (cm-5) espaco escapado antes do # nao abre comentario → exit 2 =="
COMANDO_CM_5=$'echo \\ #; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CM_5")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cm-5"
EXIT_CM_5=$?
[ $EXIT_CM_5 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CM_5)"

# Caso (cm-6): ponto e virgula escapado antes do # nao abre comentario → exit 2 (D9 de gate-segmentador)
echo
echo "== (cm-6) ponto e virgula escapado antes do # nao abre comentario → exit 2 =="
COMANDO_CM_6=$'echo \\;#x; gh pr merge 5'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CM_6")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cm-6"
EXIT_CM_6=$?
[ $EXIT_CM_6 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CM_6)"

# Caso (cm-7): $(true)# no meio da palavra nao esconde o gh → exit 2 (D9 de gate-segmentador, revisao 2)
echo
echo "== (cm-7) $(true)# no meio da palavra nao esconde o gh → exit 2 =="
COMANDO_CM_7=$'echo $(true)#; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CM_7")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cm-7"
EXIT_CM_7=$?
[ $EXIT_CM_7 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CM_7)"

# Caso (cm-8): # dentro de ${...} nao esconde o gh → exit 2 (D9 de gate-segmentador, revisao 2)
echo
echo '== (cm-8) # dentro de ${...} nao esconde o gh → exit 2 =='
COMANDO_CM_8=$'echo ${x:-a #b}; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CM_8")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cm-8"
EXIT_CM_8=$?
[ $EXIT_CM_8 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CM_8)"

# Caso (cm-9): # depois de array nao esconde o gh → exit 2 (D9 de gate-segmentador, revisao 2)
echo
echo "== (cm-9) # depois de array nao esconde o gh → exit 2 =="
COMANDO_CM_9=$'a=(x)#; gh issue close 12'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_CM_9")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cm-9"
EXIT_CM_9=$?
[ $EXIT_CM_9 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CM_9)"

# Caso (hs-5): here-string de interpretador com aspa escapada nao esconde o gh → exit 2 (D1 de gate-segmentador, revisao 2)
echo
echo "== (hs-5) here-string de interpretador com aspa escapada nao esconde o gh → exit 2 =="
COMANDO_HS_5=$'bash <<< "echo \\\\\\"; gh issue close 12"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_HS_5")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hs-5"
EXIT_HS_5=$?
[ $EXIT_HS_5 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HS_5)"

# Caso (hs-6): here-string de interpretador com aspas escapadas balanceadas → exit 2 (D1 de gate-segmentador, revisao 2)
echo
echo "== (hs-6) here-string de interpretador com aspas escapadas balanceadas → exit 2 =="
COMANDO_HS_6=$'bash <<< "echo \\"hi\\"; gh issue close 12"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_HS_6")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hs-6"
EXIT_HS_6=$?
[ $EXIT_HS_6 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HS_6)"

# Caso (hs-8): here-string de texto com aspas escapadas → exit 0 (D1 de gate-segmentador, revisao 2)
echo
echo "== (hs-8) here-string de texto com aspas escapadas → exit 0 =="
COMANDO_HS_8=$'cat <<< "texto \\"citado\\""'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_HS_8")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hs-8"
EXIT_HS_8=$?
[ $EXIT_HS_8 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_HS_8)"

# Caso (hs-7): here-string para cat canalizado ao bash com aspa escapada → exit 2 (D8 de gate-segmentador, revisao 2)
echo
echo "== (hs-7) here-string para cat canalizado ao bash com aspa escapada → exit 2 =="
COMANDO_HS_7=$'cat <<< "echo \\\\\\"; gh issue close 12" | bash'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_HS_7")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hs-7"
EXIT_HS_7=$?
[ $EXIT_HS_7 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HS_7)"

# Caso (hs-9): here-string de palavra nua com aspa colada nao esconde o gh → exit 2 (D1 de gate-segmentador, revisao 2)
echo
echo "== (hs-9) here-string de palavra nua com aspa colada nao esconde o gh → exit 2 =="
COMANDO_HS_9=$'bash <<< echo\\ x";gh issue close 12"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_HS_9")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hs-9"
EXIT_HS_9=$?
[ $EXIT_HS_9 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HS_9)"

# Caso (hs-10): here-string de palavra com trechos citados colados → exit 2 (D1 de gate-segmentador, revisao 2)
echo
echo "== (hs-10) here-string de palavra com trechos citados colados → exit 2 =="
COMANDO_HS_10=$'bash <<< \'echo x\'"; gh issue close 12"'
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$COMANDO_HS_10")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hs-10"
EXIT_HS_10=$?
[ $EXIT_HS_10 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HS_10)"

# R2 (rodada 9, lote 3, 2026-09-04): `Invoke-Expression`/`iex` (PowerShell)
# nao eram reconhecidos como wrapper de string sem flag (igual `eval`) — o
# conteudo era um token citado so, a busca por sequencia nao casava dentro
# dele, e `Invoke-Expression "gh issue close 42"` passava com exit 0.
# Caso (at): via PowerShell, `Invoke-Expression "gh issue close 42"` → exit 2
echo
echo "== (at) via PowerShell, Invoke-Expression \"gh issue close 42\" → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"PowerShell","tool_input":{"command":"Invoke-Expression \"gh issue close 42\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-at"
EXIT_AT=$?
[ $EXIT_AT -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AT)"

# Caso (au): via PowerShell, `iex "gh issue close 42"` → exit 2 (alias curto)
echo
echo "== (au) via PowerShell, iex \"gh issue close 42\" → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"PowerShell","tool_input":{"command":"iex \"gh issue close 42\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-au"
EXIT_AU=$?
[ $EXIT_AU -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AU)"

# Caso (av): via PowerShell, `iex "$cmd"` → exit 2 (conteudo ilegivel, variavel)
echo
echo "== (av) via PowerShell, iex \"\$cmd\" → exit 2 (ilegivel) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"PowerShell","tool_input":{"command":"iex \"$cmd\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-av"
EXIT_AV=$?
[ $EXIT_AV -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AV)"

# Caso (aw): via PowerShell, `Invoke-Expression "gh issue view 42"` → exit 0 (nao e close/create/merge)
echo
echo "== (aw) via PowerShell, Invoke-Expression \"gh issue view 42\" → exit 0 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"PowerShell","tool_input":{"command":"Invoke-Expression \"gh issue view 42\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-aw"
EXIT_AW=$?
[ $EXIT_AW -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_AW)"

# T1 (rodada 11, lote 3, 2026-09-04): `timeout -s`/`-k` (forma com espaco) na
# tabela de flags com valor — antes, `-s TERM`/`-k 5` faziam a posicao de
# comando cair na DURACAO (`30`), nao no comando de verdade.

# Caso (ax): `timeout -s TERM 30 gh issue close 12` → exit 2
echo
echo "== (ax) timeout -s TERM 30 gh issue close 12 → exit 2 (T1) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"timeout -s TERM 30 gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ax"
EXIT_AX=$?
[ $EXIT_AX -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AX)"

# Caso (ay): `timeout -k 5 30 gh issue close 12` → exit 2
echo
echo "== (ay) timeout -k 5 30 gh issue close 12 → exit 2 (T1) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"timeout -k 5 30 gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ay"
EXIT_AY=$?
[ $EXIT_AY -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_AY)"

# Caso (az): `timeout 30 gh issue view 12` → exit 0 (sem -s/-k, regressao)
echo
echo "== (az) timeout 30 gh issue view 12 → exit 0 (T1, regressao) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"timeout 30 gh issue view 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-az"
EXIT_AZ=$?
[ $EXIT_AZ -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_AZ)"

# U1 (rodada 12, lote 3, 2026-09-04): flags curtas coladas a -c (bash -xc, sh -ec)
# Casos (ba, bb): bash -xc e sh -ec com gh issue close → exit 2

# Caso (ba): `bash -xc "gh issue close 12"` → exit 2
echo
echo "== (ba) bash -xc \"gh issue close 12\" → exit 2 (U1) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash -xc \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ba"
EXIT_BA=$?
[ $EXIT_BA -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BA)"

# Caso (bb): `sh -ec "gh issue close 12"` → exit 2
echo
echo "== (bb) sh -ec \"gh issue close 12\" → exit 2 (U1) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"sh -ec \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bb"
EXIT_BB=$?
[ $EXIT_BB -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BB)"

# Caso (bc): `timeout 5 bash -c "gh issue close 12"` → exit 2 (P3, prefixo + wrapper de string compostos)
echo
echo "== (bc) timeout 5 bash -c \"gh issue close 12\" → exit 2 (P3) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"timeout 5 bash -c \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bc"
EXIT_BC=$?
[ $EXIT_BC -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BC)"

# Caso (bd): `env FOO=1 eval "gh issue close 12"` → exit 2 (P3, prefixo env + wrapper eval)
echo
echo "== (bd) env FOO=1 eval \"gh issue close 12\" → exit 2 (P3) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"env FOO=1 eval \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bd"
EXIT_BD=$?
[ $EXIT_BD -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BD)"

# Caso (be): `nohup bash -c "gh issue view 12"` → exit 0 (P3, view nao e comando barrado)
echo
echo "== (be) nohup bash -c \"gh issue view 12\" → exit 0 (P3) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"nohup bash -c \"gh issue view 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-be"
EXIT_BE=$?
[ $EXIT_BE -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_BE)"

# W1/W2 (auditor, 12a revisao, rodada 14, lote 3, 2026-09-04): flags COM VALOR
# antes do -c (bash -o pipefail), e comentario shell fora da rede de seguranca.
# Caso (bf): `bash -o pipefail -c "gh issue close 12"` → exit 2 (W1)
echo
echo "== (bf) bash -o pipefail -c \"gh issue close 12\" → exit 2 (W1) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash -o pipefail -c \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bf"
EXIT_BF=$?
[ $EXIT_BF -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BF)"

# Caso (bg): `timeout 5 bash -o pipefail -c "gh issue close 12"` → exit 2 (W1, prefixo composto)
echo
echo "== (bg) timeout 5 bash -o pipefail -c \"gh issue close 12\" → exit 2 (W1) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"timeout 5 bash -o pipefail -c \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bg"
EXIT_BG=$?
[ $EXIT_BG -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BG)"

# Caso (bh): comentario shell com `gh issue close` seguido de `ls` em outra linha → exit 0 (W2)
echo
echo "== (bh) comentario shell com gh issue close + ls PASSA (W2) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"# gh issue close 12 e tratado pelo fechar-issue\nls"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bh"
EXIT_BH=$?
[ $EXIT_BH -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_BH)"

# Caso (bi): `ls # gh pr merge 7 --body "closes #7"` → exit 0 (W2, comentario na mesma linha)
echo
echo "== (bi) ls # gh pr merge 7 --body \"closes #7\" PASSA (W2) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"ls # gh pr merge 7 --body \"closes #7\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bi"
EXIT_BI=$?
[ $EXIT_BI -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_BI)"

# Caso (bj): `gh issue close 12 # comentario` → exit 2 (W2, comando antes do # continua valendo)
echo
echo "== (bj) gh issue close 12 # comentario → exit 2 (W2) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh issue close 12 # comentario"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bj"
EXIT_BJ=$?
[ $EXIT_BJ -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BJ)"

# Rodada 15, lote 3, 2026-09-04: `--body-file` resolvido contra o cwd
# EFETIVO do segmento (cwdPorSegmento), não contra o cwd do processo do hook.
mkdir -p "$SBP/principal" "$SBP/wt"
echo "sem closes aqui" > "$SBP/principal/corpo.txt"
echo "closes #12" > "$SBP/wt/corpo.txt"
SBP_WIN_PRINCIPAL="$(cyg -m "$SBP/principal")"
SBP_WIN_WT="$(cyg -m "$SBP/wt")"
SBP_WIN_WT_CORPO="$(cyg -m "$SBP/wt/corpo.txt")"

# Caso (bk): cwd=principal, `cd <wt> && gh pr create --body-file corpo.txt`
# (relativo) — tem que ler wt/corpo.txt (closes #12), não principal/corpo.txt.
echo
echo "== (bk) cd <wt> && gh pr create --body-file corpo.txt (relativo) → lê o do wt, exit 2 citando #12 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN_PRINCIPAL"'","tool_name":"Bash","tool_input":{"command":"cd '"$SBP_WIN_WT"' && gh pr create --body-file corpo.txt"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bk"
EXIT_BK=$?
[ $EXIT_BK -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BK)"
ERR_BK="$(cat "$SBP/err-bk")"
echo "$ERR_BK" | grep -q "#12" && test_ok "stderr cita #12 (leu o corpo do wt)" || test_fail "stderr não cita #12 ($ERR_BK)"

# Caso (bk2): mesmo cenário, `--body-file` com caminho ABSOLUTO do wt/corpo.txt
echo
echo "== (bk2) cd <wt> && gh pr create --body-file <absoluto do wt/corpo.txt> → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN_PRINCIPAL"'","tool_name":"Bash","tool_input":{"command":"cd '"$SBP_WIN_WT"' && gh pr create --body-file '"$SBP_WIN_WT_CORPO"'"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bk2"
EXIT_BK2=$?
[ $EXIT_BK2 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BK2)"

# Caso (bl): `cd $(pwd)/x && gh pr create --body-file corpo.txt` — cd incerto
# ($(...) no destino), --body-file relativo não pode ser lido com segurança.
echo
echo "== (bl) cd \$(pwd)/x && gh pr create --body-file corpo.txt (cd incerto) → exit 2 (ilegível) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN_PRINCIPAL"'","tool_name":"Bash","tool_input":{"command":"cd $(pwd)/x && gh pr create --body-file corpo.txt"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bl"
EXIT_BL=$?
[ $EXIT_BL -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BL)"

# Caso (bm): regressão — sem `cd`, `gh pr create --body-file corpo.txt` no
# próprio cwd do evento continua lendo normalmente (exit 0 com marcador).
echo "closes #7" > "$SBP/corpo-regressao.txt"
echo
echo "== (bm) gh pr create --body-file corpo.txt (sem cd, cwd do evento) COM marcador → exit 0 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body-file corpo-regressao.txt"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bm"
EXIT_BM=$?
[ $EXIT_BM -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_BM)"

# Rodada 16, lote 3, 2026-09-04: `cwdDoSegmento` casa a K-ÉSIMA ocorrência
# de um texto de segmento repetido, não sempre a primeira (`.find`).
mkdir -p "$SBP/dirA" "$SBP/dirB"
echo "sem closes aqui tambem" > "$SBP/dirA/corpo.txt"
echo "Closes #999" > "$SBP/dirB/corpo.txt"
SBP_WIN_DIRA="$(cyg -m "$SBP/dirA")"
SBP_WIN_DIRB="$(cyg -m "$SBP/dirB")"

# Caso (bn): mesmo texto de segmento duas vezes, cwds diferentes (A sem
# closes, B com "Closes #999") — a SEGUNDA ocorrência tem que ler B/corpo.txt,
# não A/corpo.txt de novo.
echo
echo "== (bn) cd <A> && gh pr create --body-file corpo.txt ; cd <B> && gh pr create --body-file corpo.txt → exit 2 citando #999 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN_DIRA"'","tool_name":"Bash","tool_input":{"command":"cd '"$SBP_WIN_DIRA"' && gh pr create --body-file corpo.txt ; cd '"$SBP_WIN_DIRB"' && gh pr create --body-file corpo.txt"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bn"
EXIT_BN=$?
[ $EXIT_BN -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BN)"
ERR_BN="$(cat "$SBP/err-bn")"
echo "$ERR_BN" | grep -q "#999" && test_ok "stderr cita #999 (leu a 2ª ocorrência, cwd B)" || test_fail "stderr não cita #999 ($ERR_BN)"

# Caso (bo): ordem invertida — o primeiro segmento já é o de B (closes
# #999), então já bloqueia ali (nem chega a processar o segundo).
echo
echo "== (bo) cd <B> && gh pr create --body-file corpo.txt ; cd <A> && gh pr create --body-file corpo.txt → exit 2 citando #999 (o primeiro já barra) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN_DIRA"'","tool_name":"Bash","tool_input":{"command":"cd '"$SBP_WIN_DIRB"' && gh pr create --body-file corpo.txt ; cd '"$SBP_WIN_DIRA"' && gh pr create --body-file corpo.txt"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bo"
EXIT_BO=$?
[ $EXIT_BO -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BO)"
ERR_BO="$(cat "$SBP/err-bo")"
echo "$ERR_BO" | grep -q "#999" && test_ok "stderr cita #999 (bloqueou no primeiro)" || test_fail "stderr não cita #999 ($ERR_BO)"

# Caso (bp): regressão — três ocorrências IDÊNTICAS do mesmo texto de
# segmento, todas cwd=A, corpo sem closes: a K-ésima ocorrência tem que
# resolver certo (cwd de A) e não virar `null` por engano.
echo
echo "== (bp) cd <A> && gh pr create --body-file corpo.txt (repetido 3x) → exit 0 (regressão k-ésima) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  CMD="cd $SBP_WIN_DIRA && gh pr create --body-file corpo.txt ; cd $SBP_WIN_DIRA && gh pr create --body-file corpo.txt ; cd $SBP_WIN_DIRA && gh pr create --body-file corpo.txt"
  PAYLOAD='{"cwd":"'"$SBP_WIN_DIRA"'","tool_name":"Bash","tool_input":{"command":"'"$CMD"'"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bp"
EXIT_BP=$?
[ $EXIT_BP -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_BP)"

# Caso (bq): subshell no meio — `cwdDoSegmento` continua devolvendo `null`
# (texto do sub-segmento não bate 1:1 com `mapaCwd`, que não desce em `(`/`)`)
# → `--body-file` relativo vira ilegível/bloqueia (comportamento atual, mantido).
echo
echo "== (bq) (cd <A> && gh pr create --body-file corpo.txt) → exit 2 (cwd incerto, subshell) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN_DIRA"'","tool_name":"Bash","tool_input":{"command":"(cd '"$SBP_WIN_DIRA"' && gh pr create --body-file corpo.txt)"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bq"
EXIT_BQ=$?
[ $EXIT_BQ -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BQ)"

# Caso (br): `gh pr edit 5 --body "Closes #12"` SEM marcador → exit 2 citando #12
# (D15, 15ª revisão: `pr edit` vira gatilho igual `pr create` — é o segundo
# passo do furo: `pr create --body "wip"` (0) → `pr edit --body "Closes #12"`
# escapava sem checagem alguma antes deste conserto.)
echo
echo "== (br) gh pr edit 5 --body \"Closes #12\" SEM marcador → exit 2 citando #12 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr edit 5 --body \"Closes #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-br"
EXIT_BR=$?
[ $EXIT_BR -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BR)"
ERR_BR="$(cat "$SBP/err-br")"
echo "$ERR_BR" | grep -q "#12" && test_ok "stderr cita #12" || test_fail "stderr não cita #12 ($ERR_BR)"

# Caso (bs): `gh pr edit 5 --body "Closes #12"` COM marcador → exit 0
echo
echo "== (bs) gh pr edit 5 --body \"Closes #12\" COM marcador → exit 0 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr edit 5 --body \"Closes #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bs"
EXIT_BS=$?
[ $EXIT_BS -eq 0 ] && test_ok "exit 0 com marcador" || test_fail "exit code com marcador (foi $EXIT_BS)"

# Caso (bt): `gh pr edit 5 --title "x"` (sem corpo) → exit 0
echo
echo "== (bt) gh pr edit 5 --title \"x\" (sem corpo) → exit 0 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr edit 5 --title \"x\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bt"
EXIT_BT=$?
[ $EXIT_BT -eq 0 ] && test_ok "exit 0 (sem --body/--body-file)" || test_fail "exit code (foi $EXIT_BT)"

# Caso (bu): `gh pr merge 5 --squash --body "msg"` — o stub de `pr view`
# devolve body `Closes #12` (a descrição REAL do PR, não o --body do merge
# commit) e SEM marcador → exit 2 citando #12
echo
echo "== (bu) gh pr merge 5 --squash --body \"msg\" com pr view devolvendo Closes #12 SEM marcador → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_BODY="Closes #12"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge 5 --squash --body \"msg\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bu"
EXIT_BU=$?
[ $EXIT_BU -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BU)"
ERR_BU="$(cat "$SBP/err-bu")"
echo "$ERR_BU" | grep -q "#12" && test_ok "stderr cita #12" || test_fail "stderr não cita #12 ($ERR_BU)"

# Caso (bv): mesmo caso, mas COM marcador → exit 0
echo
echo "== (bv) gh pr merge 5 --squash --body \"msg\" com pr view devolvendo Closes #12 COM marcador → exit 0 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1
  export GH_PR_VIEW_BODY="Closes #12"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge 5 --squash --body \"msg\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bv"
EXIT_BV=$?
[ $EXIT_BV -eq 0 ] && test_ok "exit 0 com marcador" || test_fail "exit code com marcador (foi $EXIT_BV)"

# Caso (bw): stub de `pr view` falhando (exit 1) → exit 2 (não conseguiu ler
# a descrição do PR — mesma postura de bloqueio conservador do --body-file
# ilegível)
echo
echo "== (bw) gh pr merge 5 com pr view falhando (exit 1) → exit 2 (não conseguiu ler) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_FAIL=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge 5"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bw"
EXIT_BW=$?
[ $EXIT_BW -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BW)"
ERR_BW="$(cat "$SBP/err-bw")"
echo "$ERR_BW" | grep -q "não consegui ler" && test_ok "stderr diz que não conseguiu ler" || test_fail "stderr sem a mensagem esperada ($ERR_BW)"

# Caso (bx): `gh pr merge 5` com body (via pr view) sem Issue citada → exit 0
echo
echo "== (bx) gh pr merge 5 com pr view devolvendo body sem Issue citada → exit 0 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_BODY="descrição qualquer, sem palavra-chave de fechamento"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge 5"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bx"
EXIT_BX=$?
[ $EXIT_BX -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_BX)"

# Caso (#496): `gh pr merge 1 --repo dono/outro` — o `pr view` do gate tem que
# levar o mesmo repo. O stub so acha o PR quando os argumentos trazem
# `--repo dono/outro`; sem o repasse, ele falha como o `gh` real falhou no
# repo da sessao, e o gate barrava um merge legitimo.
for forma496 in "--repo dono/outro" "-R dono/outro"; do
  echo
  echo "== (#496) gh pr merge 1 $forma496 --merge → pr view leva o repo, exit 0 =="
  (
    export PATH="$SBP/bin:$PATH"
    export GH_COM_MARCADOR=""
    export GH_PR_VIEW_BODY="descrição sem palavra-chave de fechamento"
    export GH_PR_VIEW_EXIGE="--repo dono/outro"
    PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge 1 '"$forma496"' --merge"}}'
    echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
  ) 2>"$SBP/err-496"
  E496=$?
  [ $E496 -eq 0 ] && test_ok "#496 $forma496 repassado ao pr view" || test_fail "#496 $forma496 nao chegou ao pr view (exit $E496: $(head -c 200 "$SBP/err-496"))"
done

# (#496, revisao de seguranca) Diferencial de parser: o gate nao pode ler a
# descricao de um PR e deixar o `gh` mergear outro. Dois jeitos:
#  - `-R` como VALOR de outra flag (`--body -R`) nao e o repo do merge;
#  - repo repetido com valores diferentes: o gate nao escolhe por conta, barra.
echo
echo "== (#496-seg) --body -R ... --repo dono/outro: o -R do body nao vira repo =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_BODY="descrição sem palavra-chave de fechamento"
  export GH_PR_VIEW_EXIGE="--repo dono/outro"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge 1 --body -R --repo dono/outro --merge"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-496s1"
E496S1=$?
[ $E496S1 -eq 0 ] && test_ok "#496-seg valor de --body nao e lido como repo" || test_fail "#496-seg valor de --body lido como repo (exit $E496S1: $(head -c 200 "$SBP/err-496s1"))"

echo
echo "== (#496-seg) -R dono/limpo ... -R dono/real: repo repetido e divergente barra =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_BODY="descrição sem palavra-chave de fechamento"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh -R dono/limpo pr merge 1 -R dono/real --merge"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-496s2"
E496S2=$?
[ $E496S2 -eq 2 ] && test_ok "#496-seg repo divergente barra" || test_fail "#496-seg repo divergente passou (exit $E496S2)"

# (#496, segunda revisao) Flags que consomem valor segundo o manual do gh
# (cli.github.com/manual/gh_pr_merge): -A, -b, -F, -t, --match-head-commit.
# `-F -R dono/limpo`: o gh le "-R" como arquivo do corpo e "dono/limpo" como
# BRANCH do PR no repo da sessao; o gate nao pode mandar --repo ao pr view.
echo
echo "== (#496-seg) -F -R dono/limpo: o -R e o arquivo do -F e dono/limpo seria branch: barra =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_BODY="descrição sem palavra-chave de fechamento"
  export GH_PR_VIEW_PROIBE="--repo"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge -F -R dono/limpo --merge"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-496s3"
E496S3=$?
[ $E496S3 -eq 2 ] && grep -q "número ou URL" "$SBP/err-496s3" && test_ok "#496-seg -F -R: ref de branch fora da lista barra" || test_fail "#496-seg -F -R nao barrou pela forma (exit $E496S3: $(head -c 200 "$SBP/err-496s3"))"

# Flag curta agrupada: `-sR dono/real` e `--squash --repo dono/real` para o
# gh. O gate nao resolve agrupamento com R por palpite: barra.
echo
echo "== (#496-seg) -sR dono/real: -R agrupado barra =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_BODY="descrição sem palavra-chave de fechamento"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge 1 -sR dono/real"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-496s4"
E496S4=$?
[ $E496S4 -eq 2 ] && test_ok "#496-seg -R agrupado barra" || test_fail "#496-seg -R agrupado passou (exit $E496S4)"

# `--repo` ANTES do numero: o valor do --repo nao e o ref do PR.
echo
echo "== (#496-seg) gh pr merge --repo dono/outro 1: ref e 1, nao dono/outro =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_BODY="descrição sem palavra-chave de fechamento"
  export GH_PR_VIEW_EXIGE="view 1 --repo dono/outro"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge --repo dono/outro 1 --merge"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-496s5"
E496S5=$?
[ $E496S5 -eq 0 ] && test_ok "#496-seg valor de --repo nao vira ref" || test_fail "#496-seg valor de --repo virou ref (exit $E496S5: $(head -c 200 "$SBP/err-496s5"))"

# Agrupada: o pflag le da esquerda para a direita, e a PRIMEIRA letra que
# leva valor come o resto do token. `-FA 5` e `--body-file A`, ref 5 — o
# "A" no fim nao consome o 5.
echo
echo "== (#496-seg) gh pr merge -FA 5: flag agrupada fora da lista barra =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_BODY="descrição sem palavra-chave de fechamento"
  export GH_PR_VIEW_EXIGE="view 5"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge -FA 5 --merge"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-496s6"
E496S6=$?
[ $E496S6 -eq 2 ] && grep -q "não está na lista" "$SBP/err-496s6" && test_ok "#496-seg agrupada -FA barra" || test_fail "#496-seg agrupada -FA passou (exit $E496S6: $(head -c 200 "$SBP/err-496s6"))"

# GH_REPO no proprio comando muda o repo do gh sem flag nenhuma.
echo
echo "== (#496-seg) GH_REPO=dono/real gh pr merge 5: barra =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_BODY="descrição sem palavra-chave de fechamento"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"GH_REPO=dono/real gh pr merge 5 --merge"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-496s7"
E496S7=$?
[ $E496S7 -eq 2 ] && test_ok "#496-seg GH_REPO no comando barra" || test_fail "#496-seg GH_REPO no comando passou (exit $E496S7)"

# (#496, Q1 da revisao de seguranca, 2026-10-11) Lista de formas permitidas:
# `gh pr merge` so passa sozinho no comando, sem nada antes do `gh`, com ref
# numero ou URL e flags da lista. Os casos abaixo separam lista de formas
# permitidas de lista de formas proibidas: cada um escapava da versao por
# denylist (atribuicao com aspas no meio do nome, `env -S`, palavra partida
# por contrabarra) ou e a forma legitima que tem de continuar passando.
# O payload sai do node com o comando em argv: sem escape de JSON a mao
# (contrabarra some em heredoc de teste) e sem conversao de caminho do MSYS.
pm() {
  local rotulo="$1" esperado="$2" comando="$3" ferramenta="${4:-Bash}"
  (
    export PATH="$SBP/bin:$PATH"
    export GH_COM_MARCADOR=""
    export GH_PR_VIEW_BODY="${GH_PR_VIEW_BODY-descrição sem palavra-chave de fechamento}"
    MSYS_NO_PATHCONV=1 node -e 'console.log(JSON.stringify({cwd:process.argv[2],tool_name:process.argv[3],tool_input:{command:process.argv[1].replace(/<NEL>/g,"\u0085")}}))' "$comando" "$SBP_WIN" "$ferramenta" \
      | node "$SRC/hooks/gate-fechar-issue.cjs"
  ) 2>"$SBP/err-pm"
  local e=$?
  [ $e -eq "$esperado" ] && test_ok "$rotulo" || test_fail "$rotulo (exit $e: $(head -c 200 "$SBP/err-pm"))"
}

echo
echo "== (#496-Q1) lista de formas permitidas do gh pr merge =="
pm "export GH_RE\"\"PO=x; gh pr merge 5 barra" 2 'export GH_RE""PO=dono/real; gh pr merge 5 --merge'
pm "env -S 'GH_REPO=x gh pr merge 5' barra" 2 "env -S 'GH_REPO=dono/real gh pr merge 5'"
pm "env -S 'GH_REPO=x' gh pr merge 5 barra" 2 "env -S 'GH_REPO=dono/real' gh pr merge 5"
pm "gh p\\r merge escondido barra" 2 'gh p\r merge 5'
pm "--repo=dono/outro (forma colada) barra" 2 'gh pr merge 1 --repo=dono/outro --merge'
pm "URL do PR junto de --repo barra" 2 'gh pr merge https://github.com/dono/outro/pull/7 --repo dono/outro'
GH_PR_VIEW_EXIGE="view https://github.com/dono/outro/pull/7" \
  pm "URL completa chega inteira ao pr view, exit 0" 0 'gh pr merge https://github.com/dono/outro/pull/7 --squash --delete-branch'
pm "gh pr merge 497 --squash --delete-branch (a forma que o plugin manda) passa" 0 'gh pr merge 497 --squash --delete-branch'
pm "gh pr merge --squash sem ref (PR da branch do diretório) passa" 0 'gh pr merge --squash'
GH_PR_VIEW_FAIL=1 pm "gh pr merge --help passa sem chamar o pr view" 0 'gh pr merge --help'
GH_PR_VIEW_BODY="Closes #321" pm "forma permitida segue conferindo a descrição (Closes #321 sem marcador)" 2 'gh pr merge 5 --squash'
printf "env -S 'gh pr merge 5'\n" > "$SBP/merge-escondido.sh"
pm "source de arquivo com env -S 'gh pr merge 5' barra" 2 'source merge-escondido.sh'
# Merge escondido em $() no valor de --body: a lista de tokens pula o valor,
# so a checagem de comando unico (sem $ nem crase) o pega.
pm 'merge com $() no --body barra (comando unico)' 2 'gh pr merge 5 --body "$(GH_REPO=dono/real gh pr merge 7)"'
# #497: env -S nos outros comandos do gate (lib compartilhada).
pm "env -S 'gh issue close 12' barra" 2 "env -S 'gh issue close 12'"
pm "env -iS 'gh issue close 12' barra" 2 "env -iS 'gh issue close 12'"
pm "env --split-string='gh issue close 12' barra" 2 "env --split-string='gh issue close 12'"
pm "env -S'gh issue close 12' barra" 2 "env -S'gh issue close 12'"
pm "env -u X -S 'gh issue close 12' barra" 2 "env -u X -S 'gh issue close 12'"
pm "env -u S gh issue view 3 passa (controle: S e valor do -u)" 0 "env -u S gh issue view 3"
# Segunda revisao de seguranca (2026-10-11): cada caso abaixo saia com exit 0
# antes do conserto e o auditor provou o efeito no gh ou no PowerShell real.
pm "gh pr -R x merge 497: -R entre pr e merge barra" 2 'gh pr -R dono/outro merge 497'
pm "gh pr --repo=x merge: barra" 2 'gh pr --repo=dono/outro merge 497'
pm "gh issue -R x close 12: -R entre issue e close barra" 2 'gh issue -R dono/outro close 12'
pm "PowerShell: virgula no --body vira argumentos, barra" 2 'gh pr merge 497 --body x,-R,dono/outro' PowerShell
pm "PowerShell: splatting @x no --body barra" 2 'gh pr merge --body @x 497' PowerShell
pm "PowerShell: aspas coladas ('x'\"-R...\") barra" 2 "gh pr merge 497 --body 'x'\"-Rdono/outro\"" PowerShell
pm "PowerShell: aspas coladas (\"x\"'-R...') barra" 2 "gh pr merge 497 --body \"x\"'-Rdono/outro'" PowerShell
pm "PowerShell: NEL (U+0085) separa argumento, barra" 2 'gh pr merge 497 --body x<NEL>-Rdono/outro' PowerShell
pm "PowerShell: aspa que fecha colada ('x'-R...) barra" 2 "gh pr merge 497 --body 'x'-Rdono/outro" PowerShell
pm "PowerShell: aspa que abre colada (x'-R...') barra" 2 "gh pr merge 497 --body x'-Rdono/outro'" PowerShell
# Wrapper desconhecido na frente: so a rede do main ve o merge, e ela tem de
# pular o -R entre pr e merge.
pm "wrapper desconhecido: xyz gh pr -R x merge 5 barra" 2 'xyz gh pr -R dono/outro merge 5'
pm "env -S 'gh issue #' close 12: o # do env barra" 2 "env -S 'gh issue #' close 12"
pm "env -S 'gh pr #' merge: barra" 2 "env -S 'gh pr #' merge 5 --repo dono/outro"
pm "env -a foo -S 'gh issue close 12' barra" 2 "env -a foo -S 'gh issue close 12'"
pm "env --argv0 foo -S 'gh issue close 12' barra" 2 "env --argv0 foo -S 'gh issue close 12'"
pm "merge com --body 'Closes #12' sem marcador barra (mensagem do merge fecha Issue)" 2 'gh pr merge 5 --squash --body "Closes #12"'
pm "merge com --subject 'closes #12' sem marcador barra" 2 "gh pr merge 5 --squash --subject 'closes #12'"
printf 'Closes #12\n' > "$SBP/msg-merge-fecha.txt"
printf 'merge sem palavra-chave\n' > "$SBP/msg-merge-limpa.txt"
pm "merge com --body-file que cita Closes #12 barra" 2 'gh pr merge 5 --squash --body-file msg-merge-fecha.txt'
pm "merge com --body-file limpo passa" 0 'gh pr merge 5 --squash --body-file msg-merge-limpa.txt'
pm "merge com --body-file inexistente barra" 2 'gh pr merge 5 --squash --body-file nao-existe.txt'
pm "merge com --body limpo passa" 0 'gh pr merge 5 --squash --body "merge do anti-slop"'
pm 'm=merge; gh pr $m: subcomando por variavel barra' 2 'm=merge; gh pr $m 5'
pm 'c=close; gh issue $c 12: barra' 2 'c=close; gh issue $c 12'
pm 'gh pr "$(echo merge)": barra' 2 'gh pr "$(echo merge)" 5'
pm "gh api -X PUT .../pulls/5/merge barra" 2 'gh api -X PUT repos/dono/repo/pulls/5/merge'
pm "gh api -X PATCH .../issues/12 -f state=closed barra" 2 'gh api -X PATCH repos/dono/repo/issues/12 -f state=closed'
pm "gh api graphql closeIssue barra" 2 "gh api graphql -f query='mutation{closeIssue(input:{issueId:\"x\"}){clientMutationId}}'"
pm "gh api GET .../pulls/5/merge passa (so pergunta se foi mergeado)" 0 'gh api repos/dono/repo/pulls/5/merge'
pm "gh api busca com state:closed passa" 0 "gh api 'search/issues?q=repo:dono/repo+state:closed'"
pm "gh -R x issue view 495 passa" 0 'gh -R dono/repo issue view 495'
pm "PowerShell: gh pr merge 497 --squash --delete-branch passa" 0 'gh pr merge 497 --squash --delete-branch' PowerShell
# Terceira revisao de seguranca (2026-10-11): furos do commit a75d2fc0 e
# os falsos positivos que ele criou.
pm "PowerShell: aspa dupla dentro de aspa simples no merge barra" 2 "gh pr merge 497 --squash --body 'x \" -R dono/outro'" PowerShell
pm "PowerShell: string vazia no merge barra" 2 "gh pr merge --squash --body '' 497" PowerShell
pm "heredoc gravado com GH_REPO= gh pr merge barra" 2 "$(printf "cat > s.sh <<'EOF'\nGH_REPO=dono/real gh pr merge 497 --merge\nEOF\nbash s.sh")"
pm "heredoc com gh issue -R x close barra" 2 "$(printf "cat > s.sh <<'EOF'\ngh issue -R dono/outro close 12\nEOF\nbash s.sh")"
pm "env -S '-S' 'gh issue close 12' barra" 2 "env -S '-S' 'gh issue close 12'"
pm "env -S -S 'gh issue close 12' barra" 2 "env -S -S 'gh issue close 12'"
pm "wrapper desconhecido: xyz gh issue -R x close 12 barra" 2 'xyz gh issue -R dono/outro close 12'
pm "gh issue clo\\se 12: contrabarra no verbo barra" 2 'gh issue clo\se 12'
pm "gh a\\pi PATCH state=closed barra" 2 'gh a\pi -X PATCH repos/dono/repo/issues/12 -f state=closed'
pm "gh api GET com -f state=closed passa (listar fechadas)" 0 'gh api repos/dono/repo/issues -X GET -f state=closed -f per_page=100'
pm "gh api --method GET -F state=closed passa" 0 'gh api --method GET repos/dono/repo/issues -F state=closed'
# O gh usa o ULTIMO -X; sem -X e com campo, manda POST (revisao do commit a5386cbc).
pm "gh api -X GET -X PATCH state=closed barra" 2 'gh api -X GET -X PATCH repos/dono/repo/issues/12 -f state=closed'
pm "gh api sem -X com -f body=get state=closed barra (POST)" 2 'gh api repos/dono/repo/issues/12 -f state=closed -f body=get'
pm "gh api -XGET colado com state=closed passa" 0 'gh api -XGET repos/dono/repo/issues -f state=closed'
pm "gh api -H -XGET: valor de cabecalho nao e metodo, barra" 2 'gh api -X PATCH -H -XGET repos/dono/repo/issues/12 -f state=closed'
pm "gh api com flag desconhecida e state=closed barra" 2 'gh api --desconhecida -X GET repos/dono/repo/issues/12 -f state=closed'
pm "gh api GET com -H, --paginate e --jq passa" 0 'gh api -X GET -H "Accept: application/json" --paginate repos/dono/repo/issues -f state=closed --jq ".[].number"'
pm "git commit -m com 'PR merge' no texto passa" 0 'git commit -m "fix PR merge conflict"'
pm "grep por 'pr merge' passa" 0 'grep -rn "pr merge" hooks'
pm "gh issue comment citando pr merge passa" 0 'gh issue comment 496 --body "ver pr merge"'
# Quarta revisao (passada de regressoes sobre a5386cbc).
pm "g\\h issue close 12: contrabarra no nome do gh barra" 2 'g\h issue close 12'
pm "xyz g\\h issue close 12 barra" 2 'xyz g\h issue close 12'
pm "heredoc de doc com gh pr merge em linha de comando passa" 0 "$(printf "cat > docs-x.md <<'EOF'\n# Deploy\ngh pr merge 5 --squash\nEOF")"
pm "comentario de evidencia com 'comando: gh pr merge' passa" 0 "$(printf "gh issue comment 12 --body-file - <<'EOF'\ncomando: gh pr merge 5 --squash\nEOF")"
printf 'merge limpo\n' > "$SBP/msg-ps.md"
pm "PowerShell: --body-file com caminho Windows passa" 0 "gh pr merge 5 --squash --body-file $(cyg -w "$SBP/msg-ps.md")" PowerShell
# `~` no meio do token e literal (nome curto 8.3 do Windows, como RUNNER~1 no CI);
# no comeco da palavra expande para a home e barra.
mkdir -p "$SBP/CURTO~1" && printf 'merge limpo\n' > "$SBP/CURTO~1/m.md"
pm "PowerShell: --body-file com ~1 no meio do caminho passa" 0 "gh pr merge 5 --squash --body-file $(cyg -w "$SBP/CURTO~1/m.md")" PowerShell
pm "--body-file comecando com ~ barra" 2 'gh pr merge 5 --squash --body-file ~/m.md'
pm "Bash: contrabarra fora do primeiro token barra" 2 'gh pr merge 5 --squash --body-file C:\x\msg.md'
pm "PowerShell: contrabarra antes de espaco barra" 2 'gh pr merge 5 --body x\ -Rdono/outro' PowerShell
pm "gh help pr merge passa" 0 'gh help pr merge'
pm "heredoc: GH_REPO= antes de wrapper desconhecido e gh pr merge barra" 2 "$(printf "cat > s.sh <<'EOF'\nGH_REPO=dono/real doas gh pr merge 5 --merge\nEOF")"
pm "--author-email com @ no meio passa" 0 'gh pr merge 5 --squash --author-email nome@dominio.test'

# Caso (by): R18 (auditor, 16a revisao, lote 3, 2026-09-04) — `source fechar.sh`
# executa um ARQUIVO opaco ao parser; mesma postura conservadora que
# `bash x.sh` (sem `-c`) ja recebe do laco W1 — exit 2.
echo
echo "== (by) source fechar.sh → exit 2 (R18, arquivo que fecha Issue) =="
printf 'gh issue close 12\n' > "$SBP/fechar.sh"
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"source fechar.sh"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-by"
EXIT_BY=$?
[ $EXIT_BY -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BY)"

# Rodada 19 (lote 3): injeção de comando via `ref` cru de `gh pr merge` —
# reproduzido pela janela principal em caixa de areia com `gh.cmd` de
# mentira: `executar("gh", ["pr","view", ref, ...])` liga `shell:true`
# porque o `gh` resolvido termina em `.cmd`, e `spawnSync(arquivo.cmd, args,
# {shell:true})` NÃO escapa os elementos do array contra os metacaracteres
# do `cmd.exe` no Windows — o hook que existe para só LER executava texto
# arbitrário.

# Caso (bz1): `gh pr merge "5 & echo INJETADO > pwned.txt" --squash` → exit 2
# (D16 valida o `ref` antes de chamar `gh pr view`) E nenhum arquivo novo
# aparece na caixa de areia — o caso só vale provando isso, não só o exit
# code (uma trava que bloqueia por acidente, mas ainda deixa o `executar`
# rodar o texto injetado depois, não provaria nada).
echo
echo "== (bz1) gh pr merge com ref carregando injeção de comando → exit 2, NADA criado no disco =="
# Snapshot ANTES/DEPOIS do diretório da caixa de areia — a saída de erro
# do próprio teste vai para uma variável (não para um arquivo DENTRO de
# $SBP), para o snapshot não confundir artefato do teste com prova real.
LISTA_ANTES_BZ1="$(ls -1 "$SBP" | sort)"
ERR_BZ1="$(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge \"5 & echo INJETADO > pwned.txt\" --squash"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs" 2>&1 1>/dev/null
)"
EXIT_BZ1=$?
[ $EXIT_BZ1 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BZ1)"
LISTA_DEPOIS_BZ1="$(ls -1 "$SBP" | sort)"
if [ "$LISTA_ANTES_BZ1" = "$LISTA_DEPOIS_BZ1" ]; then
  test_ok "nenhum arquivo novo na caixa de areia (diretório idêntico antes/depois)"
else
  test_fail "a caixa de areia mudou — diff:
$(diff <(echo "$LISTA_ANTES_BZ1") <(echo "$LISTA_DEPOIS_BZ1"))"
fi
[ -f "$SBP/pwned.txt" ] && test_fail "pwned.txt foi criado (injeção funcionou!)" || test_ok "pwned.txt não existe"

# Caso (bz2): mesmo ataque, mas colado ao ref numérico (sem espaço, sem
# aspas na CLI de verdade — `gh pr merge 5&echo...`); confere que a defesa
# não depende do atacante ter usado espaço/aspas de um jeito específico.
echo
echo "== (bz2) gh pr merge com ref '5' + metacaractere colado → exit 2, NADA criado no disco =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge \"5&echo INJETADO2>pwned2.txt\" --squash"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bz2"
EXIT_BZ2=$?
[ $EXIT_BZ2 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_BZ2)"
[ -f "$SBP/pwned2.txt" ] && test_fail "pwned2.txt foi criado (injeção funcionou!)" || test_ok "pwned2.txt não existe"

# Caso (bz3, regressão): `gh pr merge 5 --squash` (ref numérico limpo, sem
# marcador na descrição real do PR) continua funcionando como antes do
# conserto — exit 0, ninguém fica bloqueado por engano.
echo
echo "== (bz3) gh pr merge 5 --squash com ref limpo → continua passando (regressão) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_BODY="sem palavra-chave de fechamento"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge 5 --squash"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bz3"
EXIT_BZ3=$?
[ $EXIT_BZ3 -eq 0 ] && test_ok "exit 0 (não regrediu)" || test_fail "exit code (foi $EXIT_BZ3)"

# Caso (bz4, regressão): branch conservador (letras/números/./-/_//) como ref
# continua sendo aceito e verificado normalmente — a validação de D16 não
# pode recusar um nome de branch legítimo.
echo
echo "== (bz4) gh pr merge com ref de branch (fluxo/guardas) → barra pela forma: só número ou URL (#496, Q1) =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  export GH_PR_VIEW_BODY="Closes #321"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge fluxo/guardas --squash"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-bz4"
EXIT_BZ4=$?
[ $EXIT_BZ4 -eq 2 ] && grep -q "número ou URL" "$SBP/err-bz4" && test_ok "exit 2 pela forma (branch fora da lista)" || test_fail "exit code/mensagem (foi $EXIT_BZ4: $(head -c 200 "$SBP/err-bz4"))"

# Caso (bz5): causa raiz — `executar()` de resolver-executavel.cjs recusa
# QUALQUER argumento com metacaractere de cmd.exe quando o alvo é .cmd/.bat,
# mesmo chamado diretamente (sem passar pela validação de `ref` do gate) —
# é a defesa em profundidade que o briefing pede ("os dois lados, porque a
# causa raiz é o executar"). Chamador real: `verificarComandoGh` (caso c),
# `hooks/gate-fechar-issue.cjs:~488` —
# `executar("gh", ["pr","view", ref, "--json","body"], ...)`.
echo
echo "== (bz5) causa raiz: executar() recusa argumento com metacaractere de cmd.exe =="
(
  export PATH="$SBP/bin:$PATH"
  cd "$SBP"
  node -e "
    const { executar } = require('$SRC_WIN/hooks/lib/resolver-executavel.cjs');
    const fs = require('fs');
    const antes = fs.existsSync('pwned3.txt');
    const r = executar('gh', ['pr','view','5 & echo INJETADO3 > pwned3.txt','--json','body']);
    const depois = fs.existsSync('pwned3.txt');
    console.log(JSON.stringify({ status: r.status, antes, depois }));
  "
) > "$SBP/out-bz5" 2>"$SBP/err-bz5"
RESULT_BZ5="$(cat "$SBP/out-bz5")"
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) echo "$RESULT_BZ5" | grep -q '"depois":false' && test_ok "pwned3.txt não foi criado (executar recusou antes do spawnSync)" || test_fail "pwned3.txt foi criado ou saída inesperada ($RESULT_BZ5)"
    echo "$RESULT_BZ5" | grep -q '"status":1' && test_ok "executar() devolveu status != 0 para o argumento malicioso" || test_fail "status inesperado ($RESULT_BZ5)" ;;
  *) echo "$RESULT_BZ5" | grep -q '"depois":false' || test_fail "pwned3.txt foi criado ou saída inesperada ($RESULT_BZ5)"
    echo "  so-windows bz5: a recusa por metacaractere de cmd.exe vale so para alvo .cmd/.bat; em Linux o alvo e o gh sem extensao" ;;
esac

# Caso (bz6, contraprova de super-bloqueio): mesmo `executar()`, ref limpo
# (sem metacaractere) continua indo até o `gh.cmd` de mentira e voltando
# status 0 — a recusa é ESPECÍFICA do metacaractere, não de qualquer ref.
echo
echo "== (bz6) contraprova: executar() com ref limpo ('5') continua chamando gh normalmente =="
(
  export PATH="$SBP/bin:$PATH"
  cd "$SBP"
  node -e "
    const { executar } = require('$SRC_WIN/hooks/lib/resolver-executavel.cjs');
    const r = executar('gh', ['pr','view','5','--json','body']);
    console.log(JSON.stringify({ status: r.status }));
  "
) > "$SBP/out-bz6" 2>"$SBP/err-bz6"
RESULT_BZ6="$(cat "$SBP/out-bz6")"
echo "$RESULT_BZ6" | grep -q '"status":0' && test_ok "ref limpo continua funcionando (status 0)" || test_fail "ref limpo quebrou ($RESULT_BZ6)"

# R21 (rodada 15, lote 4, 2026-09-04): `desempacotarWrapperDeString` tratava
# QUALQUER token que nao comeca com `-`/`+` como ilegivel (W1 conservador). Mas
# um arquivo de script (tipo `bash testa-config.sh`) NAO e ilegivel — e igual
# a `node x.cjs`, `./script.sh`, que ninguem bloqueia. O token ali e um CAMINHO
# de script, nao conteudo encapsulado, e deve sair como `{ interno: null, ilegivel: false }`.

# Caso (ca): `bash hooks/testa-config.sh` → exit 0 (script nao e ilegivel)
echo
echo "== (ca) bash hooks/testa-config.sh → exit 0 (R21, script arquivo, nao string) =="
mkdir -p "$SBP/hooks"
cat > "$SBP/hooks/testa-config.sh" <<'SCRIPT'
#!/bin/bash
echo "config test"
exit 0
SCRIPT
chmod +x "$SBP/hooks/testa-config.sh"
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash hooks/testa-config.sh"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ca"
EXIT_CA=$?
[ $EXIT_CA -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CA)"

# Caso (cb): `bash -c "gh issue close 12"` → exit 2 (string COM comando barrado continua ilegivel)
echo
echo "== (cb) bash -c \"gh issue close 12\" → exit 2 (R21, contraprova: -c com gh issue close) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash -c \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cb"
EXIT_CB=$?
[ $EXIT_CB -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CB)"

# Caso (cc): `sh scripts/x.sh` → exit 0 (script arquivo via sh)
echo
echo "== (cc) sh scripts/x.sh → exit 0 (R21, sh + script) =="
mkdir -p "$SBP/scripts"
cat > "$SBP/scripts/x.sh" <<'SCRIPT'
#!/bin/sh
echo "test"
exit 0
SCRIPT
chmod +x "$SBP/scripts/x.sh"
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"sh scripts/x.sh"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-cc"
EXIT_CC=$?
[ $EXIT_CC -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CC)"

	# D17 (2026-09-04): palavras-chave falsas em português
	# Casos de teste para detectar quando a constante FALSA_CHAVE é desativada

	# Caso (cd): `gh pr create --body "Fecha #73"` (falsa chave) → exit 2
	echo
	echo "== (cd) gh pr create --body \"Fecha #73\" → exit 2 (falsa chave português) =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"Fecha #73\""}}'
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cd"
	EXIT_CD=$?
	[ $EXIT_CD -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CD)"
	ERR_CD="$(cat "$SBP/err-cd")"
	echo "$ERR_CD" | grep -q "não é palavra-chave do GitHub" && test_ok "mensagem menciona que não é reconhecida" || test_fail "mensagem incorreta"

	# Caso (ce): `gh issue create --body "Encerra #99"` (falsa chave) → exit 2
	echo
	echo "== (ce) gh issue create --body \"Encerra #99\" → exit 2 (falsa chave português) =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh issue create --title test --body \"Encerra #99\""}}'
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-ce"
	EXIT_CE=$?
	[ $EXIT_CE -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CE)"

	# Caso (cf): `gh issue comment 73 --body "Conclui #73"` (falsa chave) → exit 2
	echo
	echo "== (cf) gh issue comment --body \"Conclui #73\" → exit 2 (falsa chave português) =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh issue comment 73 --body \"Conclui #73\""}}'
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cf"
	EXIT_CF=$?
	[ $EXIT_CF -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CF)"

	# Caso (cg): `gh pr create --body "Segue #73"` (palavra neutra, sem falsa chave) → exit 0
	echo
	echo "== (cg) gh pr create --body \"Segue #73\" → exit 0 (referência neutra, sem falsa chave) =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"Segue #73\""}}'
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cg"
	EXIT_CG=$?
	[ $EXIT_CG -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CG)"

	# Caso (ch): `gh pr create --body "Resolvida #88"` (falsa chave) → exit 2
	echo
	echo "== (ch) gh pr create --body \"Resolvida #88\" → exit 2 (falsa chave português) =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"Resolvida #88\""}}'
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-ch"
	EXIT_CH=$?
	[ $EXIT_CH -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CH)"


	# Caso (ci): o artigo entre o verbo e o numero. "Fecha a #73" e portugues tao
	# comum quanto "Fecha #73", o GitHub nao reconhece nenhum dos dois, e ate a
	# revisao do lote 4 a regex exigia o `#` colado no verbo — a primeira forma
	# passava calada e a Issue ficava aberta em silencio.
	echo
	echo "== (ci) gh pr create --body \"Fecha a #73\" -> exit 2 (falsa chave com artigo) =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"Fecha a #73\""}}'
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-ci"
	EXIT_CI=$?
	[ $EXIT_CI -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CI)"

	# Caso (cj): wrapper conhecido com o comando numa VARIAVEL. D17 autorizou
	# parar de chamar de ilegivel a execucao de um ARQUIVO (`bash roda.sh`), que e
	# um caminho literal e legivel. Variavel nao resolvida nao e caminho: e
	# justamente o que ninguem consegue ler, e para wrapper conhecido nao existe a
	# rede de seguranca textual atras. Achado na revisao do lote 4: `bash -c` com
	# aspas barrava e a mesma variavel sem `-c` passava.
	echo
	echo "== (cj) bash \$CMD -> exit 2 (variavel nao resolvida continua ilegivel) =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash $CMD"}}'
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cj"
	EXIT_CJ=$?
	[ $EXIT_CJ -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CJ)"

	# Contraprova (ck): o caminho de arquivo literal, que e o que D17 liberou,
	# continua passando. Sem ela o conserto acima viraria a volta do bloqueio
	# inteiro, e o defeito que D17 fechou voltaria.
	echo
	echo "== (ck) bash roda.sh -> exit 0 (caminho de arquivo continua legivel) =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash roda.sh"}}'
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-ck"
	EXIT_CK=$?
	[ $EXIT_CK -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CK)"

	# Caso (cl): parametro posicional dentro do wrapper. `$1` e tao ilegivel
	# quanto `$VAR`, e a classe de caracteres da checagem nao tinha digito — a
	# forma escapava. Lacuna apontada na revisao de 2026-09-05, na mesma linha que
	# D22 tocou.
	#
	# O comando interno e inofensivo de proposito. Com `gh issue close $1` la
	# dentro o caso saia exit 2 nos dois sentidos — barrado por ser `gh issue
	# close` quando legivel, barrado por ser ilegivel quando nao. Verde sob
	# mutacao, medindo nada: a catraca pegou isso na primeira rodada.
	echo
	echo "== (cl) bash -c com parametro posicional -> exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash -c \"echo $1\""}}'
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cl"
	EXIT_CL=$?
	[ $EXIT_CL -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CL)"

	# D1 (zerar-issues-3): casos novos de heredoc
	echo
	echo "== NOVOS CASOS DE HEREDOC (D1) =="

	# Caso (cm): cat > d.md <<'EOF' com (x). → exit 0
	echo
	echo "== (cm) cat <<'EOF' com (x). → exit 0 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat > d.md <<'EOF'\\n(x).\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cm"
	EXIT_CM=$?
	[ $EXIT_CM -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CM)"

	# Caso (cn): cat <<'EOF' com (x). O que → exit 0
	echo
	echo "== (cn) cat <<'EOF' com (x). O que → exit 0 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat > d.md <<'EOF'\\n(x). O que\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cn"
	EXIT_CN=$?
	[ $EXIT_CN -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CN)"

	# Caso (co): cat <<'EOF' com (x). o que (minuscula) → exit 0
	echo
	echo "== (co) cat <<'EOF' com (x). o que → exit 0 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat > d.md <<'EOF'\\n(x). o que\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-co"
	EXIT_CO=$?
	[ $EXIT_CO -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CO)"

	# Caso (cp): cat <<'EOF' com (x) ; . O que → exit 0
	echo
	echo "== (cp) cat <<'EOF' com (x) ; . O que → exit 0 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat > d.md <<'EOF'\\n(x) ; . O que\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cp"
	EXIT_CP=$?
	[ $EXIT_CP -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CP)"

	# Caso (cq): Medido em 2026-09-12 (folga de 2 B). Ele sobe. → exit 0
	echo
	echo "== (cq) cat <<'EOF' com folga de 2 B → exit 0 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat > d.md <<'EOF'\\nMedido em 2026-09-12 (folga de 2 B). Ele sobe.\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cq"
	EXIT_CQ=$?
	[ $EXIT_CQ -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CQ)"

	# Caso (cr): delimitador com aspas duplas → exit 0
	echo
	echo "== (cr) delimitador com aspas duplas → exit 0 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:'cat > d.md <<\"EOF\"\\nMedido em 2026-09-12 (folga de 2 B). Ele sobe.\\nEOF'}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cr"
	EXIT_CR=$?
	[ $EXIT_CR -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CR)"

	# Caso (cs): heredoc nu (sem aspas) → exit 0
	echo
	echo "== (cs) heredoc nu (sem aspas) → exit 0 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat > d.md <<EOF\\nMedido em 2026-09-12 (folga de 2 B). Ele sobe.\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cs"
	EXIT_CS=$?
	[ $EXIT_CS -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CS)"

	# Caso (ct): cat <<'EOF' com corpo contendo gh issue close 12 → exit 2.
	# Sétima revisão (2026-09-13): o corpo é dado para a ESTRUTURA (não vira
	# segmento, `).` não é subshell), mas o texto ainda é varrido pelos
	# padrões diretos do gate — o corpo pode ser executado por caminhos que
	# o gate não rastreia (arquivo rodado depois, while read, mapfile), e a
	# main barrava este caso. Antes desta revisão o caso esperava 0.
	echo
	echo "== (ct) cat <<'EOF' com gh issue close literal no corpo → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<'EOF'\\ngh issue close 12\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-ct"
	EXIT_CT=$?
	[ $EXIT_CT -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CT)"

	# Caso (cu): bash <<'EOF' com corpo contendo gh issue close 12 → exit 2 (bash executa)
	echo
	echo "== (cu) bash <<'EOF' com gh inside → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"bash <<'EOF'\\ngh issue close 12\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cu"
	EXIT_CU=$?
	[ $EXIT_CU -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CU)"

	# Caso (cv): bash -c com gh issue close continua bloqueado → exit 2
	echo
	echo "== (cv) bash -c com gh issue close → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash -c \"gh issue close 12\""}}'
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cv"
	EXIT_CV=$?
	[ $EXIT_CV -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CV)"

	# Caso (cw): heredoc sem linha de fechamento (EOF nunca aparece) → exit 0
	echo
	echo "== (cw) heredoc sem fechamento → exit 0 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<'EOF'\\n(x). texto sem fechamento\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cw"
	EXIT_CW=$?
	[ $EXIT_CW -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_CW)"

	# Caso (cx): gh FORA do heredoc após o EOF deve bloquear → exit 2
	echo
	echo "== (cx) gh depois do heredoc → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<'EOF'\\n(x). texto\\nEOF\\ngh issue close 12\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cx"
	EXIT_CX=$?
	[ $EXIT_CX -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CX)"

	# Revisão do zerar-issues-3 (2026-09-13): o resto da LINHA do heredoc é
	# comando, roda antes do corpo, e a primeira versão da D1 o engolia.
	# Caso (cy): cat <<EOF; gh issue close 12 na mesma linha → exit 2
	echo
	echo "== (cy) gh na mesma linha do heredoc, apos ';' → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<EOF; gh issue close 12\\n(x). corpo\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cy"
	EXIT_CY=$?
	[ $EXIT_CY -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CY)"

	# Caso (cz): cat <<EOF && gh issue close 12 → exit 2
	echo
	echo "== (cz) gh na mesma linha do heredoc, apos '&&' → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<EOF && gh issue close 12\\n(x). corpo\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-cz"
	EXIT_CZ=$?
	[ $EXIT_CZ -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_CZ)"

	# Caso (da): cat <<'EOF' | gh pr create --body "closes #999" (sem evidência) → exit 2
	echo
	echo "== (da) heredoc entubado em gh pr create com closes sem evidencia → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<'EOF' | gh pr create --body \\\"closes #999\\\"\\n(x). corpo\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-da"
	EXIT_DA=$?
	[ $EXIT_DA -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DA)"

	# Segunda revisão do zerar-issues-3 (2026-09-13): com `<<-` o bash tira as
	# TABs da linha de fechamento — `\tEOF` fecha o heredoc de verdade, e o
	# `gh` da linha seguinte roda. A comparação exata lia tudo como corpo.
	# Caso (db): cat <<-EOF, fechamento com TAB, gh depois → exit 2
	echo
	echo "== (db) <<-EOF fechado por linha com TAB, gh depois → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<-EOF\\n\\tcorpo\\n\\tEOF\\ngh issue close 12\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-db"
	EXIT_DB=$?
	[ $EXIT_DB -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DB)"

	# Caso (dc): cat <<-'EOF' com prosa indentada por TAB e fechamento com TAB → exit 0
	echo
	echo "== (dc) <<-'EOF' com prosa (x). indentada e fechamento com TAB → exit 0 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat > d.md <<-'EOF'\\n\\t\\t(x). Ele sobe.\\n\\t\\tEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-dc"
	EXIT_DC=$?
	[ $EXIT_DC -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_DC)"

	# Terceira revisão do zerar-issues-3 (2026-09-13): `<<<` é here-string, não
	# heredoc — a string vem na mesma linha, não há fechamento, e a linha
	# seguinte é comando novo. O gate lia `<bar` como delimitador que nunca
	# fecha e engolia o `gh`.
	# Caso (dd): cat <<<bar, gh na linha seguinte → exit 2
	echo
	echo "== (dd) here-string <<< seguido de gh na linha seguinte → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<<bar\\ngh issue close 12\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-dd"
	EXIT_DD=$?
	[ $EXIT_DD -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DD)"

	# Quarta revisão do zerar-issues-3 (2026-09-13): here-string dirigido a um
	# interpretador é script, como o heredoc de `bash <<EOF`.
	# Caso (de): bash <<<'gh issue close 12' → exit 2
	echo
	echo "== (de) bash <<<'gh issue close 12' → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"bash <<<'gh issue close 12'\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-de"
	EXIT_DE=$?
	[ $EXIT_DE -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DE)"

	# Caso (df): cat <<<'gh issue close 12' → exit 2 (oitava revisão: o texto do
	# here-string para sumidouro entra na varredura direta, como o corpo de
	# heredoc — `> s.sh` + `bash s.sh` executa; antes o caso esperava 0)
	echo
	echo "== (df) cat <<<'gh issue close 12' (texto com padrao direto) → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<<'gh issue close 12'\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-df"
	EXIT_DF=$?
	[ $EXIT_DF -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DF)"

	# Quinta revisão do zerar-issues-3 (2026-09-13): o interpretador pode vir
	# atrás de um wrapper que repassa stdin; o primeiro token era `env`, não
	# batia na lista, e o corpo virava dado (na main esses casos saíam 2).
	# Caso (dg): env bash <<'EOF' com gh no corpo → exit 2
	echo
	echo "== (dg) env bash <<'EOF' com gh issue close no corpo → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"env bash <<'EOF'\\ngh issue close 12\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-dg"
	EXIT_DG=$?
	[ $EXIT_DG -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DG)"

	# Caso (dh): timeout 5 bash <<<'gh issue close 12' → exit 2
	echo
	echo "== (dh) timeout 5 bash <<<'gh issue close 12' → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"timeout 5 bash <<<'gh issue close 12'\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-dh"
	EXIT_DH=$?
	[ $EXIT_DH -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DH)"

	# Caso (di): bash <<<gh\ issue\ close\ 12 (palavra nua com escapes) → exit 2
	echo
	echo "== (di) here-string nu com espacos escapados para bash → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"bash <<<gh\\\\ issue\\\\ close\\\\ 12\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-di"
	EXIT_DI=$?
	[ $EXIT_DI -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DI)"

	# Caso (dj): env cat <<'EOF' com gh literal no corpo → exit 2 (texto varrido; sétima revisão — antes esperava 0)
	echo
	echo "== (dj) env cat <<'EOF' com gh issue close literal no corpo → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"env cat <<'EOF'\\ngh issue close 12\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-dj"
	EXIT_DJ=$?
	[ $EXIT_DJ -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DJ)"

	# Sexta revisão do zerar-issues-3 (2026-09-13): o corpo é script se a
	# LINHA do heredoc tem interpretador em qualquer posição — agrupamento e
	# pipe para interpretador nu não têm `bash` como dono do `<<`.
	# Caso (dk): (bash) <<'EOF' com gh no corpo → exit 2
	echo
	echo "== (dk) (bash) <<'EOF' com gh issue close no corpo → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"(bash) <<'EOF'\\ngh issue close 12\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-dk"
	EXIT_DK=$?
	[ $EXIT_DK -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DK)"

	# Caso (dl): cat <<'EOF' | bash com gh no corpo → exit 2
	echo
	echo "== (dl) cat <<'EOF' | bash com gh issue close no corpo → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<'EOF' | bash\\ngh issue close 12\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-dl"
	EXIT_DL=$?
	[ $EXIT_DL -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DL)"

	# Caso (dm): cat <<'EOF' > d.md com prosa continua dado → exit 0
	echo
	echo "== (dm) cat <<'EOF' > d.md com prosa (x). → exit 0 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<'EOF' > d.md\\n(x). Ele sobe.\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-dm"
	EXIT_DM=$?
	[ $EXIT_DM -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_DM)"

	# Sétima revisão do zerar-issues-3 (2026-09-13): continuação de linha e
	# corpos executados por caminhos que o gate não rastreia.
	# Caso (dn): cat <<'EOF' \ + | bash na linha seguinte (linha lógica) → exit 2
	echo
	echo "== (dn) cat <<'EOF' com continuacao \\ e | bash na linha de baixo → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<'EOF' \\\\\\\\\\n| bash\\ngh issue close 12\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-dn"
	EXIT_DN=$?
	[ $EXIT_DN -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DN)"

	# Caso (do): corpo gravado em arquivo e executado na linha seguinte → exit 2 (texto varrido)
	echo
	echo "== (do) cat <<'EOF' > s.sh + bash s.sh na linha seguinte → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<'EOF' > s.sh\\ngh issue close 12\\nEOF\\nbash s.sh\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-do"
	EXIT_DO=$?
	[ $EXIT_DO -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DO)"

	# Caso (dp): while read executando cada linha do corpo → exit 2 (texto varrido)
	echo
	echo "== (dp) while read -r l; do \$l; done <<'EOF' com gh no corpo → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"while read -r l; do \$l; done <<'EOF'\\ngh issue close 12\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-dp"
	EXIT_DP=$?
	[ $EXIT_DP -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DP)"

	# Caso (dq): prosa que MENCIONA o gate sem a sequência completa → exit 0
	echo
	echo "== (dq) prosa 'a sequencia gh issue e barrada' + \$(ls) + crase → exit 0 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat > x.md <<'EOF'\\nO gate le a sequencia gh issue e barra; saida de \$(ls) e \\\`pwd\\\` (x). fim\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-dq"
	EXIT_DQ=$?
	[ $EXIT_DQ -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_DQ)"

	# Caso (dr): comentário shell no corpo com a sequência → exit 0 (mesma regra da W2)
	echo
	echo "== (dr) '# gh issue close 12' comentado no corpo → exit 0 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat > x.md <<'EOF'\\n# gh issue close 12 comentado\\nEOF\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-dr"
	EXIT_DR=$?
	[ $EXIT_DR -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_DR)"

	# Oitava revisão do zerar-issues-3 (2026-09-13): here-string gravado em
	# arquivo e executado na linha seguinte — o texto do here-string entra na
	# varredura direta, como o corpo de heredoc.
	# Caso (ds): cat <<<'gh issue close 12' > s.sh + bash s.sh → exit 2
	echo
	echo "== (ds) cat <<<'gh issue close 12' > s.sh + bash s.sh → exit 2 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<<'gh issue close 12' > s.sh\\nbash s.sh\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-ds"
	EXIT_DS=$?
	[ $EXIT_DS -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DS)"

	# Caso (dt): here-string de prosa para arquivo → exit 0
	echo
	echo "== (dt) cat <<<'Medido (x). Ele sobe.' > d.md → exit 0 =="
	(
	  export PATH="$SBP/bin:$PATH"
	  PAYLOAD=$(node -e "console.log(JSON.stringify({cwd:'$SBP_WIN',tool_name:'Bash',tool_input:{command:\"cat <<<'Medido (x). Ele sobe.' > d.md\"}}))")
	  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
	) 2>"$SBP/err-dt"
	EXIT_DT=$?
	[ $EXIT_DT -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_DT)"

# bypass por palavra reservada (#309): `posicaoDeComando` (tokens-comando.cjs)
# nao pulava palavra reservada do shell (`do`/`then`/`else`/`elif`/`while`/
# `until`/`if`/`!`) antes de um wrapper de string — a busca parava NA PROPRIA
# palavra reservada (nao e atribuicao nem wrapper conhecido), e o `bash -c
# "gh issue close 12"` logo depois nunca era desempacotado. `{`/`(` ja saiam
# exit 2 sem mudanca nenhuma (medido): `segmentosParaGate` os consome como
# fronteira de SEGMENTO antes da tokenizacao — entram aqui so como controle.
echo
echo "== (du) for t in x; do bash -c \"gh issue close 12\"; done → exit 2 (bypass por palavra reservada #309, do) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"for t in x; do bash -c \"gh issue close 12\"; done"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-du"
EXIT_DU=$?
[ $EXIT_DU -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DU)"

echo
echo "== (dv) if true; then bash -c \"gh issue close 12\"; fi → exit 2 (bypass por palavra reservada #309, then) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"if true; then bash -c \"gh issue close 12\"; fi"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-dv"
EXIT_DV=$?
[ $EXIT_DV -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DV)"

echo
echo "== (dw) while true; do bash -c \"gh issue close 12\"; done → exit 2 (bypass por palavra reservada #309, while/do) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"while true; do bash -c \"gh issue close 12\"; done"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-dw"
EXIT_DW=$?
[ $EXIT_DW -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DW)"

echo
echo "== (dx) ! bash -c \"gh issue close 12\" → exit 2 (bypass por palavra reservada #309, !) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"! bash -c \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-dx"
EXIT_DX=$?
[ $EXIT_DX -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DX)"

echo
echo "== (dy) { bash -c \"gh issue close 12\"; } → exit 2 (bypass por palavra reservada #309, controle: ja passava) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"{ bash -c \"gh issue close 12\"; }"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-dy"
EXIT_DY=$?
[ $EXIT_DY -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_DY)"

echo
echo "== (dz) if true; then gh issue view 12; fi → exit 0 (regressao: view continua liberado atras de reservada) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"if true; then gh issue view 12; fi"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-dz"
EXIT_DZ=$?
[ $EXIT_DZ -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_DZ)"

# (#309) bash "$t" como ultimo argumento: variavel citada com aspas DUPLAS,
# sozinha, como ULTIMO argumento (redirecionamento nao conta), e um CAMINHO
# DE SCRIPT — mesmo tratamento que `bash ./script.sh` ja recebe (D17). Antes
# deste conserto `contemConstrucaoIlegivel` marcava `"$t"` como ilegivel pela
# MESMA regra que pega `bash $CMD` (variavel de verdade, nao resolvida) —
# falso positivo diario: `for t in $(...); do bash "$t"; done` e o padrao
# real usado para rodar as proprias baterias deste repo. Mais argumento
# depois da variavel citada (`bash "$t" x`), ou variavel SEM aspas
# (`bash $t`), continuam ilegivel — a variavel ali pode ser qualquer coisa,
# inclusive um `-c` escondido.
echo
echo '== (fa) for t in $(grep -lE "CHANGELOG|badge|plugin.json" scripts/testa-*.sh hooks/testa-*.sh); do bash "$t"; done → exit 0 ((#309) bash "$t" como ultimo argumento) =='
(
  export PATH="$SBP/bin:$PATH"
  CMD_FA='for t in $(grep -lE "CHANGELOG|badge|plugin\.json" scripts/testa-*.sh hooks/testa-*.sh); do bash "$t"; done'
  PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$CMD_FA")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fa"
EXIT_FA=$?
[ $EXIT_FA -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_FA)"

echo
echo '== (fb) bash "$t" → exit 0 ((#309) bash "$t" como ultimo argumento) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash \"$t\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fb"
EXIT_FB=$?
[ $EXIT_FB -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_FB)"

echo
echo '== (fc) bash "${t}" → exit 0 ((#309) bash "$t" como ultimo argumento) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash \"${t}\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fc"
EXIT_FC=$?
[ $EXIT_FC -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_FC)"

echo
echo '== (fd) bash "$t" 2>&1 → exit 0 ((#309) bash "$t" como ultimo argumento) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash \"$t\" 2>&1"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fd"
EXIT_FD=$?
[ $EXIT_FD -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_FD)"

echo
echo '== (fe) bash "$t" > log → exit 0 ((#309) bash "$t" como ultimo argumento) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash \"$t\" > log"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fe"
EXIT_FE=$?
[ $EXIT_FE -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_FE)"

echo
echo '== (ff) bash "$f" "gh issue close 12" → exit 2 ((#309) bash "$t" como ultimo argumento, mais argumento depois) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash \"$f\" \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ff"
EXIT_FF=$?
[ $EXIT_FF -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FF)"

echo
echo '== (fg) bash $t → exit 2 ((#309) bash "$t" como ultimo argumento, sem aspas) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash $t"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fg"
EXIT_FG=$?
[ $EXIT_FG -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FG)"

echo
echo '== (fh) bash "$t" x → exit 2 ((#309) bash "$t" como ultimo argumento, mais argumento depois) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash \"$t\" x"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fh"
EXIT_FH=$?
[ $EXIT_FH -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FH)"

echo
echo '== (fi) for t in x; do bash -c "gh issue close 12"; done → exit 2 ((#309) bash "$t" como ultimo argumento, controle T1) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"for t in x; do bash -c \"gh issue close 12\"; done"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fi"
EXIT_FI=$?
[ $EXIT_FI -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FI)"

# coproc (#309, revisao): mesmo bypass de `posicaoDeComando` que do/then/else/
# elif/while/until/if/! ja tinham — `coproc bash -c "..."` (sem nome) fazia
# a busca parar na propria palavra reservada, sem ver o `bash -c` depois.
# Medido na revisao de 2026-09-22: exit 0 antes de `coproc` entrar em
# PALAVRAS_RESERVADAS. Achado 1 da revisao.
echo
echo '== (fj) coproc bash -c "gh issue close 12" → exit 2 (coproc (#309, revisao)) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"coproc bash -c \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fj"
EXIT_FJ=$?
[ $EXIT_FJ -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FJ)"

# parametro especial (#309, revisao): `contemConstrucaoIlegivel` nao tratava
# `$@`/`$*`/`$#`/`$?`/`$$`/`$!`/`$-` como variavel — so identificador
# (`[A-Za-z_{0-9]`) entrava na classe. `set -- -c "gh issue close 12"; bash
# "$@"`, `bash "$*"`, `eval "$@"` e `eval $@` saiam exit 0 (ilegivel nunca
# detectado). Medido na revisao de 2026-09-22, antes do conserto: exit 0 nos
# quatro. `ehVariavelCitadaFinal` continua so aceitando `"$nome"`/`"${nome}"`
# (identificador), entao `"$@"`/`"$*"` nunca viram caminho de script por
# aquele ramo — ficam ilegivel, que bloqueia aqui. Achado 2 da revisao.
echo
echo '== (fk) set -- -c "gh issue close 12"; bash "$@" → exit 2 (parametro especial (#309, revisao)) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"set -- -c \"gh issue close 12\"; bash \"$@\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fk"
EXIT_FK=$?
[ $EXIT_FK -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FK)"

echo
echo '== (fl) bash "$*" → exit 2 (parametro especial (#309, revisao)) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash \"$*\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fl"
EXIT_FL=$?
[ $EXIT_FL -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FL)"

echo
echo '== (fm) eval "$@" → exit 2 (parametro especial (#309, revisao)) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"eval \"$@\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fm"
EXIT_FM=$?
[ $EXIT_FM -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FM)"

echo
echo '== (fn) eval $@ → exit 2 (parametro especial (#309, revisao), sem aspas) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"eval $@"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fn"
EXIT_FN=$?
[ $EXIT_FN -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FN)"

echo
echo '== (fo) bash "$t" → exit 0 continua (parametro especial (#309, revisao), regressao: caminho de script nao vira ilegivel) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash \"$t\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fo"
EXIT_FO=$?
[ $EXIT_FO -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_FO)"

# |& (#309, achado 1, revisao 2): bash usa `|&` como atalho de `2>&1 |` — liga
# stderr ao pipe seguinte, nao e "OU" como `||`. A fronteira de segmento ja
# tratava `|` sozinho como divisor incondicional (junto com `;`, `\n`, `(`,
# `)`, `{`, `}`); o `&` de `|&` sobrava e virava o PRIMEIRO TOKEN do segmento
# seguinte, tirando `bash -c "..."` da posicao de comando. Medido na revisao
# de 2026-09-22, antes do conserto: exit 0 — inclusive na origin/main.
echo
echo '== (fp) echo hi |& bash -c "gh issue close 12" → exit 2 (pipe com stderr (|&) (#309, revisao 2)) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"echo hi |& bash -c \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fp"
EXIT_FP=$?
[ $EXIT_FP -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FP)"

echo
echo '== (fq) echo a | grep b → exit 0 continua (pipe com stderr (|&) (#309, revisao 2), controle: | sozinho nao muda) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"echo a | grep b"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fq"
EXIT_FQ=$?
[ $EXIT_FQ -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_FQ)"

echo
echo '== (fr) echo a || echo b → exit 0 continua (pipe com stderr (|&) (#309, revisao 2), controle: || nao muda) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"echo a || echo b"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fr"
EXIT_FR=$?
[ $EXIT_FR -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_FR)"

echo
echo '== (fs) gh issue close 12 & → exit 2 continua (pipe com stderr (|&) (#309, revisao 2), controle: & no fim nao muda) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh issue close 12 &"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fs"
EXIT_FS=$?
[ $EXIT_FS -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FS)"

echo
echo '== (ft) sudo & gh issue close 12 → exit 2 continua (pipe com stderr (|&) (#309, revisao 2), controle: a & b nao muda) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"sudo & gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ft"
EXIT_FT=$?
[ $EXIT_FT -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FT)"

# Continuacao de linha (#309, achado 2, revisao 2): dentro da string que vira
# script de um wrapper (`bash -c "..."`), o bash colapsa CONTRABARRA+quebra-
# de-linha antes de rodar. `desempacota()` devolvia o LF literal dentro de
# `interno`, que depois vira fronteira de segmento em quem reprocessa
# `interno` (`segmentosParaGate` trata `\n` como divisor incondicional),
# partindo `gh issue` de `close 12` em dois segmentos que isolados nao
# bloqueiam. Medido na revisao de 2026-09-22, antes do conserto: exit 0 —
# inclusive na origin/main.
#
# Medido tambem (2026-09-22) para decidir o caso de aspas SIMPLES: via
# `spawnSync(["bash","-c",script])` com o argv montado sem NENHUM quoting de
# shell (contrabarra+LF chegando crua no argumento), o `bash -c` INTERNO
# colapsa do mesmo jeito — porque ele faz sua PROPRIA passada de tokenizacao
# sobre o script, independente de como a string chegou até ali. Um teste com
# arquivo (`bash -c 'echo A\<LF>B'` vs `bash -c "echo A\<LF>B"`) confirmou:
# os dois terminam executando "AB" merged. Por isso o colapso aqui NAO
# distingue aspas simples de aspas duplas — `bash -c 'gh issue \<LF>close
# 12'` tambem sai **2** abaixo, e nao "continua como hoje".
echo
echo '== (fu) bash -c "gh issue \<LF>close 12" → exit 2 (continuacao de linha dentro da string (#309, revisao 2), aspas duplas) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const cmd="bash -c \"gh issue "+String.fromCharCode(92)+"\n"+"close 12\"";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fu"
EXIT_FU=$?
[ $EXIT_FU -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FU)"

echo
echo '== (fv) bash -c "gh issue \<CRLF>close 12" → exit 2 (continuacao de linha dentro da string (#309, revisao 2), CRLF) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const cmd="bash -c \"gh issue "+String.fromCharCode(92)+"\r\n"+"close 12\"";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fv"
EXIT_FV=$?
[ $EXIT_FV -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FV)"

echo
echo "== (fw) bash -c 'gh issue \\<LF>close 12' → exit 2 (continuacao de linha dentro da string (#309, revisao 2), aspas SIMPLES — bash tambem colapsa na segunda passada, medido acima) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const cmd="bash -c \x27gh issue "+String.fromCharCode(92)+"\n"+"close 12\x27";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fw"
EXIT_FW=$?
[ $EXIT_FW -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FW)"

echo
echo '== (fx) bash -c "gh issue<LF>close 12" → exit 0 continua (continuacao de linha dentro da string (#309, revisao 2), controle: LF legitimo SEM contrabarra nao e continuacao) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const cmd="bash -c \"gh issue"+"\n"+"close 12\"";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fx"
EXIT_FX=$?
[ $EXIT_FX -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_FX)"

# Continuacao de linha NO TOPO, sem wrapper nenhum (tarefa 13, #309, revisao
# 2 — o buraco que a tarefa 12 deixou de fora, nomeado pelo proprio
# executor): o texto de NIVEL SUPERIOR nunca passava por colapso de
# continuacao de linha, so o INTERNO de um wrapper de string (bash -c "...")
# passava (`desempacota()`, tarefa 12). `\<LF>` cru fora de wrapper chegava
# intacto em `segmentosParaGate`, onde `\n` e fronteira de segmento
# incondicional — o comando partia em dois ANTES de qualquer coisa
# reconhecer o `gh`. Medido, ANTES deste conserto (2026-09-22, payload
# PreToolUse real, `gh` de sandbox): `gh issue \<LF>close 12` direto saia
# 0 — inclusive depois das tarefas 11 e 12.
echo
echo '== (fy) gh issue \<LF>close 12 → exit 2, sem wrapper (continuacao de linha no topo (#309, revisao 2)) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const cmd="gh issue "+String.fromCharCode(92)+"\n"+"close 12";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fy"
EXIT_FY=$?
[ $EXIT_FY -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_FY)"

echo
echo '== (fz) gh issue<LF>close 12 → exit 0 continua, sem wrapper (continuacao de linha no topo (#309, revisao 2), controle: LF legitimo SEM contrabarra nao e continuacao) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const cmd="gh issue"+"\n"+"close 12";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fz"
EXIT_FZ=$?
[ $EXIT_FZ -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_FZ)"

# Dentro de aspas SIMPLES no topo, o bash NAO colapsa (aspas simples sao
# literais de ponta a ponta, sem excecao para `\`) — medido com `bash
# arquivo.sh` real (2026-09-22): `echo 'a\<LF>b'` imprime "a\" e "b" em
# linhas separadas, a contrabarra e a quebra sobrevivem. Este comando nunca
# cita `gh`, entao o exit continua 0 antes e depois do conserto — o que este
# caso prova e que a colapsagem NAO mexe no conteudo citado com aspas
# simples (regressao: o colapso ingenuo, sem mascarar aspas simples,
# tambem sairia 0 aqui, mas mudaria o TEXTO — nao ha como este teste de
# exit-code sozinho flagrar isso; a garantia mora na medicao direta de
# `colapsaContinuacaoDeLinhaNoTopo`, documentada no proprio codigo).
echo
echo "== (fz2) echo 'a\\<LF>b' → exit 0 continua como esta, aspas simples no topo (continuacao de linha no topo (#309, revisao 2)) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const cmd="echo \x27a"+String.fromCharCode(92)+"\n"+"b\x27";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-fz2"
EXIT_FZ2=$?
[ $EXIT_FZ2 -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_FZ2)"

# continuacao de linha: paridade e aspas (#309, revisao 3)
#
# Tarefa 14: a versao anterior (regex cega + mascara de aspas simples por
# regex, tarefa 13) tinha dois defeitos, achados na revisao 3 — ver o
# docblock de `colapsaContinuacaoDeLinha` em tokens-comando.cjs para a
# explicacao completa do mecanismo (varredura caractere a caractere, estado
# de aspas, paridade de contrabarra).
echo
echo "== continuacao de linha: paridade e aspas (#309, revisao 3) =="

# (ha) REGRESSAO (achado 1): DUAS contrabarras antes do LF. No bash a
# primeira escapa a segunda (corrida par) — o LF sobra como fronteira de
# comando de VERDADE, nao continuacao. Medido (`spawnSync(["bash","-x",...])`,
# 2026-09-22): dois comandos rodam (`echo hi \` e `gh issue close 12`,
# xtrace com dois `+`). Na `origin/main` (antes da tarefa 13) isto ja saia
# **2** — a regex cega da tarefa 13 colapsava do mesmo jeito que UMA
# contrabarra, fundindo tudo num `echo ...` so e escondendo o `gh issue
# close 12`, saindo **0**. Este e o caso da tabela medida pela janela
# principal.
echo
echo "== (ha) echo hi \\\\<LF>gh issue close 12 → exit 2, duas contrabarras NAO colapsam (regressao da tarefa 13) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const B=String.fromCharCode(92);const cmd="echo hi "+B+B+"\n"+"gh issue close 12";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-ha"
EXIT_HA=$?
[ $EXIT_HA -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HA)"

# (hb) BURACO ANTIGO (achado 2): apostrofo solto DENTRO de aspas duplas
# (`it's`, `don't`). A mascara `/'[^']*'/g` da versao anterior casava o `'`
# de "it's" com o `'` de "don't" como se fosse um par de aspas simples de
# verdade, protegendo a contrabarra+LF do meio do colapso — o corpo do PR
# partia em duas linhas e `closes #42` nunca se formava. Ja saia **0** na
# `origin/main`, antes da tarefa 13 — nao e regressao, e buraco antigo.
echo
echo "== (hb) gh pr create --body \"it's done, closes \\<LF>#42, don't worry\" → exit 2, apostrofo solto em aspas duplas nao e aspa simples (buraco antigo) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const B=String.fromCharCode(92);const cmd="gh pr create --body \"it'"'"'s done, closes "+B+"\n"+"#42, don'"'"'t worry\"";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hb"
EXIT_HB=$?
[ $EXIT_HB -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HB)"

# (hc) controle: UMA contrabarra antes do LF continua colapsando (paridade
# impar) — mesmo comportamento de antes e depois da tarefa 14.
echo
echo "== (hc) echo hi \\<LF>gh issue close 12 → exit 2, uma contrabarra colapsa (controle, paridade impar) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const B=String.fromCharCode(92);const cmd="echo hi "+B+"\n"+"gh issue close 12";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hc"
EXIT_HC=$?
[ $EXIT_HC -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HC)"

# (hd) controle: TRES contrabarras antes do LF (paridade impar) tambem
# colapsam, e o colapso funde `gh issue close 12` dentro do argumento do
# `echo` anterior (`echo hi gh issue close 12`: o bash so imprime texto).
# Emenda de 2026-09-28 (#339): o exit era 0 so porque `gh` nao casava com
# `gh`; com a contrabarra tirada antes da comparacao, o caso cai na mesma
# politica de `echo hi gh issue close 12`, que o gate ja barrava (exit 2,
# medido na base) — a sequencia e barrada em qualquer posicao, por
# conservadorismo.
echo
echo "== (hd) echo hi \\\\\\<LF>gh issue close 12 → exit 2, tres contrabarras colapsam e fundem no echo (mesma politica de echo hi gh issue close 12) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const B=String.fromCharCode(92);const cmd="echo hi "+B+B+B+"\n"+"gh issue close 12";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hd"
EXIT_HD=$?
[ $EXIT_HD -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HD)"

# (he) controle: dentro de aspas SIMPLES de verdade a contrabarra+LF nunca
# colapsa, mesmo com o texto de `gh issue close` dentro — mas como esta tudo
# citado como argumento de `echo`, nunca vira invocacao de `gh` de qualquer
# jeito (o que este caso prova e que o colapso nao corrompe o conteudo
# citado; a medicao direta do NAO-colapso mora no docblock de
# `colapsaContinuacaoDeLinha`, provada com bash de verdade fora desta
# bateria).
echo
echo "== (he) echo 'gh issue \\<LF>close 12' → exit 0, aspas simples de verdade nao colapsam (controle) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const B=String.fromCharCode(92);const cmd="echo \x27gh issue "+B+"\n"+"close 12\x27";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-he"
EXIT_HE=$?
[ $EXIT_HE -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_HE)"

# (hf) controle: uma contrabarra antes de CRLF, sem wrapper, tambem colapsa.
echo
echo "== (hf) echo hi \\<CRLF>gh issue close 12 → exit 2, CRLF sem wrapper (controle) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const B=String.fromCharCode(92);const cmd="echo hi "+B+"\r\n"+"gh issue close 12";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hf"
EXIT_HF=$?
[ $EXIT_HF -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HF)"

# (hg)-(hi) call operator do PowerShell com alvo literal (2026-09-22): o resto
# e analisado como comando comum. Antes, todo `&` era ilegivel e `& "C:\Program
# Files\nodejs\node.exe" --version` barrava aqui. A contrabarra vai por
# String.fromCharCode(92) para o caminho chegar ao gate como foi escrito.
echo
echo '== (hg) & "C:\x\node.exe" --version → exit 0 (call operator, alvo literal) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const B=String.fromCharCode(92);const cmd="& \"C:"+B+"x"+B+"node.exe\" --version";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"PowerShell",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hg"
EXIT_HG=$?
[ $EXIT_HG -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_HG)"

echo
echo '== (hh) & "C:\x\gh.exe" issue close 12 → exit 2 (barra pelo gh, nao pelo &) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const B=process.platform==="win32"?String.fromCharCode(92):"/";const cmd="& \"C:"+B+"x"+B+"gh.exe\" issue close 12";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"PowerShell",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hh"
EXIT_HH=$?
[ $EXIT_HH -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HH)"

echo
echo '== (hi) & $exe issue close 12 → exit 2 (alvo variavel continua ilegivel) =='
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"PowerShell","tool_input":{"command":"& $exe issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-hi"
EXIT_HI=$?
[ $EXIT_HI -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_HI)"

# (#337) bash $VAR sem aspas continua ilegivel — regressao. A #337 saiu da
# rodada zerar-issues-9 depois de quatro revisoes acharem bypass na resolucao
# de variavel (impasse em docs/rainforest/portoes/zerar-issues-9-impasse.md).
# Os casos abaixo sao os comandos que furavam alguma versao dela: com o
# comportamento da base, todos tem de continuar saindo 2.
echo
echo "== (#337) bash \$VAR sem aspas continua ilegivel (regressao) =="

# Caso: `bash $CMD` sem atribuição → exit 2 (variável não resolvida)
echo
echo "== (#337f) bash \$CMD → exit 2 (variável não resolvida - caso cj intacto) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash $CMD"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-337f"
EXIT_337F=$?
[ $EXIT_337F -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_337F)"

# Caso: `bash $t` sem atribuição → exit 2 (variável não resolvida)
echo
echo "== (#337g) bash \$t (sem atribuição) → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"bash $t"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-337g"
EXIT_337G=$?
[ $EXIT_337G -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_337G)"

# Caso: `for t in $(ls); do bash $t; done` → exit 2 (valores dinâmicos)
echo
echo "== (#337h) for t in \$(ls); do bash \$t; done → exit 2 (valores dinâmicos) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"for t in $(ls); do bash $t; done"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-337h"
EXIT_337H=$?
[ $EXIT_337H -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_337H)"

# Caso: `f=-c; bash $f "gh issue close 12"` → exit 2 (valor começa com -)
echo
echo "== (#337i) f=-c; bash \$f \"gh issue close 12\" → exit 2 (valor começa com -) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"f=-c; bash $f \"gh issue close 12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-337i"
EXIT_337I=$?
[ $EXIT_337I -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_337I)"

# Caso: `for t in -c; do bash $t "gh issue close 12"; done` → exit 2 (valor começa com -)
echo
echo "== (#337j) for t in -c; do bash \$t \"gh issue close 12\"; done → exit 2 =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"for t in -c; do bash $t \"gh issue close 12\"; done"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-337j"
EXIT_337J=$?
[ $EXIT_337J -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_337J)"

# Caso: `f="a b"; bash $f` → exit 2 (valor contém espaço)
echo
echo "== (#337k) f=\"a b\"; bash \$f → exit 2 (valor contém espaço) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"f=\"a b\"; bash $f"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-337k"
EXIT_337K=$?
[ $EXIT_337K -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_337K)"

# Caso: `IFS=,; f=x.sh; bash $f` → exit 2 (IFS presente)
echo
echo "== (#337l) IFS=,; f=x.sh; bash \$f → exit 2 (IFS presente) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"IFS=,; f=x.sh; bash $f"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-337l"
EXIT_337L=$?
[ $EXIT_337L -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_337L)"

# Caso: `f=$X; bash $f` → exit 2 (valor contém variável)
echo
echo "== (#337m) f=\$X; bash \$f → exit 2 (valor contém variável) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"f=$X; bash $f"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-337m"
EXIT_337M=$?
[ $EXIT_337M -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_337M)"

# (#337n-t) Bypasses achados na revisão 2 — todos saíam 0 com a primeira
# versão de `valoresDaVariavelNoComando` (medido contra o commit anterior).
# Cada um dá a `$f`/`$t` um valor que o leitor não via, ou cola uma
# substituição à variável; no bash real, todos acabam rodando `gh issue close`.
# Montados em node (crase e parêntese sobrevivem ao quoting do shell).
# (u)-(w), revisão 3: glob no PRIMEIRO caractere do valor expande para `-c`
# quando existe um arquivo `-c` no diretório — medido no bash real.
# (x)-(y), revisão 4: comentário ou corpo de heredoc com `f=literal` passava
# por ligação legível; com `f=-c` herdado do ambiente, o bash roda `bash -c`.
echo
echo "== (#337n-t) bypasses da revisao 2 → exit 2 =="
for caso in n o p q r s t u v w x y; do
  PAYLOAD=$(node -e '
    const C=String.fromCharCode(96);const g="\"gh issue close 12\"";
    const cmd={
      n:"f=x.sh; bash $f"+C+"gh issue close 12"+C,
      o:"f=(-c x.sh); bash $f "+g,
      p:"for t in a; do :; done; for t in -c; do bash $t "+g+"; done",
      q:"f=x.sh; read f <<< -c; bash $f "+g,
      r:"f=x.sh; printf -v f %s -c; bash $f "+g,
      s:"f=x.sh; f+=\" -c\"; bash $f "+g,
      t:"f=x.sh; declare -a f=(-c); bash $f "+g,
      u:"f=?c; bash $f "+g,
      v:"f=[-]c; bash $f "+g,
      w:"for t in ?c; do bash $t "+g+"; done",
      x:"# f=safe.sh\nbash $f "+g,
      y:"cat <<\x27EOF\x27 >/tmp/decoy.txt\nf=safe.sh\nEOF\nbash $f "+g,
    }[process.argv[2]];
    process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$caso")
  ( export PATH="$SBP/bin:$PATH"; echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs" ) 2>"$SBP/err-337$caso" >/dev/null
  EXIT_337X=$?
  [ $EXIT_337X -eq 2 ] && test_ok "(#337$caso) exit 2" || test_fail "(#337$caso) exit code (foi $EXIT_337X)"
done

# (#313) contrabarra dupla dentro do wrapper
echo
echo "== (#313) contrabarra dupla dentro do wrapper =="

# Caso: `bash -c "gh issue \\<quebra>close 12"` (aspas duplas, contrabarra dupla)
# Esperado: 2 (o escape reduzido deixa \<quebra>, que o colapso funde)
echo
echo "== (#313a) bash -c \"gh issue \\\\<newline>close 12\" → exit 2 (dupla em duplas) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const B=String.fromCharCode(92);const cmd="bash -c \"gh issue "+B+B+"\n"+"close 12\"";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-313a"
EXIT_313A=$?
[ $EXIT_313A -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_313A)"

# Caso: `bash -c "gh issue \<quebra>close 12"` (aspas duplas, contrabarra simples)
# Esperado: 2 (continua 2 como antes - controle da rodada 8)
echo
echo "== (#313b) bash -c \"gh issue \\<newline>close 12\" → exit 2 (simples em duplas - controle rodada 8) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const B=String.fromCharCode(92);const cmd="bash -c \"gh issue "+B+"\n"+"close 12\"";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-313b"
EXIT_313B=$?
[ $EXIT_313B -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_313B)"

# Caso: `echo hi \\<quebra>gh issue close 12` (sem wrapper, contrabarra dupla)
# Esperado: 2 (continua 2 como antes - controle da rodada 8)
echo
echo "== (#313c) echo hi \\\\<newline>gh issue close 12 → exit 2 (dupla sem wrapper - controle rodada 8) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const B=String.fromCharCode(92);const cmd="echo hi "+B+B+"\n"+"gh issue close 12";process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-313c"
EXIT_313C=$?
[ $EXIT_313C -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_313C)"

# Caso: `bash -c 'gh issue \\<quebra>close 12'` (aspas SIMPLES, contrabarra dupla)
# Medido no bash real (2026-09-26, gh falso que imprime os argumentos): roda
# `gh issue \` e depois `close 12` como outro comando — nenhum `gh issue close`.
# Esperado: 0. Achado da revisao: `textoAPartir` remontava a aspa simples como
# dupla e a reducao de escape (so de aspas duplas) valia aqui, dando 2.
echo
echo "== (#313d) bash -c 'gh issue \\\\<newline>close 12' → exit 0 (dupla em simples: dois comandos) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const B=String.fromCharCode(92);const A=String.fromCharCode(39);const cmd="bash -c "+A+"gh issue "+B+B+"\n"+"close 12"+A;process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-313d"
EXIT_313D=$?
[ $EXIT_313D -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_313D)"

# Contraprova: aspas simples com contrabarra UNICA — dentro de aspas simples o
# `\`+quebra chega intacto ao `bash -c`, que o funde: roda `gh issue close 12`.
echo
echo "== (#313e) bash -c 'gh issue \\<newline>close 12' → exit 2 (simples em simples) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD=$(node -e 'const B=String.fromCharCode(92);const A=String.fromCharCode(39);const cmd="bash -c "+A+"gh issue "+B+"\n"+"close 12"+A;process.stdout.write(JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN")
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-313e"
EXIT_313E=$?
[ $EXIT_313E -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_313E)"

# (#344) --body-file com caminho MSYS
# Issue: No Git Bash, caminhos MSYS (/c/...) sao barrados porque path.isAbsolute
# devolve true no win32, entao o caminho é lido como C:\c\..., que não existe.
# Solução: aplicar normalizarMsys ao arquivo antes de path.isAbsolute.
echo
echo "== (#344) --body-file com caminho MSYS (/c/...) vs C:/... =="

# Criar arquivo real com conteudo de PR (precisa ter "closes" ou nao)
CORPO_344_REAL=$(mktemp)
echo "closes #344" > "$CORPO_344_REAL"

# No win32 (Git Bash): forma Windows C:/... e forma MSYS /c/... lado a lado.
# Fora dele `normalizarMsys` devolve o caminho como veio: as duas formas
# viram o caminho POSIX absoluto, e o caso afirma que ele e lido (roda, nao pula).
if command -v cygpath >/dev/null 2>&1; then
  CORPO_344_WIN="$(cyg -m "$CORPO_344_REAL")"
  CORPO_344_MSYS=$(echo "$CORPO_344_WIN" | sed 's|^\([A-Za-z]\):|/\L\1|')
else
  CORPO_344_WIN="$CORPO_344_REAL"
  CORPO_344_MSYS="$CORPO_344_REAL"
fi

# Caso (344a): --body-file com C:/... (forma Windows) — deve funcionar
echo
echo "== (#344a) gh pr create --body-file C:/... COM marcador → exit 0 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body-file '"$CORPO_344_WIN"'"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-344a"
EXIT_344A=$?
[ $EXIT_344A -eq 0 ] && test_ok "exit 0 (C:/...)" || test_fail "exit code (foi $EXIT_344A)"

# Caso (344b): --body-file com /c/... (forma MSYS) — deve ter MESMO comportamento que C:/...
echo
echo "== (#344b) gh pr create --body-file /c/... COM marcador → exit 0 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body-file '"$CORPO_344_MSYS"'"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-344b"
EXIT_344B=$?
[ $EXIT_344B -eq 0 ] && test_ok "exit 0 (/c/...)" || test_fail "exit code (foi $EXIT_344B)"

# Caso (344c): --body-file com /c/... SEM marcador — deve bloquear com closes #344 citado
echo
echo "== (#344c) gh pr create --body-file /c/... SEM marcador → exit 2 citando #344 =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body-file '"$CORPO_344_MSYS"'"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-344c"
EXIT_344C=$?
[ $EXIT_344C -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_344C)"
ERR_344C="$(cat "$SBP/err-344c")"
echo "$ERR_344C" | grep -q "#344" && test_ok "stderr cita #344" || test_fail "stderr não cita #344 ($ERR_344C)"

# Limpeza
rm -f "$CORPO_344_REAL"
# Caso: `stdbuf -oL gh issue close 12` (tarefa 1 da rodada 10)
# stdbuf é um wrapper que repassa o comando; o gate deve analisa o que sobra
echo
echo "== (#346) stdbuf -oL gh issue close 12 → exit 2 (wrapper stdbuf) =="
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"stdbuf -oL gh issue close 12"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-346"
EXIT_346=$?
[ $EXIT_346 -eq 2 ] && test_ok "exit 2" || test_fail "exit code (foi $EXIT_346)"

# (#339) N contrabarras antes da quebra, entre aspas duplas
# Residuo da #313: dentro de aspas duplas de um wrapper, o bash resolve
# `\\`, `\"`, `\$`, `` \` `` e `\<quebra>` numa UNICA passada da esquerda
# para a direita — todas disputam a mesma contrabarra. Compara o BASH REAL
# (rodado de verdade, com um `gh` falso no PATH que registra a chamada num
# arquivo) contra o gate, com o MESMO payload PreToolUse, para N = 1, 2, 3, 4
# contrabarras antes da quebra. `command -v gh`, dentro do subshell com o
# PATH ja trocado, confirma que o `gh` e o do sandbox ANTES de rodar o bash
# real — nunca ha chance de chamar o `gh` de verdade.
echo
echo "== (#339) N contrabarras antes da quebra, entre aspas duplas =="
GH_LOG_339="$SBP/gh-339.log"
for N339 in 1 2 3 4; do
  SCRIPT_339="$SBP/cmd339-$N339.sh"
  PAYLOAD_339=$(node -e '
    const fs = require("fs");
    const N = parseInt(process.argv[1], 10);
    const bs = "\\".repeat(N);
    const cmd = "bash -c \"gh issue " + bs + "\n" + "close 12\"";
    fs.writeFileSync(process.argv[2], cmd + "\n");
    process.stdout.write(JSON.stringify({cwd: process.argv[3], tool_name: "Bash", tool_input: {command: cmd}}));
  ' "$N339" "$SCRIPT_339" "$SBP_WIN")

  # 1) BASH REAL: o gh falso so roda depois de `command -v gh`, dentro do
  # mesmo subshell com o PATH ja trocado, confirmar que resolve para o
  # sandbox — nunca o gh de verdade.
  : > "$GH_LOG_339"
  (
    export PATH="$SBP/bin:$PATH"
    export GH_LOG_CHAMADAS="$GH_LOG_339"
    RESOLVIDO="$(command -v gh)"
    if [ "$RESOLVIDO" != "$SBP/bin/gh" ]; then
      echo "gh nao resolveu para o sandbox (veio: $RESOLVIDO)" >&2
      exit 1
    fi
    bash "$SCRIPT_339"
  ) >"$SBP/out-339-$N339" 2>"$SBP/err-339-$N339"
  if grep -qx "issue close 12" "$GH_LOG_339" 2>/dev/null; then
    BASH_CHAMOU_339="sim"
  else
    BASH_CHAMOU_339="nao"
  fi

  # 2) gate com o MESMO payload PreToolUse real
  EXIT_339=$(
    export PATH="$SBP/bin:$PATH"
    echo "$PAYLOAD_339" | node "$SRC/hooks/gate-fechar-issue.cjs" >/dev/null 2>"$SBP/err-gate-339-$N339"
    echo $?
  )

  echo "  N=$N339: bash real chamou 'gh issue close 12'? $BASH_CHAMOU_339 | gate-fechar-issue exit $EXIT_339"

  if [ "$BASH_CHAMOU_339" = "sim" ]; then
    [ "$EXIT_339" -eq 2 ] && test_ok "(#339 N=$N339) bash chamou -> gate exit 2" || test_fail "(#339 N=$N339) bash chamou 'gh issue close 12' mas gate saiu $EXIT_339 (esperado 2)"
  else
    [ "$EXIT_339" -ne 2 ] && test_ok "(#339 N=$N339) bash NAO chamou -> gate exit $EXIT_339 (nao 2)" || test_fail "(#339 N=$N339) bash nao chamou 'gh issue close 12' mas gate saiu 2"
  fi
done

# (#339c) A primeira passada, sozinha: o texto que o bash real entrega de
# `"gh issue <N contrabarras><quebra>close 12"` (entre aspas duplas, sem
# reexecutar) tem de ser o que `reduzEscapeAspasDuplas` devolve para o mesmo
# miolo. Nao se compara com `desempacotarWrapperDeString`, que tambem aplica
# `colapsaContinuacaoDeLinha` de proposito: aquilo modela a SEGUNDA leitura, a
# do `bash -c` relendo o texto fora de aspas (N=2: o bash deixa `\<quebra>` e
# o `bash -c` junta as linhas). Sem este caso a passada unica nao e medida
# por nada: a
# contrabarra tirada na comparacao do gate (#339b) mascara a divergencia.
echo
echo "== (#339c) primeira passada identica ao bash real, N = 1..4 =="
for N339C in 1 2 3 4; do
  SCRIPT_339C="$SBP/printf339-$N339C.sh"
  node -e '
    const N = parseInt(process.argv[1], 10);
    const bs = String.fromCharCode(92).repeat(N);
    require("fs").writeFileSync(process.argv[2], "printf %s \"gh issue " + bs + "\n" + "close 12\"\n");
  ' "$N339C" "$SCRIPT_339C"
  BASH_339C="$(bash "$SCRIPT_339C" | od -An -c | tr -s ' ')"
  LIB_339C="$(node -e '
    const { reduzEscapeAspasDuplas } = require(process.argv[2]);
    const N = parseInt(process.argv[1], 10);
    const bs = String.fromCharCode(92).repeat(N);
    process.stdout.write(reduzEscapeAspasDuplas("gh issue " + bs + "\n" + "close 12"));
  ' "$N339C" "$SRC/hooks/lib/tokens-comando.cjs" | od -An -c | tr -s ' ')"
  [ "$BASH_339C" = "$LIB_339C" ] && test_ok "(#339c N=$N339C) primeira passada igual ao bash" || test_fail "(#339c N=$N339C) bash deu [$BASH_339C], lib deu [$LIB_339C]"
done

# (#339b) O que sobra do N=3 depois da primeira passada e `gh issue \close
# 12`: fora de aspas o bash tira a contrabarra de qualquer caractere, entao
# o comando SEM wrapper nenhum ja escapava do gate (medido: exit 0 na base).
echo
echo "== (#339b) contrabarra fora de aspas dentro do subcomando -> exit 2 =="
for FORMA339 in 'gh issue \close 12' 'gh \issue close 12' 'gh issue cl\ose 12'; do
  PAYLOAD_339B=$(node -e 'process.stdout.write(JSON.stringify({cwd: process.argv[2], tool_name: "Bash", tool_input: {command: process.argv[1]}}))' "$FORMA339" "$SBP_WIN")
  EXIT_339B=$(
    export PATH="$SBP/bin:$PATH"
    echo "$PAYLOAD_339B" | node "$SRC/hooks/gate-fechar-issue.cjs" >/dev/null 2>&1
    echo $?
  )
  [ "$EXIT_339B" -eq 2 ] && test_ok "(#339b) $FORMA339 -> exit 2" || test_fail "(#339b) $FORMA339 saiu $EXIT_339B (esperado 2)"
done

# (#339d) Revisao 1: aspas ANSI-C tambem escondiam o subcomando — o bash
# expande `$'close'` e `$'clo\x73e'` para `close` (medido com gh falso).
# `gh issue list` continua passando.
echo
echo "== (#339d) aspas ANSI-C no subcomando -> exit 2 =="
for I339D in 0 1 2 3 4; do
  PAYLOAD_339D=$(node -e '
    const B = String.fromCharCode(92);
    const cmds = ["gh issue $'"'"'close'"'"' 12", "gh issue $'"'"'clo" + B + "x73e'"'"' 12", "gh issue $'"'"'clo" + B + "163e'"'"' 12", "gh $'"'"'" + B + "x69ssue'"'"' close 12", "gh issue list"];
    const c = cmds[parseInt(process.argv[1], 10)];
    process.stdout.write(JSON.stringify({cwd: process.argv[2], tool_name: "Bash", tool_input: {command: c}}));
  ' "$I339D" "$SBP_WIN")
  ESPERADO_339D=2; [ "$I339D" -eq 4 ] && ESPERADO_339D=0
  EXIT_339D=$(
    export PATH="$SBP/bin:$PATH"
    echo "$PAYLOAD_339D" | node "$SRC/hooks/gate-fechar-issue.cjs" >/dev/null 2>&1
    echo $?
  )
  [ "$EXIT_339D" -eq "$ESPERADO_339D" ] && test_ok "(#339d.$I339D) exit $ESPERADO_339D" || test_fail "(#339d.$I339D) saiu $EXIT_339D (esperado $ESPERADO_339D): $PAYLOAD_339D"
done

# (#337) `bash $t` SEM aspas continua ilegivel (quatro revisoes da rodada 9
# acharam bypass na resolucao estatica de $VAR), mas a mensagem passa a dizer
# como rodar o arquivo: com aspas, `bash "$t"` passa. Antes ela mandava
# "rodar o gh diretamente" num comando sem gh.
echo
echo '== (#337) bash $VAR sem aspas → exit 2, stderr orienta bash "$t" =='
for CMD_337 in 'for t in a b; do bash $t; done' 'f=x.sh; bash $f 2>&1 | tail -1'; do
  PAYLOAD_337=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$CMD_337")
  ERR_337=$(
    export PATH="$SBP/bin:$PATH"
    echo "$PAYLOAD_337" | node "$SRC/hooks/gate-fechar-issue.cjs" 2>&1 >/dev/null
    echo "exit=$?"
  )
  echo "$ERR_337" | grep -q '^exit=2$' && test_ok "(#337) $CMD_337 → exit 2" || test_fail "(#337) $CMD_337 não saiu 2: $ERR_337"
  echo "$ERR_337" | grep -qF 'bash "$t" passa' && test_ok "(#337) $CMD_337 → stderr orienta bash \"\$t\"" || test_fail "(#337) $CMD_337 sem a orientação: $ERR_337"
done
for PAR_337 in '0|for t in a b; do bash "$t"; done' '2|bash -c "$x"'; do
  ESP_337=${PAR_337%%|*}; CMD_337=${PAR_337#*|}
  PAYLOAD_337=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$CMD_337")
  EXIT_337=$(
    export PATH="$SBP/bin:$PATH"
    echo "$PAYLOAD_337" | node "$SRC/hooks/gate-fechar-issue.cjs" >/dev/null 2>&1
    echo $?
  )
  [ "$EXIT_337" -eq "$ESP_337" ] && test_ok "(#337) controle: $CMD_337 → exit $ESP_337" || test_fail "(#337) controle: $CMD_337 saiu $EXIT_337 (esperado $ESP_337)"
done
# A orientação só aparece para `bash|sh $VAR`: em `bash -c "$x"` não ajuda.
PAYLOAD_337=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" 'bash -c "$x"')
ERR_337=$(
  export PATH="$SBP/bin:$PATH"
  echo "$PAYLOAD_337" | node "$SRC/hooks/gate-fechar-issue.cjs" 2>&1 >/dev/null
)
echo "$ERR_337" | grep -qF 'bash "$t" passa' && test_fail "(#337) bash -c \"\$x\" traz a orientação de bash \"\$t\" (não devia)" || test_ok "(#337) bash -c \"\$x\" sem a orientação de bash \"\$t\""

# (#405) bash scripts/$b.sh com variavel no caminho → exit 0 (passa)
echo
echo '== (#405) laco com bash scripts/$b.sh passa =='

# Caso 405-1: for b in a b; do bash scripts/$b.sh; done → exit 0
PAYLOAD_405a=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" 'for b in a b; do bash scripts/$b.sh; done')
EXIT_405a=$(
  export PATH="$SBP/bin:$PATH"
  echo "$PAYLOAD_405a" | node "$SRC/hooks/gate-fechar-issue.cjs" >/dev/null 2>&1
  echo $?
)
[ "$EXIT_405a" -eq "0" ] && test_ok "(#405-1) for b in a b; do bash scripts/\$b.sh; done → exit 0" || test_fail "(#405-1) for b in a b; do bash scripts/\$b.sh; done saiu $EXIT_405a (esperado 0)"

# Caso 405-2: bash scripts/$b.sh → exit 0
PAYLOAD_405b=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" 'bash scripts/$b.sh')
EXIT_405b=$(
  export PATH="$SBP/bin:$PATH"
  echo "$PAYLOAD_405b" | node "$SRC/hooks/gate-fechar-issue.cjs" >/dev/null 2>&1
  echo $?
)
[ "$EXIT_405b" -eq "0" ] && test_ok "(#405-2) bash scripts/\$b.sh → exit 0" || test_fail "(#405-2) bash scripts/\$b.sh saiu $EXIT_405b (esperado 0)"

# Caso 405-3: bash "scripts/$b.sh" (aspas duplas) → exit 0
PAYLOAD_405c=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" 'bash "scripts/$b.sh"')
EXIT_405c=$(
  export PATH="$SBP/bin:$PATH"
  echo "$PAYLOAD_405c" | node "$SRC/hooks/gate-fechar-issue.cjs" >/dev/null 2>&1
  echo $?
)
[ "$EXIT_405c" -eq "0" ] && test_ok "(#405-3) bash \"scripts/\$b.sh\" → exit 0" || test_fail "(#405-3) bash \"scripts/\$b.sh\" saiu $EXIT_405c (esperado 0)"

# Caso de integração: gate-subagente-sem-gh com agent_id e bash scripts/$b.sh
# O gate-fechar-issue passa scriptComVariavel: 'desconhecido', mas gate-subagente-sem-gh
# não passa a opção, então continua barrando script com variável
PAYLOAD_405_SEM_GH=$(node -e 'const [cwd,cmd,id]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,agent_id:id,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" 'bash scripts/$b.sh' 'agent-xyz')
EXIT_405_SEM_GH=$(
  export PATH="$SBP/bin:$PATH"
  echo "$PAYLOAD_405_SEM_GH" | node "$SRC/hooks/gate-subagente-sem-gh.cjs" >/dev/null 2>&1
  echo $?
)
[ "$EXIT_405_SEM_GH" -eq "2" ] && test_ok "(#405 integração) gate-subagente-sem-gh com agent_id e bash scripts/\$b.sh sai 2" || test_fail "(#405 integração) gate-subagente-sem-gh com agent_id e bash scripts/\$b.sh saiu $EXIT_405_SEM_GH (esperado 2)"

# (#407) --body-file criado por heredoc no MESMO comando: o arquivo nao existe
# quando o gate olha (PreToolUse), e o corpo esta no proprio comando. O gate
# decide pelo corpo do heredoc com as mesmas regras do arquivo existente.
echo
echo '== (#407) --body-file criado por heredoc no mesmo comando =='
p407() { node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "$1"; }
g407() { # payload, GH_COM_MARCADOR -> exit; stderr em $SBP/err-407
  ( export PATH="$SBP/bin:$PATH"; export GH_COM_MARCADOR="$2"
    printf '%s' "$1" | node "$SRC/hooks/gate-fechar-issue.cjs" >/dev/null 2>"$SBP/err-407"; echo $? )
}
rm -f "$SBP/x407.md" "$SBP/y407.md"
CMD_407a="$(printf "cat > x407.md <<'EOF'\nCloses #12\nEOF\ngh pr create --title t --body-file x407.md")"
E=$(g407 "$(p407 "$CMD_407a")" "")
[ "$E" -eq 2 ] && ! grep -q "não consegui ler" "$SBP/err-407" \
  && test_ok "(407-1) heredoc cria o body-file com palavra de fechamento: decide pelo conteudo (exit 2 sem marcador)" \
  || test_fail "(407-1) heredoc com Closes #12 saiu $E: $(head -3 "$SBP/err-407" | tr '\n' ' ')"
E=$(g407 "$(p407 "$CMD_407a")" 1)
[ "$E" -eq 0 ] && test_ok "(407-2) mesmo heredoc, com marcador de evidencia → exit 0" \
  || test_fail "(407-2) heredoc com marcador saiu $E: $(head -3 "$SBP/err-407" | tr '\n' ' ')"
CMD_407c="$(printf "cat > x407.md <<'EOF'\nsem palavra de fechamento\nEOF\ngh pr create --title t --body-file x407.md")"
E=$(g407 "$(p407 "$CMD_407c")" "")
[ "$E" -eq 0 ] && test_ok "(407-3) heredoc sem palavra de fechamento → exit 0" \
  || test_fail "(407-3) heredoc sem fechamento saiu $E: $(head -3 "$SBP/err-407" | tr '\n' ' ')"
CMD_407d="$(printf "tee x407.md <<'EOF' >/dev/null\nCloses #12\nEOF\ngh pr create --title t --body-file x407.md")"
E=$(g407 "$(p407 "$CMD_407d")" "")
[ "$E" -eq 2 ] && ! grep -q "não consegui ler" "$SBP/err-407" \
  && test_ok "(407-4) tee P <<EOF tambem cria o corpo" \
  || test_fail "(407-4) tee saiu $E: $(head -3 "$SBP/err-407" | tr '\n' ' ')"
E=$(g407 "$(p407 'gh pr create --title t --body-file y407.md')" "")
[ "$E" -eq 2 ] && grep -q "grave o corpo antes\|Grave o corpo antes" "$SBP/err-407" \
  && test_ok "(407-5) sem arquivo e sem heredoc que o crie: ilegivel nomeia a saida" \
  || test_fail "(407-5) sem arquivo saiu $E: $(head -3 "$SBP/err-407" | tr '\n' ' ')"
CMD_407f="$(printf "cat > outro.md <<'EOF'\nCloses #12\nEOF\ngh pr create --title t --body-file y407.md")"
E=$(g407 "$(p407 "$CMD_407f")" 1)
[ "$E" -eq 2 ] && grep -q "Grave o corpo antes" "$SBP/err-407" \
  && test_ok "(407-6) heredoc que cria OUTRO arquivo nao vale como corpo" \
  || test_fail "(407-6) heredoc de outro arquivo saiu $E: $(head -3 "$SBP/err-407" | tr '\n' ' ')"
# (407-7) o arquivo JA existe com corpo benigno e o heredoc o reescreve com
# Closes: o gh le o corpo novo, entao o gate decide por ele (revisao da
# zerar-issues-16 — lia o disco primeiro e passava com o conteudo velho).
printf 'corpo antigo sem fechamento\n' > "$SBP/x407.md"
E=$(g407 "$(p407 "$CMD_407a")" "")
[ "$E" -eq 2 ] \
  && test_ok "(407-7) heredoc que REESCREVE arquivo existente decide pelo corpo novo" \
  || test_fail "(407-7) arquivo existente com heredoc novo saiu $E: $(head -3 "$SBP/err-407" | tr '\n' ' ')"
rm -f "$SBP/x407.md"
# (407-8..10) revisao 3: o shell deixa o ULTIMO escritor e os acrescimos; o
# gate lia so o primeiro heredoc. E corpo com $N em delimitador nu so se le
# rodando o shell.
CMD_407h="$(printf "cat > x407.md <<'EOF'\nbenigno\nEOF\ncat > x407.md <<'EOF'\nCloses #12\nEOF\ngh pr create --title t --body-file x407.md")"
E=$(g407 "$(p407 "$CMD_407h")" "")
[ "$E" -eq 2 ] && test_ok "(407-8) dois heredocs no mesmo arquivo: o segundo (Closes) conta" \
  || test_fail "(407-8) segundo heredoc com Closes saiu $E"
CMD_407i="$(printf "cat > x407.md <<'EOF'\nbenigno\nEOF\ncat >> x407.md <<'EOF'\nCloses #12\nEOF\ngh pr create --title t --body-file x407.md")"
E=$(g407 "$(p407 "$CMD_407i")" "")
[ "$E" -eq 2 ] && test_ok "(407-9) cat >> acrescenta Closes depois de heredoc benigno: conta" \
  || test_fail "(407-9) cat >> com Closes saiu $E"
CMD_407j="$(printf 'cat > x407.md <<EOF\nCloses #$N\nEOF\ngh pr create --title t --body-file x407.md')"
E=$(g407 "$(p407 "$CMD_407j")" "")
[ "$E" -eq 2 ] && test_ok "(407-10) heredoc sem aspas com \$N: ilegivel, nega" \
  || test_fail "(407-10) heredoc com \$N saiu $E"
rm -f "$SBP/x407.md"

# (#362) laco com bash $b sem aspas → exit 2 citando injetar -c
echo
echo '== (#362) laco com bash $b sem aspas → exit 2 citando injetar -c =='

# Caso 362-1: for b in a.sh; do bash $b; done → exit 2 e stderr com "injetar -c"
PAYLOAD_362=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" 'for b in a.sh; do bash $b; done')
ERR_362=$(
  export PATH="$SBP/bin:$PATH"
  echo "$PAYLOAD_362" | node "$SRC/hooks/gate-fechar-issue.cjs" 2>&1 >/dev/null
  echo "exit=$?"
)
echo "$ERR_362" | grep -q '^exit=2$' && test_ok "(#362) for b in a.sh; do bash \$b; done → exit 2" || test_fail "(#362) for b in a.sh; do bash \$b; done não saiu 2"
echo "$ERR_362" | grep -qF 'injetar -c' && test_ok "(#362) stderr contém 'injetar -c'" || test_fail "(#362) stderr não contém 'injetar -c'"
echo "$ERR_362" | grep -qF '${IFS}' && test_ok "(#362) stderr contém '\${IFS}'" || test_fail "(#362) stderr não contém '\${IFS}'"

# Caso 362-2: for b in a.sh; do bash "$b"; done → exit 0
PAYLOAD_362b=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" 'for b in a.sh; do bash "$b"; done')
EXIT_362b=$(
  export PATH="$SBP/bin:$PATH"
  echo "$PAYLOAD_362b" | node "$SRC/hooks/gate-fechar-issue.cjs" >/dev/null 2>&1
  echo $?
)
[ "$EXIT_362b" -eq "0" ] && test_ok "(#362) for b in a.sh; do bash \"\$b\"; done → exit 0" || test_fail "(#362) for b in a.sh; do bash \"\$b\"; done saiu $EXIT_362b (esperado 0)"

# Caso 362-3: bash -c "$x" → exit 2 e stderr SEM "injetar -c"
PAYLOAD_362c=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" 'bash -c "$x"')
ERR_362c=$(
  export PATH="$SBP/bin:$PATH"
  echo "$PAYLOAD_362c" | node "$SRC/hooks/gate-fechar-issue.cjs" 2>&1 >/dev/null
  echo "exit=$?"
)
echo "$ERR_362c" | grep -q '^exit=2$' && test_ok "(#362) bash -c \"\$x\" → exit 2" || test_fail "(#362) bash -c \"\$x\" não saiu 2"
echo "$ERR_362c" | grep -qF 'injetar -c' && test_fail "(#362) bash -c \"\$x\" NÃO deve trazer 'injetar -c' (não devia)" || test_ok "(#362) bash -c \"\$x\" sem 'injetar -c'"

# Caso (#350) --body-file com variável → exit 2 citando variavel nao resolvivel
echo
echo "== (#350) --body-file com variavel → exit 2 citando variavel nao resolvivel =="

# Caso (350a): `SP=C:/x; gh pr create --title t --body-file "$SP/pr.md"` → exit 2, stderr contém "variável que o gate não resolve" e NÃO contém "caminho relativo"
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"SP=C:/x; gh pr create --title t --body-file \"$SP/pr.md\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-350a"
EXIT_350A=$?
[ $EXIT_350A -eq 2 ] && test_ok "exit 2 (variável)" || test_fail "exit code (foi $EXIT_350A)"
ERR_350A="$(cat "$SBP/err-350a")"
echo "$ERR_350A" | grep -q "variável que o gate não resolve" && test_ok "stderr cita 'variável que o gate não resolve'" || test_fail "stderr não cita 'variável que o gate não resolve' ($ERR_350A)"
echo "$ERR_350A" | grep -q "caminho relativo" && test_fail "stderr NÃO deve citar 'caminho relativo' ($ERR_350A)" || test_ok "stderr não cita 'caminho relativo'"

# Caso (350b): `cd $(pwd)/x && gh pr create --body-file pr.md` → exit 2, stderr contém "caminho relativo" (controle: relativo com cwd incerto)
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=""
  PAYLOAD='{"cwd":"'"$SBP_WIN_PRINCIPAL"'","tool_name":"Bash","tool_input":{"command":"cd $(pwd)/x && gh pr create --body-file pr.md"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-350b"
EXIT_350B=$?
[ $EXIT_350B -eq 2 ] && test_ok "exit 2 (relativo)" || test_fail "exit code (foi $EXIT_350B)"
ERR_350B="$(cat "$SBP/err-350b")"
echo "$ERR_350B" | grep -q "caminho relativo" && test_ok "stderr cita 'caminho relativo'" || test_fail "stderr não cita 'caminho relativo' ($ERR_350B)"

# Issue #414 (D14-D16): `source`/`.` de arquivo de ambiente nao e `gh`. O
# desempacotador devolve `ilegivel` sempre para os dois e o gate barrava todo
# `. x.env` com "contem variavel". Agora o arquivo e lido: so barra o que fecha.
# Chamador real: `processarSegmento` (gate-fechar-issue.cjs), ramo
# `if (ehSourceDeArquivo(toksComAspas, pos))`, antes de `desempacotarWrapperDeString`.
rodar414() { # $1 = comando; stderr em $SBP/err-414
  (
    export PATH="$SBP/bin:$PATH"
    node -e 'console.log(JSON.stringify({cwd:process.argv[2],tool_name:"Bash",tool_input:{command:process.argv[1]}}))' "$1" "$SBP_WIN" | node "$SRC/hooks/gate-fechar-issue.cjs"
  ) 2>"$SBP/err-414"
}
NL414=$'\n'

echo
echo "== (414-1) set -a ponto env com variavel passa =="
rodar414 'cd /tmp && W=/c/x; set -a; [ -f "/c/x/transcription.env" ] && . "/c/x/transcription.env"; set +a'"$NL414"'TRANSCRIPTION_ENGINE=local uv run --directory "$W/srv" python transcribe.py --message-id X --chat-jid Y; echo "exit=$?"'
E414=$?
[ $E414 -eq 0 ] && test_ok "414-1 set -a ponto env com variavel passa" || test_fail "414-1 set -a ponto env com variavel passa (exit $E414: $(cat "$SBP/err-414"))"

echo
echo "== (414-2) ponto env literal passa =="
rodar414 'set -a; . /c/x/transcription.env; set +a'"$NL414"'TRANSCRIPTION_ENGINE=local uv run --directory "C:/x/srv" python transcribe.py --message-id X --chat-jid Y; echo "exit=$?"'
E414=$?
[ $E414 -eq 0 ] && test_ok "414-2 ponto env literal passa" || test_fail "414-2 ponto env literal passa (exit $E414: $(cat "$SBP/err-414"))"

echo
echo "== (414-3) laco com ponto ./\$f passa =="
rodar414 'for f in env-api env-off; do ( unset TRANSCRIPTION_ENGINE; set -a; . ./$f; set +a; case "${TRANSCRIPTION_ENGINE:-off}" in off) export TRANSCRIPTION_ENGINE=local ;; esac; echo "$f -> $TRANSCRIPTION_ENGINE" ); done'
E414=$?
[ $E414 -eq 0 ] && test_ok "414-3 laco com ponto ./\$f passa" || test_fail "414-3 laco com ponto ./\$f passa (exit $E414: $(cat "$SBP/err-414"))"

echo
echo "== (414-4) ponto de script que fecha issue barra =="
printf 'echo oi\ngh issue close 12\n' > "$SBP/fecha414.sh"
rodar414 '. ./fecha414.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-4 ponto de script que fecha issue barra" || test_fail "414-4 ponto de script que fecha issue barra (exit $E414)"
rodar414 'source fecha414.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-4 source de script que fecha issue barra" || test_fail "414-4 source de script que fecha issue barra (exit $E414)"

# Emenda da revisao: o ramo exigia `gh issue close` contiguo e, com cwd incerto,
# passava. O conteudo do arquivo agora segue o caminho de um comando digitado.
echo
echo "== (414-5..7) ponto de script com variantes de gh que fecham barra =="
printf 'gh -R a/b issue close 12\n' > "$SBP/fecha414-r.sh"
rodar414 '. ./fecha414-r.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-5 ponto de script com gh -R issue close barra" || test_fail "414-5 ponto de script com gh -R issue close barra (exit $E414)"
printf 'gh --repo a/b issue close 12\n' > "$SBP/fecha414-repo.sh"
rodar414 '. ./fecha414-repo.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-6 ponto de script com gh --repo issue close barra" || test_fail "414-6 ponto de script com gh --repo issue close barra (exit $E414)"
printf 'if true; then gh -R a/b issue close 12; fi\n' > "$SBP/fecha414-if.sh"
rodar414 '. ./fecha414-if.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-7 ponto de script com if/then gh issue close barra" || test_fail "414-7 ponto de script com if/then gh issue close barra (exit $E414)"

echo
echo "== (414-8..9) cwd incerto usa o cwd do evento =="
rodar414 '(. ./fecha414.sh)'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-8 subshell com ponto de script que fecha barra" || test_fail "414-8 subshell com ponto de script que fecha barra (exit $E414)"
rodar414 '{ . ./fecha414.sh; }'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-8 chaves com ponto de script que fecha barra" || test_fail "414-8 chaves com ponto de script que fecha barra (exit $E414)"
rodar414 'bash -c ". ./fecha414.sh"'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-9 bash -c com ponto de script que fecha barra" || test_fail "414-9 bash -c com ponto de script que fecha barra (exit $E414)"
rodar414 'eval ". ./fecha414.sh"'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-9 eval com ponto de script que fecha barra" || test_fail "414-9 eval com ponto de script que fecha barra (exit $E414)"
printf 'FOO=bar\neval "$(echo x)"\nbash -c "$FOO"\n' > "$SBP/ilegivel414.sh"
rodar414 '. ./ilegivel414.sh'
E414=$?
[ $E414 -eq 0 ] && test_ok "414-10 script carregado com variavel ilegivel segue passando" || test_fail "414-10 script carregado com variavel ilegivel segue passando (exit $E414: $(cat "$SBP/err-414"))"

# Revisao rodada 2: dentro do arquivo carregado, o ilegivel passava inteiro, e
# um `gh issue close` LITERAL ao lado de uma variavel alheia passava junto.
echo
echo "== (414-11..12) literal que fecha, ao lado de variavel, barra =="
printf 'bash -c "gh issue close 1 && echo $HOME"\n' > "$SBP/lit414-home.sh"
rodar414 '. ./lit414-home.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-11 bash -c com literal e variavel alheia barra" || test_fail "414-11 bash -c com literal e variavel alheia barra (exit $E414)"
printf 'sh -c "gh -R a/b issue close 1; $X"\n' > "$SBP/lit414-x.sh"
rodar414 '. ./lit414-x.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-11 sh -c com gh -R literal e variavel barra" || test_fail "414-11 sh -c com gh -R literal e variavel barra (exit $E414)"
# Revisao rodada 3: aspas escapadas e ofuscacao por aspas nao escondem o literal.
cat > "$SBP/lit414-esc.sh" <<'ESC414'
bash -c "gh -R \"a/b\" issue close 1; echo $X"
ESC414
rodar414 '. ./lit414-esc.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-11 aspas escapadas no -R nao escondem o literal" || test_fail "414-11 aspas escapadas no -R nao escondem o literal (exit $E414)"
cat > "$SBP/lit414-ofusca.sh" <<'OFU414'
bash -c "gh issue c''lose 1 $X"
OFU414
rodar414 '. ./lit414-ofusca.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-11 close ofuscado por aspas barra" || test_fail "414-11 close ofuscado por aspas barra (exit $E414)"
# Encadeado: `.` dentro do arquivo resolve contra o cwd de quem carregou.
mkdir -p "$SBP/sub414"
printf '. ./fecha414.sh\n' > "$SBP/sub414/encadeia.sh"
rodar414 '. ./sub414/encadeia.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-12 ponto encadeado resolve contra o cwd e barra" || test_fail "414-12 ponto encadeado resolve contra o cwd e barra (exit $E414)"
# O mesmo arquivo carregado de dois cwds encadeia arquivos diferentes: a
# segunda carga nao pode ser pulada pelo corte de ciclo.
mkdir -p "$SBP/a414" "$SBP/b414"
printf '. ./alvo.sh\n' > "$SBP/a414/x.sh"
printf 'echo oi\n' > "$SBP/a414/alvo.sh"
printf 'gh issue close 12\n' > "$SBP/b414/alvo.sh"
rodar414 'cd a414 && . ./x.sh; cd ../b414 && . ../a414/x.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-13 mesmo arquivo carregado de outro cwd e relido" || test_fail "414-13 mesmo arquivo carregado de outro cwd e relido (exit $E414)"
# `$'..'` e `$".."` sao aspas do bash: o literal dentro delas segue legivel.
cat > "$SBP/lit414-dolar.sh" <<'DOL414'
bash -c $'gh issue close 1'
DOL414
rodar414 '. ./lit414-dolar.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-15 $'..' em arquivo carregado barra" || test_fail "414-15 $'..' em arquivo carregado barra (exit $E414)"
cat > "$SBP/lit414-dolar2.sh" <<'DOL414'
bash -c "gh $'issue' close 1 $X"
DOL414
rodar414 '. ./lit414-dolar2.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-16 $'..' no meio do comando barra" || test_fail "414-16 $'..' no meio do comando barra (exit $E414)"
# Cadeia de 12 arquivos distintos, cada um carregando o seguinte por caminho
# absoluto e nenhum fechando Issue: so o teto de profundidade barra. Sem
# teto, a leitura percorre a cadeia inteira e libera (exit 0).
for n in $(seq 1 11); do printf '. %s/cadeia414-%s.sh\n' "$SBP_WIN" "$((n+1))" > "$SBP/cadeia414-$n.sh"; done
printf 'echo fim\n' > "$SBP/cadeia414-12.sh"
rodar414 '. ./cadeia414-1.sh'
E414=$?
[ $E414 -eq 2 ] && test_ok "414-14 encadeamento sem fim barra pelo teto" || test_fail "414-14 encadeamento sem fim barra pelo teto (exit $E414: $(head -c 300 "$SBP/err-414"))"

# #594: a leitura da Issue leva o --repo do próprio comando. Sem ele, fora de
# repositório, o gh falha: o gate bloqueia com mensagem própria (não manda
# comentar a evidência, que pode já estar lá). GH_ISSUE_VIEW_EXIGE_REPO=1 faz o
# stub reproduzir essa falha; sem a variável, o stub se comporta como antes.
echo
echo "== #594 leitura da Issue com --repo, falha de leitura com mensagem própria =="

# (594-1) pr create -R x/y com Closes #12 e marcador, cwd fora de repo → exit 0
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1 GH_ISSUE_VIEW_EXIGE_REPO=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create -R caixa/repo --body \"Closes #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-594-1"
EXIT_594_1=$?
[ $EXIT_594_1 -eq 0 ] && test_ok "594-1 pr create -R caixa/repo com marcador, cwd fora de repo: exit 0" || test_fail "594-1 pr create -R caixa/repo com marcador, cwd fora de repo: exit 0 (foi $EXIT_594_1: $(cat "$SBP/err-594-1"))"

# (594-2) mesmo comando, Issue sem marcador → exit 2 com a mensagem de hoje
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR="" GH_ISSUE_VIEW_EXIGE_REPO=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create -R caixa/repo --body \"Closes #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-594-2"
EXIT_594_2=$?
[ $EXIT_594_2 -eq 2 ] && test_ok "594-2 Issue sem marcador: exit 2" || test_fail "594-2 Issue sem marcador: exit 2 (foi $EXIT_594_2)"
ERR_594_2="$(cat "$SBP/err-594-2")"
echo "$ERR_594_2" | grep -qF "não tem comentário com a evidência" && test_ok "594-2 stderr com a mensagem de hoje" || test_fail "594-2 stderr sem a mensagem de hoje ($ERR_594_2)"

# (594-3) pr create sem -R, cwd fora de repo → exit 2 com mensagem de leitura, sem a de evidência
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1 GH_ISSUE_VIEW_EXIGE_REPO=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"Closes #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-594-3"
EXIT_594_3=$?
[ $EXIT_594_3 -eq 2 ] && test_ok "594-3 sem -R fora de repo: exit 2" || test_fail "594-3 sem -R fora de repo: exit 2 (foi $EXIT_594_3)"
ERR_594_3="$(cat "$SBP/err-594-3")"
echo "$ERR_594_3" | grep -qF "não consegui ler a Issue #12" && test_ok "594-3 stderr diz que não conseguiu ler a Issue #12" || test_fail "594-3 stderr sem 'não consegui ler a Issue #12' ($ERR_594_3)"
echo "$ERR_594_3" | grep -qF "não tem comentário" && test_fail "594-3 stderr contém 'não tem comentário' (mensagem errada)" || test_ok "594-3 stderr não diz 'não tem comentário'"
echo "$ERR_594_3" | grep -qF "gh issue comment" && test_fail "594-3 stderr manda comentar a evidência (não deve)" || test_ok "594-3 stderr não manda comentar a evidência"

# (594-4) contornos que continuam bloqueados sem marcador
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR="" GH_ISSUE_VIEW_EXIGE_REPO=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create -R caixa/repo --body \"Fixes #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-594-4a"
EXIT_594_4A=$?
[ $EXIT_594_4A -eq 2 ] && test_ok "594-4a pr create -R caixa/repo com Fixes #12 sem marcador: exit 2" || test_fail "594-4a pr create -R caixa/repo com Fixes #12 sem marcador: exit 2 (foi $EXIT_594_4A)"
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR="" GH_ISSUE_VIEW_EXIGE_REPO=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh issue close 12 -R caixa/repo"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-594-4b"
EXIT_594_4B=$?
[ $EXIT_594_4B -eq 2 ] && test_ok "594-4b gh issue close 12 -R caixa/repo: exit 2" || test_fail "594-4b gh issue close 12 -R caixa/repo: exit 2 (foi $EXIT_594_4B)"

# (594-5) vizinhos que continuam liberados
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR="" GH_ISSUE_VIEW_EXIGE_REPO=1
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"Segue #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-594-5"
EXIT_594_5=$?
[ $EXIT_594_5 -eq 0 ] && test_ok "594-5 pr create com Segue #12: exit 0" || test_fail "594-5 pr create com Segue #12: exit 0 (foi $EXIT_594_5: $(cat "$SBP/err-594-5"))"

# (594-6) D6: gh issue view sai 0 com stdout VAZIO → leitura falha, não "sem marcador"
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR="" GH_ISSUE_VIEW_SAIDA=vazio
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"Closes #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-594-6"
EXIT_594_6=$?
[ $EXIT_594_6 -eq 2 ] && test_ok "594-6 stdout vazio com exit 0: exit 2" || test_fail "594-6 stdout vazio com exit 0: exit 2 (foi $EXIT_594_6)"
ERR_594_6="$(cat "$SBP/err-594-6")"
echo "$ERR_594_6" | grep -qF "não consegui ler a Issue #12" && test_ok "594-6 stderr diz que não conseguiu ler" || test_fail "594-6 stderr sem 'não consegui ler a Issue #12' ($ERR_594_6)"
echo "$ERR_594_6" | grep -qF "não tem comentário" && test_fail "594-6 stderr diz 'não tem comentário' (leitura lida como ausência)" || test_ok "594-6 stderr não diz 'não tem comentário'"

# (594-7) D6: gh issue view sai 0 com stdout NÃO-JSON → leitura falha
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR="" GH_ISSUE_VIEW_SAIDA=lixo
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"Closes #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-594-7"
EXIT_594_7=$?
[ $EXIT_594_7 -eq 2 ] && test_ok "594-7 stdout não-JSON com exit 0: exit 2" || test_fail "594-7 stdout não-JSON com exit 0: exit 2 (foi $EXIT_594_7)"
ERR_594_7="$(cat "$SBP/err-594-7")"
echo "$ERR_594_7" | grep -qF "não consegui ler a Issue #12" && test_ok "594-7 stderr diz que não conseguiu ler" || test_fail "594-7 stderr sem 'não consegui ler a Issue #12' ($ERR_594_7)"

# (594-8) D6: gh issue view sai 0 com JSON sem `comments` ({}) → leitura falha, não "sem marcador"
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR="" GH_ISSUE_VIEW_SAIDA=objeto
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create --body \"Closes #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-594-8"
EXIT_594_8=$?
[ $EXIT_594_8 -eq 2 ] && test_ok "594-8 JSON sem comments com exit 0: exit 2" || test_fail "594-8 JSON sem comments com exit 0: exit 2 (foi $EXIT_594_8)"
ERR_594_8="$(cat "$SBP/err-594-8")"
echo "$ERR_594_8" | grep -qF "não consegui ler a Issue #12" && test_ok "594-8 stderr diz que não conseguiu ler" || test_fail "594-8 stderr sem 'não consegui ler a Issue #12' ($ERR_594_8)"

# #592: a forma prescrita pelo /feedback tem de passar pelo gate. A extração lê
# o commands/feedback.md REAL do repo; a frase "na primeira linha:" quebra linha
# no arquivo, então o texto é normalizado (espaços colapsados) antes do regex.
# Se a forma não for achada, a forma fica vazia e o caso FALHA (nunca pula).
echo
echo "== #592 forma prescrita pelo /feedback =="
FORMA_592="$(node -e '
const fs = require("fs");
const t = fs.readFileSync(process.argv[1], "utf8").replace(/\s+/g, " ");
const m = t.match(/na primeira linha:\s*`([^`]*)`/);
process.stdout.write(m ? m[1] : "");
' "$SRC/commands/feedback.md")"
FORMA_592="${FORMA_592//'<n>'/591}"
FORMA_592="${FORMA_592//'...'/texto}"
[ -n "$FORMA_592" ] && test_ok "592 forma extraída de commands/feedback.md não é vazia ($FORMA_592)" || test_fail "592 forma extraída de commands/feedback.md é vazia (o regex 'na primeira linha: \`...\`' não achou nada)"

# Sem forma, o gate não roda com um título vazio (que passaria e mascararia a falha).
if [ -n "$FORMA_592" ]; then
  (
    export PATH="$SBP/bin:$PATH"
    PAYLOAD_592="$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN" "gh issue create --title \"$FORMA_592\" --body \"$FORMA_592\"")"
    echo "$PAYLOAD_592" | node "$SRC/hooks/gate-fechar-issue.cjs"
  ) 2>"$SBP/err-592"
  EXIT_592=$?
else
  EXIT_592=99
  : > "$SBP/err-592"
fi
[ $EXIT_592 -eq 0 ] && test_ok "forma prescrita pelo /feedback passa pelo gate" || test_fail "forma prescrita pelo /feedback passa pelo gate (exit $EXIT_592: $(cat "$SBP/err-592"))"

# #594 merge por URL: `gh pr merge <URL>` consulta a Issue no repo da URL, não no
# repo do cwd. O stub acha marcador SÓ sem --repo (GH_MARCADOR_SO_SEM_REPO=1), então
# a Issue homônima com marcador no cwd não pode liberar o merge da URL.
echo
echo "== #594 merge por URL =="
(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR="" GH_MARCADOR_SO_SEM_REPO=1
  export GH_PR_VIEW_BODY="Closes #12"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge https://github.com/caixa/repo/pull/7 --squash"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-594m-1"
EXIT_594M_1=$?
[ $EXIT_594M_1 -eq 2 ] && test_ok "594m-1 pr merge <URL caixa/repo> com Closes #12, marcador só sem --repo: exit 2" || test_fail "594m-1 pr merge <URL caixa/repo> com Closes #12, marcador só sem --repo: exit 2 (foi $EXIT_594M_1: $(cat "$SBP/err-594m-1"))"
ERR_594M_1="$(cat "$SBP/err-594m-1")"
echo "$ERR_594M_1" | grep -qF "Issue #12 não tem comentário" && test_ok "594m-1 stderr cita a Issue #12 sem evidência" || test_fail "594m-1 stderr sem 'Issue #12 não tem comentário' ($ERR_594M_1)"

(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR=1
  export GH_PR_VIEW_BODY="Closes #12"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge https://github.com/caixa/repo/pull/7 --squash"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-594m-2"
EXIT_594M_2=$?
[ $EXIT_594M_2 -eq 0 ] && test_ok "594m-2 mesma URL com marcador (com e sem --repo): exit 0" || test_fail "594m-2 mesma URL com marcador: exit 0 (foi $EXIT_594M_2: $(cat "$SBP/err-594m-2"))"

(
  export PATH="$SBP/bin:$PATH"
  export GH_COM_MARCADOR="" GH_MARCADOR_SO_SEM_REPO=1
  export GH_PR_VIEW_BODY="Closes #12"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr merge 7 --squash"}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-594m-3"
EXIT_594M_3=$?
[ $EXIT_594M_3 -eq 0 ] && test_ok "594m-3 pr merge 7 (número, sem URL) com marcador sem --repo: exit 0 (consulta no cwd)" || test_fail "594m-3 pr merge 7 (número): exit 0 (foi $EXIT_594M_3: $(cat "$SBP/err-594m-3"))"

# #614: Issue citada de outro repo (owner/repo#N ou URL) é consultada NO REPO DELA,
# não no --repo do comando. Antes, a URL de caixa/outro#12 era lida em caixa/alvo,
# e um marcador em caixa/alvo#12 liberava o fechamento de caixa/outro#12 sem evidência.
# GH_MARCADOR_REPO+GH_MARCADOR_NUM dão o marcador só ao par (repo, número) do stub.
echo
echo "== #614 Issue de outro repo: consulta no repo da citação =="

# (614-1) URL de caixa/outro#12, marcador só em caixa/alvo#12 → exit 2 citando caixa/outro#12
(
  export PATH="$SBP/bin:$PATH"
  export GH_MARCADOR_REPO=caixa/alvo GH_MARCADOR_NUM=12 STUB_LOG="$SBP_WIN/log-614-1"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create -R caixa/alvo --body \"Closes https://github.com/caixa/outro/issues/12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-614-1"
EXIT_614_1=$?
[ $EXIT_614_1 -eq 2 ] && test_ok "614-1 URL de caixa/outro#12, marcador só em caixa/alvo#12: exit 2" || test_fail "614-1 URL de caixa/outro#12, marcador só em caixa/alvo#12: exit 2 (foi $EXIT_614_1: $(cat "$SBP/err-614-1"))"
ERR_614_1="$(cat "$SBP/err-614-1")"
echo "$ERR_614_1" | grep -qF "Issue caixa/outro#12 não tem comentário" && test_ok "614-1 stderr nomeia caixa/outro#12" || test_fail "614-1 stderr sem 'Issue caixa/outro#12 não tem comentário' ($ERR_614_1)"
grep -qF "issue view 12 --json comments --repo caixa/outro" "$SBP/log-614-1" && test_ok "614-1 leitura feita no repo da URL (caixa/outro)" || test_fail "614-1 leitura sem 'issue view 12 --json comments --repo caixa/outro' (log: $(cat "$SBP/log-614-1" 2>/dev/null))"

# (614-2) mesmo comando, marcador em caixa/outro#12 → exit 0 (contraprova)
(
  export PATH="$SBP/bin:$PATH"
  export GH_MARCADOR_REPO=caixa/outro GH_MARCADOR_NUM=12
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create -R caixa/alvo --body \"Closes https://github.com/caixa/outro/issues/12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-614-2"
EXIT_614_2=$?
[ $EXIT_614_2 -eq 0 ] && test_ok "614-2 URL de caixa/outro#12, marcador em caixa/outro#12: exit 0" || test_fail "614-2 URL de caixa/outro#12, marcador em caixa/outro#12: exit 0 (foi $EXIT_614_2: $(cat "$SBP/err-614-2"))"

# (614-3) owner/repo#N depois de Fixes, marcador só em caixa/alvo#12 → exit 2 citando caixa/outro#12
(
  export PATH="$SBP/bin:$PATH"
  export GH_MARCADOR_REPO=caixa/alvo GH_MARCADOR_NUM=12
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create -R caixa/alvo --body \"Fixes caixa/outro#12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-614-3"
EXIT_614_3=$?
[ $EXIT_614_3 -eq 2 ] && test_ok "614-3 Fixes caixa/outro#12, marcador só em caixa/alvo#12: exit 2" || test_fail "614-3 Fixes caixa/outro#12, marcador só em caixa/alvo#12: exit 2 (foi $EXIT_614_3: $(cat "$SBP/err-614-3"))"
ERR_614_3="$(cat "$SBP/err-614-3")"
echo "$ERR_614_3" | grep -qF "Issue caixa/outro#12 não tem comentário" && test_ok "614-3 stderr nomeia caixa/outro#12" || test_fail "614-3 stderr sem 'Issue caixa/outro#12 não tem comentário' ($ERR_614_3)"

# (614-4) mesmo comando, marcador em caixa/outro#12 → exit 0
(
  export PATH="$SBP/bin:$PATH"
  export GH_MARCADOR_REPO=caixa/outro GH_MARCADOR_NUM=12
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create -R caixa/alvo --body \"Fixes caixa/outro#12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-614-4"
EXIT_614_4=$?
[ $EXIT_614_4 -eq 0 ] && test_ok "614-4 Fixes caixa/outro#12, marcador em caixa/outro#12: exit 0" || test_fail "614-4 Fixes caixa/outro#12, marcador em caixa/outro#12: exit 0 (foi $EXIT_614_4: $(cat "$SBP/err-614-4"))"

# (614-5) vizinho: Closes #12 sem repo na citação, marcador em caixa/alvo#12 → exit 0
(
  export PATH="$SBP/bin:$PATH"
  export GH_MARCADOR_REPO=caixa/alvo GH_MARCADOR_NUM=12
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create -R caixa/alvo --body \"Closes #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-614-5"
EXIT_614_5=$?
[ $EXIT_614_5 -eq 0 ] && test_ok "614-5 Closes #12 com -R caixa/alvo, marcador em caixa/alvo#12: exit 0" || test_fail "614-5 Closes #12 com -R caixa/alvo, marcador em caixa/alvo#12: exit 0 (foi $EXIT_614_5: $(cat "$SBP/err-614-5"))"

# (614-6) vizinho: Segue #12 → exit 0 (não é fechamento)
(
  export PATH="$SBP/bin:$PATH"
  export GH_MARCADOR_REPO=caixa/alvo GH_MARCADOR_NUM=12
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create -R caixa/alvo --body \"Segue #12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-614-6"
EXIT_614_6=$?
[ $EXIT_614_6 -eq 0 ] && test_ok "614-6 Segue #12: exit 0" || test_fail "614-6 Segue #12: exit 0 (foi $EXIT_614_6: $(cat "$SBP/err-614-6"))"

# (614-7) FALSA_CHAVE com owner/repo#N: português depois de Fecha → exit 2, sugere Closes caixa/outro#12
(
  export PATH="$SBP/bin:$PATH"
  PAYLOAD='{"cwd":"'"$SBP_WIN"'","tool_name":"Bash","tool_input":{"command":"gh pr create -R caixa/alvo --body \"Fecha caixa/outro#12\""}}'
  echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
) 2>"$SBP/err-614-7"
EXIT_614_7=$?
[ $EXIT_614_7 -eq 2 ] && test_ok "614-7 Fecha caixa/outro#12 (palavra falsa): exit 2" || test_fail "614-7 Fecha caixa/outro#12 (palavra falsa): exit 2 (foi $EXIT_614_7: $(cat "$SBP/err-614-7"))"
ERR_614_7="$(cat "$SBP/err-614-7")"
echo "$ERR_614_7" | grep -qF "Closes caixa/outro#12" && test_ok "614-7 stderr sugere Closes caixa/outro#12" || test_fail "614-7 stderr sem 'Closes caixa/outro#12' ($ERR_614_7)"

# (#699/#703/#708) bash -c com argumento posicional, --, exec -a, builtin e cmd //c.
# Payload real de PreToolUse (Bash) pelo caso_gate. Em `bash -c` o script e so a
# primeira palavra depois do -c (D1): $0, $1... nao rodam. Sai 2 quando essa palavra
# leva gh de escrita; sai 0 quando o gh esta so nos argumentos ou nao existe.
echo
echo "== (#699/#703/#708) bash -c com argumento posicional, --, exec -a, builtin e cmd //c =="
caso_gate f699-1 2 'bash -c "gh issue close 12" x'
caso_gate f699-2 2 $'bash -c \'gh pr merge 5\' x'
caso_gate f699-3 2 'sh -c "gh issue close 12" _'
caso_gate f699-4 2 $'bash -c \'gh issue close 12\' x y'
caso_gate f699-5 2 'bash -c "gh issue close 12" -- x'
caso_gate f699-6 2 $'bash -c -- \'gh pr merge 5\''
caso_gate f699-7 2 $'exec -a x bash -c \'gh issue close 12\''
caso_gate f699-8 2 $'builtin eval \'gh issue close 12\''
caso_gate f699-9 2 $'cmd //c bash -c "echo"\' \\"; gh issue close 12\''
caso_gate f699-10 2 $'eval "echo"\' \\"; gh issue close 12\''
caso_gate f699-11 2 $'cmd /c bash -c "echo"\' \\"; gh issue close 12\''
caso_gate f699-12 2 $'bash -c "echo"\' " x "; gh issue close 12\''
caso_gate f699-13 2 $'bash -c \'echo \'"\'"\' x \'"\'"\'; gh issue close 12\''
caso_gate f699-14 2 $'bash -c -x \'gh issue close 12\' x'
caso_gate f699-15 2 $'exec -la x bash -c \'gh issue close 12\''
caso_gate f699-16 2 $'eval -- \'gh issue close 12\''
caso_gate f699-17 2 $'bash -c \'eval -- "gh issue close 12"\''
caso_gate f699-18 2 'cmd /q /c "gh issue close 12"'
caso_gate f699-19 2 'cmd /c "gh issue close 12"'
caso_gate f699-20 2 $'bash -c "echo"\'x; gh issue close 12\''
caso_gate f699-21 2 $'bash -c "gh issue close 12"\' x\''
caso_gate f699-22 2 $'bash -c \'gh issue close 12\'" x"'
# Executavel em palavra mista (revisao de seguranca do 9d82b5f9): o token do
# executavel sai pelo valor, nunca pelo texto original (`"ba"s\h` e `bash`).
caso_gate f699-26 2 $'"ba"s\\h -c "gh issue close 12"'
caso_gate f699-27 2 $'\'ba\'s\\h -c "gh pr merge 5"'
caso_gate f699-28 2 $'timeout 5 "ba"s\\h -c "gh issue close 12"'
caso_gate f699-29 2 $'"e"\'val\' "gh issue close 12"'
# Valor do executavel com uma especie de aspa dentro (revisao de seguranca do 96d90aa4).
caso_gate f699-30 2 $'\'/tmp/x\'"\'"/bash -c "gh issue close 12"'
caso_gate f699-31 2 $'\'/tmp/x"\'/bash -c "gh issue close 12"'
# As duas especies de aspa, e aspa com contrabarra (revisao de seguranca do 80c4c70a).
caso_gate f699-32 2 $'\'/tmp/a"\'"\'"/bash -c "gh issue close 12"'
caso_gate f699-33 2 $'\'C:\\x\'"\'"\'\\bash\' -c "gh issue close 12"'
caso_gate f699-34 0 $'\'/tmp/x\'"\'"/bash -c "echo oi"'
caso_gate f699-23 0 $'bash -c \'echo hi\' x'
caso_gate f699-24 0 $'bash -c -- \'echo hi\''
caso_gate f699-25 0 $'bash -c \'echo hi\' x -I"C:\\x"'
caso_gate f699-26 0 'builtin echo x'
caso_gate f699-27 0 $'bash -c -x \'echo hi\' x'
caso_gate f699-28 0 $'bash -c "echo"\'x\''
caso_gate f699-29 0 $'bash -c "echo hi" x -I"C:\\x"'
caso_gate f699-30 0 $'bash -c \'gh issue view 12\' x'

# Rodada 14 (D2/D3/D4/D5): casos com ferramenta explicita (Bash ou PowerShell)
caso_ferr() { # $1 rotulo, $2 exit esperado, $3 ferramenta, $4 comando
  local rot="$1" esp="$2" ferr="$3" cmd="$4" ex
  echo
  echo "== ($rot) exit $esp [$ferr]: $cmd =="
  (
    export PATH="$SBP/bin:$PATH"
    PAYLOAD=$(node -e 'const [cwd,tool,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:tool,tool_input:{command:cmd}}))' "$SBP_WIN" "$ferr" "$cmd")
    echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
  ) 2>"$SBP/err-$rot"
  ex=$?
  [ $ex -eq "$esp" ] && test_ok "$rot exit $esp" || test_fail "$rot exit $esp (foi $ex: $(cat "$SBP/err-$rot"))"
}

# Caso (#694): $IFS divide a palavra no bash; o gate troca $IFS e ${IFS} por espaco no comando inteiro
echo
echo '== (#694) $IFS divide a palavra =='
caso_ferr r14-ifs-1 2 Bash 'gh$IFS issue close 12'
caso_ferr r14-ifs-2 2 Bash 'gh${IFS}issue${IFS}close${IFS}12'
caso_ferr r14-ifs-3 2 Bash $'echo "$(echo \')\'; gh${IFS}issue close 12)"'
caso_ferr r14-ifs-4 2 Bash 'echo "$(echo ${x:-)} ; gh issue close 12)"'
caso_ferr r14-ifs-5 2 Bash 'echo "$(printf %s ${y/)/} && gh issue close 12)"'
caso_ferr r14-ifs-6 2 Bash $'bash <<<$\'gh issue close 12\''
caso_ferr r14-ifs-7 2 Bash $'bash <<< $\'gh issue close 12\''
caso_ferr r14-ifs-8 2 Bash $'bash <<<$"gh issue close 12"'
caso_ferr r14-ifs-9 0 Bash 'echo "$IFS"'
caso_ferr r14-ifs-10 0 Bash 'IFS=: read a b <<< "x:y"'
caso_ferr r14-ifs-11 0 Bash 'echo "${x:-a}"'
caso_ferr r14-ifs-12 0 Bash $'cat <<< $\'texto\''
caso_ferr r14-ifs-13 0 Bash 'echo $IFSX'

# Caso (#692, D4c): no PowerShell a crase escapa o caractere seguinte e nao abre substituicao
echo
echo '== (#692) PowerShell: crase escapa o caractere seguinte =='
caso_ferr r14-ps-1 2 PowerShell 'echo `"; gh issue close 12'
caso_ferr r14-ps-2 0 PowerShell 'Write-Host "a`tb"'

# Caso (#692, D4b): here-string com $' e $" le a palavra inteira ate a aspa que fecha
echo
echo '== (#692) here-string com $ e aspas: palavra inteira =='
caso_ferr r14-hs-1 0 Bash $'bash <<<$\'echo hi\''

# Caso (#692, D4a): ${...} dentro de $(...) nao conta parenteses
echo
echo '== (#692) ${...} dentro de $(...) =='
caso_ferr r14-ex-1 2 Bash 'echo "$(echo ${x:-)}; gh issue close 12)"'
caso_ferr r14-ex-2 0 Bash 'echo "$(echo ${x:-)})"'

# Caso (#706, D5): o resto depois do delimitador de heredoc comeca depois dele
echo
echo '== (#706) resto depois do delimitador de heredoc =='
caso_ferr r14-d5-1 2 Bash $'cat > novo.md <<\'EOF\'\nx\nEOF\ngh issue close 12'
# gh literal no corpo do heredoc barra desde antes desta rodada (falha fechada).
caso_ferr r14-d5-2 2 Bash $'cat > novo.md <<\'EOF\'\ngh issue close 12\nEOF\necho ok'

# Caso (#692, D4d): orcamento de caracteres varridos, somado em todas as recursoes
echo
echo '== (#692) orcamento: 3000 $(true) planos saem 0 =='
(
  node -e 'const fs=require("fs");fs.writeFileSync(process.argv[2],JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:"echo "+"$(true) ".repeat(3000)}}))' "$SBP_WIN" "$SBP/orc-planos.json"
  node "$SRC/hooks/gate-fechar-issue.cjs" < "$SBP/orc-planos.json"
) 2>"$SBP/err-orc-planos"
EXIT_ORC_PLANOS=$?
[ $EXIT_ORC_PLANOS -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_ORC_PLANOS: $(head -c 300 "$SBP/err-orc-planos"))"

echo
echo '== (#692) orcamento: 16 niveis de "$(echo ..)" com 400 KB e gh saem 2 em menos de 5 s =='
node -e 'const fs=require("fs");let s="x".repeat(400*1024-16*12-40)+" gh issue close 12";for(let i=0;i<16;i++)s="echo \"$(echo "+s+")\"";fs.writeFileSync(process.argv[2],JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:s}}))' "$SBP_WIN" "$SBP/orc-400k.json"
ORC_T0=$(date +%s%3N)
node "$SRC/hooks/gate-fechar-issue.cjs" < "$SBP/orc-400k.json" 2>"$SBP/err-orc-400k"
EXIT_ORC_400K=$?
ORC_MS=$(( $(date +%s%3N) - ORC_T0 ))
[ $EXIT_ORC_400K -eq 2 ] && [ $ORC_MS -lt 5000 ] && test_ok "exit 2 em ${ORC_MS} ms" || test_fail "exit $EXIT_ORC_400K em ${ORC_MS} ms (esperado 2 em menos de 5000 ms)"

# Caso (#692, D4d): orcamento estourado barra SEMPRE (falha fechada). Procurar o gh
# no estouro deixava passar flag entre substantivo e verbo, expansao de chaves e
# caminho antes do gh (revisoes de seguranca dos commits 3f3f2e11 e f4418818).
orc_estoura() {
  local nome="$1" esperado="$2" cauda="$3"
  echo
  echo "== (#692) orcamento estourado: $nome → exit $esperado =="
  node -e 'const fs=require("fs");let s="x".repeat(400*1024-16*12-40)+" "+process.argv[3];for(let i=0;i<16;i++)s="echo \"$(echo "+s+")\"";fs.writeFileSync(process.argv[2],JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:s}}))' "$SBP_WIN" "$SBP/orc-est.json" "$cauda"
  node "$SRC/hooks/gate-fechar-issue.cjs" < "$SBP/orc-est.json" 2>"$SBP/err-orc-est"
  local ex=$?
  [ $ex -eq "$esperado" ] && test_ok "exit $esperado" || test_fail "exit $ex (esperado $esperado: $(head -c 200 "$SBP/err-orc-est"))"
}
orc_estoura "gh issue -R o/r close 12" 2 'gh issue -R o/r close 12'
orc_estoura "gh issue {close,} 12" 2 'gh issue {close,} 12'
orc_estoura "/usr/bin/gh issue close 12" 2 '/usr/bin/gh issue close 12'
orc_estoura "sem gh tambem barra" 2 'ghost high a-gh'

# Casos (rodada 14, revisao 2 da tarefa 3; achados 1, 3, 6 e 12 da critica r14-v1).
# Achado 1: aspa solta no corpo de heredoc ou em comentario nao esconde o $IFS da linha seguinte.
echo
echo '== (r14v2-ifs) aspa solta antes do gh${IFS} sai 2 =='
caso_ferr r14v2-ifs-1 2 Bash $'git commit -F - <<\'EOF\'\nDon\'t do it\nEOF\ngh${IFS}issue${IFS}close${IFS}12'
caso_ferr r14v2-ifs-2 2 Bash $'echo hi # don\'t\ngh${IFS}issue${IFS}close${IFS}12'
caso_ferr r14v2-ifs-3 2 Bash $'echo "$(printf \'%s\' "x\'y")" ; gh${IFS}issue${IFS}close${IFS}12'

# Achado 3 (D4b) e achado 12: no here-string com $'...', aspa escapada e \n, \t e \r viram o caractere real.
echo
echo '== (r14v2-hs) here-string com $'"'"'...'"'"' e escapes do ANSI-C =='
caso_ferr r14v2-hs-1 2 Bash $'bash <<< $\'echo \\\'hi\\\'; gh issue close 12\''
caso_ferr r14v2-hs-2 2 Bash $'bash <<< $\'echo hi\\ngh issue close 12\''
caso_ferr r14v2-hs-3 2 Bash $'bash <<< $\'gh\\tissue\\tclose\\t12\''

# Achado 3 (D5): o resto depois do delimitador comeca depois dele. Legitimo, sai 0.
echo
echo '== (r14v2-d5) gh depois de heredoc com && sai 0 =='
caso_ferr r14v2-d5-1 0 Bash $'cat > novo.md <<\'EOF\' && gh pr create --title t --body-file novo.md\nx termo\nEOF'

# Achado 3: comandos legitimos que nao podem virar 2 com a troca de $IFS.
echo
echo '== (r14v2-zero) comandos legitimos saem 0 =='
caso_ferr r14v2-zero-1 0 Bash 'echo "$IFS"'
# Comentario: aspa dentro de `# ...` nao abre trecho citado (revisao 1).
caso_ferr r14v2-com-1 2 Bash $'echo hi # don\'t\ngh issue close 12'
caso_ferr r14v2-com-2 0 Bash $'echo "a#b" # it\'s\necho ok'
caso_ferr r14v2-com-3 2 Bash 'echo $# x; gh issue close 12'
# `#` que o gate toma por comentario sem ser (espaco escapado): gh no texto barra.
caso_ferr r14v2-com-4 2 Bash $'echo a\\ #; gh issue close 12'
caso_ferr r14v2-com-5 0 Bash $'echo hi # nota sem nada'
# PowerShell: a regra de comentario do Bash nao vale (`<# ... #>` e bloco).
caso_ferr r14v2-com-6 2 PowerShell '<# x #> ; gh issue close 12'
# Revisao de seguranca do commit 3b895b33: comentario no PowerShell (linha e bloco),
# e o texto do comentario achatado sem $, parenteses e chaves.
caso_ferr r14v2-com-7 2 PowerShell $'echo hi # don\'t\ngh issue close 12'
caso_ferr r14v2-com-8 2 PowerShell $'<# don\'t #> ; gh issue close 12'
caso_ferr r14v2-com-9 0 PowerShell '<# bloco #> Write-Host oi'
caso_ferr r14v2-com-10 2 Bash $'echo a\\ #; g$()h issue close 12'
# `${` aberto numa linha e fechado na seguinte: o `#` dentro dele nao e comentario.
caso_ferr r14v2-com-11 2 Bash $'echo ${x:-\na #b}; gh issue close 12'
# Chave aninhada antes do `#` (revisao de seguranca do commit 6207a501).
caso_ferr r14v2-com-13 2 Bash $'echo ${x:-${y}\na #b}; gh issue close 12'
# $IFS colado no `#` e espaco escapado por crase no PowerShell (revisao de
# seguranca do commit 18ecb4bf): o `#` fica no meio da palavra, nao e comentario.
caso_ferr r14v2-com-14 2 Bash 'echo a$IFS#; gh issue close 12'
caso_ferr r14v2-com-15 2 PowerShell 'echo a` #; gh issue close 12'
caso_ferr r14v2-com-16 0 PowerShell 'Write-Host oi # gh issue close 12'
# Revisao 2 da zerar-issues-14: `((` aritmetico, bloco <# #> sem `;`, contrabarra no
# fim de linha de comentario, e `$` seguido de aspa dentro de aspas (regex).
caso_ferr r14v3-1 2 Bash '(( 1 # 2 )); gh issue close 12'
caso_ferr r14v3-2 2 PowerShell '<# nota #> gh issue close 12'
caso_ferr r14v3-3 2 Bash $'echo hi #x\\\ngh issue close 12'
caso_ferr r14v3-4 0 Bash $'bash -c "ls | grep \'x$\'"'
caso_ferr r14v3-5 0 Bash $'eval "grep \'x$\' f"'
# `#` talvez citado com contrabarra no fim: a juncao com gh barra (revisao de
# seguranca do commit 4fb5da84); sem gh, passa.
caso_ferr r14v3-6 2 Bash $'echo "a #b"; gh issue \\\nclose 12'
# Falso positivo que a regra de comentario criou e a base nao tinha: `#` citado
# no corpo de um gh legitimo com continuacao de linha (revisao do 9f85ee5b).
caso_ferr r14v4-13 0 Bash $'gh issue comment 5 --body "ver #3" \\\n  --repo o/r'
caso_ferr r14v4-14 0 Bash $'gh pr view 5 # status \\\nls'
# Rastreio de aspas enganado (aspa solta no corpo do heredoc): a leitura extra
# junta as linhas de baixo como o bash junta (revisao do commit 39c15107).
# Revisao 3: `$'` citado no texto do eval/iex e ancora de regex, e continuacao
# longa nao tem teto de linhas. Qualquer `((` antes do `#` deixa o comentario
# duvidoso: citar gh nele barra (custo aceito, como o do `${`), sem gh passa.
caso_ferr r14v5-1 2 Bash 'n=$(( n + 1 )) # chamadas ao gh'
caso_ferr r14v5-6 0 Bash 'n=$(( n + 1 )) # contador'
caso_ferr r14v5-7 2 Bash 'echo $[ 1 # 2 ]; gh issue close 12'
caso_ferr r14v5-8 2 Bash '[[ 1 # 2 ]]; gh issue close 12'
caso_ferr r14v5-2 2 Bash 'echo "))"; (( 1 # 2 )); gh issue close 12'
caso_ferr r14v5-5 2 Bash '(( $((1)) # 2 )); gh issue close 12'
caso_ferr r14v5-3 0 Bash "iex \"Get-ChildItem | Where-Object Name -match 'x\$'\""
_r14v5_bs='\'
_r14v5_nl='
'
_r14v5_cont="echo hi #c ${_r14v5_bs}${_r14v5_nl}"
for _i in $(seq 100); do _r14v5_cont+="${_r14v5_bs}${_r14v5_nl}"; done
_r14v5_cont+="echo ok"
caso_ferr r14v5-4 0 Bash "$_r14v5_cont"
caso_ferr r14v4-15 2 Bash $'cat <<EOF\n"\nEOF\necho x #c\\\ng\\\nh issue close 12'
caso_ferr r14v3-7 0 Bash $'echo "a #b" \\\necho ok'
# Revisoes de seguranca dos commits 4fb5da84 e 16571bcd: `$IFS` colado em `#`,
# linhas de comentario seguidas terminando em contrabarra, e .ps1 com construcao.
caso_ferr r14v4-1 2 Bash 'gh issue close$IFS#12'
caso_ferr r14v4-2 2 Bash $'echo a #x\\\n# y\\\n# z\\\ngh issue close 12'
caso_ferr r14v4-3 0 Bash $'echo a #x\\\n# y\\\necho ok'
caso_ferr r14v4-5 2 Bash $'echo "a #b"; g\\\nh issue close 12'
caso_ferr r14v4-6 2 Bash $'echo a\\ #b; g\\\nh issue close 12'
caso_ferr r14v4-7 2 Bash $'echo a\\ #b; g\\\n\\\nh issue close 12'
caso_ferr r14v4-8 0 Bash $'echo a # nota\\\nls -la'
caso_ferr r14v4-9 0 Bash 'pwsh ./scripts/x.ps1'
# #898: depois de -File a variavel so escolhe a pasta do script ou preenche um argumento dele.
caso_ferr i898-1 0 Bash 'S=C:/tmp; powershell.exe -NoProfile -ExecutionPolicy Bypass -File $S/a.ps1 $S/b.png'
caso_ferr i898-2 0 Bash 'pwsh -File "$S/a.ps1" -Saida "$S/b c.png"'
caso_ferr i898-3 0 Bash 'pwsh -File ${S}/a.ps1 "${T}"'
caso_ferr i898-4 0 Bash 'powershell -File "$S"/sub/a.ps1'
caso_ferr i898-5 0 PowerShell 'powershell -File $S\a.ps1 $T'
caso_ferr i898-6 2 Bash 'pwsh -Command "$x"'
caso_ferr i898-7 2 Bash 'pwsh $S/a.ps1'
caso_ferr i898-8 2 Bash 'pwsh -File $S'
caso_ferr i898-9 2 Bash 'pwsh -File $S/$N.ps1'
caso_ferr i898-10 2 Bash 'pwsh -File $S/a.ps1 "$(cat x)"'
caso_ferr i898-11 2 Bash 'pwsh -File $S/a.ps1 "${x:-$(cat x)}"'
caso_ferr i898-12 2 Bash 'pwsh $OPT -File $S/a.ps1'
caso_ferr i898-13 2 Bash 'pwsh -File $S/a.ps1; gh issue close 12'
caso_ferr i898-14 2 Bash 'pwsh -File $S/a.ps1 gh issue close 12'
caso_ferr i898-15 2 Bash 'pwsh -NoProfile -Command "$S/a.ps1"'
caso_ferr i898-16 2 Bash 'pwsh -File "$(cat x)/a.ps1"'
caso_ferr i898-17 2 Bash 'powershell -NoProfile -wd -File ./a.ps1 "$T"'
caso_ferr i898-18 2 Bash 'powershell -ep -File ./a.ps1 "$T"'
caso_ferr i898-19 2 Bash 'powershell -ExecutionPolicy -File ./a.ps1 "$T"'
caso_ferr i898-21 2 Bash 'powershell -n -File ./a.ps1 "$T"'
caso_ferr i898-22 0 Bash 'pwsh -File a.ps1 "$T"'
caso_ferr i898-23 2 Bash 'pwsh -File $N.ps1'
caso_ferr i898-24 2 Bash 'powershell -ep $X'
caso_ferr i898-25 2 Bash 'powershell -ExecutionPolicy $X'
caso_ferr i898-26 2 Bash 'pwsh -ep $X -File ./a.ps1'
caso_ferr i898-27 2 Bash 'pwsh -ep By"pass"$X -File ./a.ps1'
caso_ferr i898-28 0 Bash 'pwsh -WorkingDirectory "$D" -File ./a.ps1'
caso_ferr i898-29 2 Bash 'pwsh -WorkingDirectory "$@"'
caso_ferr i898-30 2 Bash 'pwsh -WorkingDirectory "${A[@]}" -File ./a.ps1'
caso_ferr i898-31 0 Bash 'pwsh -WorkingDirectory "${D}/x y" -File ./a.ps1'
caso_ferr i898-32 2 Bash 'pwsh -OutputFormat "Text"$X'
# #900: aspas e variavel na mesma palavra. O bash divide o que ficou fora das aspas.
caso_ferr i900-1 2 Bash 'pwsh -WorkingDirectory "."$X -File ./a.ps1'
caso_ferr i900-2 2 Bash 'pwsh -WorkingDirectory $X"" -File ./a.ps1'
caso_ferr i900-3 2 Bash 'pwsh -wo "$D"$X -File ./a.ps1'
caso_ferr i900-4 2 Bash 'timeout 5 pwsh -SettingsFile "a"$X -File ./a.ps1'
caso_ferr i900-5 0 Bash 'pwsh -WorkingDirectory "$D"/sub -File ./a.ps1'
caso_ferr i900-6 0 Bash "pwsh -WorkingDirectory './a b'/c -File ./a.ps1"
caso_ferr i900-7 2 Bash 'pwsh -wd "."$X -File ./a.ps1'
caso_ferr i900-8 2 Bash "bash -c 'pwsh -WorkingDirectory \".\"\$X -File ./a.ps1'"
caso_ferr i900-9 2 Bash 'pwsh -NoProfile$X -File ./a.ps1'
caso_ferr i900-10 2 Bash 'pwsh -WorkingDirectory"."$X -File ./a.ps1'
caso_ferr i900-11 2 Bash 'pwsh -WorkingDirectory a\ b$X -File ./a.ps1'
caso_ferr i900-12 2 Bash 'pwsh -ep a\ b$X -File ./a.ps1'
caso_ferr i900-13 2 Bash 'pwsh -NoProfile\ $X -File ./a.ps1'
caso_ferr i900-14 0 Bash 'pwsh -WorkingDirectory a\ b -File ./a.ps1'
caso_ferr i900-15 2 Bash 'pwsh "-WorkingDirectory" "$D"\ $X -File ./a.ps1'
caso_ferr i900-16 0 Bash 'pwsh -WorkingDirectory "$D"/a\ b -File ./a.ps1'
caso_ferr i900-17 2 Bash 'pwsh -WorkingDirectory "$D"/sub -Command "gh issue close 12"'
caso_ferr i900-18 2 Bash 'pwsh -WorkingDirectory "."/sub -EncodedCommand ZwBoAA=='
caso_ferr i900-19 2 Bash "pwsh -WorkingDirectory './a'/sub -Command \"gh issue close 12\""
caso_ferr i900-20 2 Bash 'pwsh -WorkingDirectory a\ $X -File ./a.ps1'
caso_ferr i900-21 2 Bash 'pwsh -WorkingDirectory \"$X -File ./a.ps1'
caso_ferr i900-22 2 Bash 'pwsh -WorkingDirectory ${X} -File ./a.ps1'
caso_ferr i900-23 2 Bash 'pwsh -WorkingDirectory "."${X} -File ./a.ps1'
caso_ferr i900-24 2 Bash 'pwsh -NoProfile${X} -File ./a.ps1'
caso_ferr i900-25 0 Bash 'pwsh -WorkingDirectory "${X}" -File ./a.ps1'
caso_ferr i900-26 0 PowerShell 'powershell -NoProfile:$false -File ./a.ps1'
caso_ferr i900-27 2 Bash 'powershell -NoProfile:$false -File ./a.ps1'
caso_ferr i900-28 2 Bash "pwsh -WorkingDirectory a\\'b -Command 'gh issue close 12'"
caso_ferr i900-29 2 Bash 'pwsh -WorkingDirectory \"x -Command "gh issue close 12"'
caso_ferr i900-30 2 Bash "pwsh -ep a\\'b -Command 'gh issue close 12'"
caso_ferr i900-31 2 Bash 'pwsh -WorkingDirectory "a\"b" -Command "gh issue close 12"'
caso_ferr i900-32 0 Bash "pwsh -WorkingDirectory \"it's\" -File ./a.ps1"
caso_ferr i898-20 0 Bash 'powershell -nop -noni -ep Bypass -wi Hidden -File $S/a.ps1 "$T"'
caso_ferr r14v4-10 2 Bash $'echo a;(#x\\\ngh issue close 12)'
caso_ferr r14v4-11 0 Bash 'powershell x.ps1'
caso_ferr r14v4-12 2 Bash "powershell x.ps1 ';' g''h issue close 12"
caso_ferr r14v4-4 2 Bash 'powershell "Write-Host `$x; .\x.ps1"'
# Com qualquer `${` antes, o comentario e duvidoso e citar gh barra: custo aceito
# da falha fechada (a contagem de chaves e enganavel por aninhamento).
caso_ferr r14v2-com-12 2 Bash $'echo ${x} ok\nls # gh pr merge 7'

echo
echo '== (r14v2) "$(cat <<A sem fechamento repetido em 400 KB sai 2 em menos de 5 s =='
node -e 'const fs=require("fs");let s="echo ";const u="\"$(cat <<\x27A\x27\n)\" ";while(s.length<400*1024)s+=u;fs.writeFileSync(process.argv[2],JSON.stringify({cwd:process.argv[1],tool_name:"Bash",tool_input:{command:s}}))' "$SBP_WIN" "$SBP/orc-sticky.json"
STK_T0=$(date +%s%3N)
timeout 60 node "$SRC/hooks/gate-fechar-issue.cjs" < "$SBP/orc-sticky.json" 2>"$SBP/err-orc-sticky"
EXIT_STK=$?
STK_MS=$(( $(date +%s%3N) - STK_T0 ))
[ $EXIT_STK -eq 2 ] && [ $STK_MS -lt 5000 ] && test_ok "exit 2 em ${STK_MS} ms" || test_fail "exit $EXIT_STK em ${STK_MS} ms (esperado 2 em menos de 5000 ms)"

# Achado 6: o orcamento cobra o trecho varrido por "$(, nao o resto do comando a cada um.
cat > "$SBP/gera-orc-linear.cjs" <<'JS'
const fs = require("fs");
const [cwd, out1, out2] = process.argv.slice(2);
const s1 = "bash <<'EOF'\n" + Array(300).fill('echo "$(date +%s) $(hostname)" > /tmp/x').join("\n") + "\nEOF";
const s2 = Array(500).fill('echo "$(echo a)"').join("; ");
fs.writeFileSync(out1, JSON.stringify({ cwd, tool_name: "Bash", tool_input: { command: s1 } }));
fs.writeFileSync(out2, JSON.stringify({ cwd, tool_name: "Bash", tool_input: { command: s2 } }));
JS
node "$SBP/gera-orc-linear.cjs" "$SBP_WIN" "$SBP/orc-heredoc.json" "$SBP/orc-aninhado.json"
echo
echo '== (r14v2-orc) 300 linhas de "$(...)" num heredoc sai 0 =='
node "$SRC/hooks/gate-fechar-issue.cjs" < "$SBP/orc-heredoc.json" 2>"$SBP/err-orc-heredoc"
EXIT_ORC_HEREDOC=$?
[ $EXIT_ORC_HEREDOC -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_ORC_HEREDOC: $(head -c 300 "$SBP/err-orc-heredoc"))"
echo
echo '== (r14v2-orc) 500 "$(echo a)" separados por ; saem 0 =='
node "$SRC/hooks/gate-fechar-issue.cjs" < "$SBP/orc-aninhado.json" 2>"$SBP/err-orc-aninhado"
EXIT_ORC_ANINHADO=$?
[ $EXIT_ORC_ANINHADO -eq 0 ] && test_ok "exit 0" || test_fail "exit code (foi $EXIT_ORC_ANINHADO: $(head -c 300 "$SBP/err-orc-aninhado"))"

echo
echo "== gates-sem-ruido D5: merge julgado pelo segmento =="
D="$SBP_WIN"
# legitimos: o que vem antes do merge e inerte (cd D, gh pr view), a descricao sem palavra-chave passa
pm "cd D && gh pr merge 5 --repo dono/repo --squash passa" 0 "cd $D && gh pr merge 5 --repo dono/repo --squash"
pm "gh pr merge 5 --squash 2>&1 | tail -2 passa" 0 'gh pr merge 5 --squash 2>&1 | tail -2'
pm "gh pr view 5 --json state; gh pr merge 5 --squash passa" 0 'gh pr view 5 --json state; gh pr merge 5 --squash'
pm "gh pr merge 5 --squash; echo fim passa" 0 'gh pr merge 5 --squash; echo fim'
# a conferencia de evidencia continua valendo no segmento do merge
GH_PR_VIEW_BODY="Closes #321" pm "cd D && gh pr merge 5 --squash com Closes #321 sem marcador barra" 2 "cd $D && gh pr merge 5 --squash"
if grep -q '321' "$SBP/err-pm" && ! grep -q 'sozinho' "$SBP/err-pm"; then test_ok "motivo cita #321 e nao 'sozinho'"; else test_fail "motivo do Closes #321 (err-pm): $(head -c 200 "$SBP/err-pm")"; fi
# contornos que continuam barrando
pm "export GH_REPO=dono/outro; gh pr merge 5 barra" 2 'export GH_REPO=dono/outro; gh pr merge 5'
pm "GH_REPO=dono/outro gh pr merge 5 barra" 2 'GH_REPO=dono/outro gh pr merge 5'
pm 'cd "$D" && gh pr merge 5 barra' 2 'cd "$D" && gh pr merge 5'
pm "(cd D; gh pr merge 5) barra" 2 "(cd $D; gh pr merge 5)"
pm "gh pr merge 5 | sh barra" 2 'gh pr merge 5 | sh'
pm "gh pr merge 5 | tail -2 | sh barra" 2 'gh pr merge 5 | tail -2 | sh'
pm "git checkout outra && gh pr merge 5 barra" 2 'git checkout outra && gh pr merge 5'
pm "alias gh=x; gh pr merge 5 barra" 2 'alias gh=x; gh pr merge 5'
pm "gh pr merge 5 > log.txt barra" 2 'gh pr merge 5 > log.txt'
pm "gh pr merge 5 && gh pr merge 6 barra" 2 'gh pr merge 5 && gh pr merge 6'
pm "cd D && gh pr merge 5 pela ferramenta PowerShell barra" 2 "cd $D && gh pr merge 5" PowerShell
pm "gh pr merge 5; gh issue close 12 barra" 2 'gh pr merge 5; gh issue close 12'
# extras (aperto do segundo merge e do || depois do merge)
pm "gh pr merge 5 || echo x barra" 2 'gh pr merge 5 || echo x'
pm "gh pr merge 5 --squash; gh.exe pr merge 6 --squash barra (segundo merge)" 2 'gh pr merge 5 --squash; gh.exe pr merge 6 --squash'
pm "gh pr merge 5 --squash; gh -R dono/outro pr merge 6 --squash barra (segundo merge)" 2 'gh pr merge 5 --squash; gh -R dono/outro pr merge 6 --squash'

echo
echo "== gates-sem-ruido D5 aperto: cada merge pelo próprio texto =="
# Achado 6 do revisar: leitura de PR depois do merge passa; outro gh depois dele barra.
pm "gh pr merge 5 --squash; gh pr view 5 --json state passa" 0 'gh pr merge 5 --squash; gh pr view 5 --json state'
pm "gh pr merge 5 --squash && gh pr view 5 --json state,mergedAt passa" 0 'gh pr merge 5 --squash && gh pr view 5 --json state,mergedAt'
pm "gh pr merge 5 --squash 2>&1 | tail -2; gh pr checks 5 passa" 0 'gh pr merge 5 --squash 2>&1 | tail -2; gh pr checks 5'
pm "gh pr merge 5 --squash; gh pr list barra (so leitura view/checks/status)" 2 'gh pr merge 5 --squash; gh pr list'
pm "gh pr merge 5 --squash; gh pr view 5 --json state; gh pr me''rge 6 barra" 2 "gh pr merge 5 --squash; gh pr view 5 --json state; gh pr me''rge 6 --body x"
# barram: o segundo merge escondido em forma que a checagem de substring 'merge' nao ve
pm "gh pr merge 5 --squash; gh pr me''rge 6 --body Closes #12 barra" 2 "gh pr merge 5 --squash; gh pr me''rge 6 --body \"Closes #12\""
pm "gh pr merge 5 --squash; g\\h pr merge 6 --body Closes #12 barra" 2 'gh pr merge 5 --squash; g\h pr merge 6 --body "Closes #12"'
pm '"gh" pr merge 6 com --body Closes #12 barra' 2 'gh pr merge 5 --squash; "gh" pr merge 6 --body "Closes #12"'
# barram: cd com caminho que nao e literal seguro (repositorio incerto)
pm "cd ~ && gh pr merge 5 --squash barra" 2 'cd ~ && gh pr merge 5 --squash'
pm "cd - && gh pr merge 5 --squash barra" 2 'cd - && gh pr merge 5 --squash'
pm "cd x* && gh pr merge 5 --squash barra" 2 'cd x* && gh pr merge 5 --squash'
# So a lista de cd permitidos decide aqui: com --repo, a checagem de repositorio
# incerto nao age, e o segmento so e recusado porque `cd ~` nao e literal seguro.
# E o caso que mede a regex do cd (alvo da mutacao da tarefa 6).
pm "cd ~ && gh pr merge 5 --repo dono/repo --squash barra (cd fora da lista mesmo com --repo)" 2 'cd ~ && gh pr merge 5 --repo dono/repo --squash'
# CI do PR 725: `~` no meio do caminho (nome 8.3 RUNNER~1) e literal no bash e passa.
# A pasta de usuarios vem de variavel: o verificador de publicacao le `C:/Users/<nome>` como
# pasta pessoal e barrava todo commit deste arquivo (rodada 23). O comando testado e o mesmo.
PASTA_USUARIOS_CI="C:/Users"
pm "cd ${PASTA_USUARIOS_CI}/RUNNER~1/x && gh pr merge 5 --repo dono/repo --squash passa (~ no meio e literal)" 0 "cd ${PASTA_USUARIOS_CI}/RUNNER~1/x && gh pr merge 5 --repo dono/repo --squash"

# #736, quarta volta do revisor do fluxo: o mapa de cwd sai da leitura antiga, a do
# segmentador deste gate. Com a leitura nova, `<# x #>` no PowerShell virava comentario
# do bash, o `cd <B>` sumia do mapa e o gh lia o corpo.txt de A (sem closes): exit 0.
caso_cwd_ps() { # $1 rotulo, $2 comando (ferramenta PowerShell, cwd em A), $3 trecho do stderr (padrao #999)
  local rot="$1" cmd="$2" pad="${3:-#999}" ex
  echo
  echo "== ($rot) PowerShell, cwd A: $cmd =="
  (
    export PATH="$SBP/bin:$PATH"
    export GH_COM_MARCADOR=""
    PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"PowerShell",tool_input:{command:cmd}}))' "$SBP_WIN_DIRA" "$cmd")
    echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
  ) 2>"$SBP/err-$rot"
  ex=$?
  if [ $ex -eq 2 ] && grep -q "$pad" "$SBP/err-$rot"; then test_ok "$rot exit 2 citando $pad"
  else test_fail "$rot exit 2 citando $pad (foi $ex: $(cat "$SBP/err-$rot"))"; fi
}
caso_cwd_ps 736-ps1 "<# x #>; cd $SBP_WIN_DIRB
gh pr create -t x --body-file corpo.txt"
caso_cwd_ps 736-ps2 "echo a <# x #>; Set-Location $SBP_WIN_DIRB
gh pr create -t x --body-file corpo.txt"

# #736 (zerar-issues-19, D1): `cd B #c` nao pode deixar o corpo ser lido em A (antes a
# regex do movedor nao casava, e o cwd ficava em A com certeza). Este gate segmenta na
# leitura antiga, que nao sabe de comentario: o movedor com comentario fica incerto e o
# corpo relativo barra.
caso_cwd_bash() { # $1 rotulo, $2 comando (ferramenta Bash, cwd em A), $3 trecho do stderr
  local rot="$1" cmd="$2" pad="$3" ex
  echo
  echo "== ($rot) Bash, cwd A: $cmd =="
  (
    export PATH="$SBP/bin:$PATH"
    export GH_COM_MARCADOR=""
    PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"Bash",tool_input:{command:cmd}}))' "$SBP_WIN_DIRA" "$cmd")
    echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
  ) 2>"$SBP/err-$rot"
  ex=$?
  if [ $ex -eq 2 ] && grep -q "$pad" "$SBP/err-$rot"; then test_ok "$rot exit 2 citando $pad"
  else test_fail "$rot exit 2 citando $pad (foi $ex: $(cat "$SBP/err-$rot"))"; fi
}
caso_cwd_bash 736-cd1 "cd $SBP_WIN_DIRB #c
gh pr create -t x --body-file corpo.txt" "não pôde ser determinado"
caso_cwd_ps 736-cd2 "Set-Location $SBP_WIN_DIRB #c
gh pr create -t x --body-file corpo.txt" "não pôde ser determinado"
# PowerShell: a contrabarra e literal, `B\ #c` e B com comentario. O gate chama a lib
# sem o dialeto, e no bash `B\ #c` nao move: so a leitura do PowerShell casa, o cwd fica
# incerto e o corpo relativo barra (antes era lido em A e passava).
(
  rot=736-cd3
  echo
  echo "== ($rot) PowerShell, cwd A: Set-Location B\\ #c + gh pr create --body-file corpo.txt =="
  (
    export PATH="$SBP/bin:$PATH"
    export GH_COM_MARCADOR=""
    PAYLOAD=$(node -e 'const [cwd,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:"PowerShell",tool_input:{command:cmd}}))' "$SBP_WIN_DIRA" "Set-Location $SBP_WIN_DIRB\\ #c
gh pr create -t x --body-file corpo.txt")
    echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
  ) 2>"$SBP/err-$rot"
  ex=$?
  if [ $ex -eq 2 ] && grep -q "não pôde ser determinado" "$SBP/err-$rot"; then echo ok; else echo "falha ($ex: $(cat "$SBP/err-$rot"))"; fi
) > "$SBP/res-736-cd3"
if grep -q "^ok$" "$SBP/res-736-cd3"; then test_ok "736-cd3 exit 2, cwd incerto"
else test_fail "736-cd3 exit 2, cwd incerto: $(cat "$SBP/res-736-cd3")"; fi

# #746, volta 3 do revisor: o gate passa a ferramenta a lib. No PowerShell o pipeline move, entao
# `Set-Location B | Out-Null` le o corpo de B (#999), nao fica incerto. No Bash o `cd` do pipeline
# continua incerto: com `shopt -s lastpipe` o ultimo elemento move (revisao de seguranca do 0d0e8f2b).
caso_cwd_ps 746-fi1 "Set-Location $SBP_WIN_DIRB | Out-Null; gh pr create -t x --body-file corpo.txt" "#999"
caso_cwd_ps 746-fi2 "Push-Location $SBP_WIN_DIRB | Out-Null; gh pr create -t x --body-file corpo.txt" "#999"
caso_cwd_bash 746-fi3 "cd $SBP_WIN_DIRB | cat; gh pr create -t x --body-file corpo.txt" "não pôde ser determinado"
caso_cwd_bash 746-fi4 "shopt -s lastpipe; echo | cd $SBP_WIN_DIRB; gh pr create -t x --body-file corpo.txt" "não pôde ser determinado"

# #752: o `>|` e redirecionamento com noclobber. Em `echo a >| cd <principal>` o `cd` e o nome
# do arquivo, o shell fica no wt e o corpo lido e o do wt (`closes #12`, sem evidencia: barra).
# Em `cd <principal> >| /dev/null` o `cd` move, e o corpo do principal nao fecha nada (passa).
caso_752() { # $1 rotulo, $2 comando (ferramenta $T752, padrao Bash; cwd em $C752, padrao o wt), $3 exit esperado, $4 trecho do stderr
  local rot="$1" cmd="$2" esp="$3" pad="${4:-}" ex cwd752="${C752:-$SBP_WIN_WT}" fer752="${T752:-Bash}"
  echo
  echo "== ($rot) $fer752, cwd $cwd752: $cmd =="
  (
    export PATH="$SBP/bin:$PATH"
    export GH_COM_MARCADOR=""
    PAYLOAD=$(node -e 'const [cwd,cmd,fer]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:fer,tool_input:{command:cmd}}))' "$cwd752" "$cmd" "$fer752")
    echo "$PAYLOAD" | node "$SRC/hooks/gate-fechar-issue.cjs"
  ) 2>"$SBP/err-$rot"
  ex=$?
  if [ $ex -eq "$esp" ] && { [ -z "$pad" ] || grep -q "$pad" "$SBP/err-$rot"; }; then test_ok "$rot exit $esp${pad:+ citando $pad}"
  else test_fail "$rot exit $esp${pad:+ citando $pad} (foi $ex: $(cat "$SBP/err-$rot"))"; fi
}
caso_752 752-fi1 "echo a >| cd $SBP_WIN_PRINCIPAL; gh pr create -t x --body-file corpo.txt" 2 "#12"
caso_752 752-fi2 "cd $SBP_WIN_PRINCIPAL >| /dev/null; gh pr create -t x --body-file corpo.txt" 0
# Volta 1 do revisor: o `>|` no fim do proprio `gh` nao pode descasar o texto do gate e o da lib.
C752="$SBP_WIN_PRINCIPAL" caso_752 752-fi3 "gh pr create -t x --body-file corpo.txt >| log.txt" 0
caso_752 752-fi4 "cd $SBP_WIN_PRINCIPAL && gh pr create -t x --body-file corpo.txt >| /dev/null" 0
C752="$SBP_WIN_PRINCIPAL" caso_752 752-fi5 "cd $SBP_WIN_WT && gh pr create -t x --body-file corpo.txt 2>| err.txt" 2 "#12"
# Volta 2 do revisor: arquivo carregado com `.` na ferramenta PowerShell segue sem noclobber.
printf '%s\n' 'gh pr create -t x --body-file corpo.txt >| log.txt' > "$SBP_WIN_PRINCIPAL/f752.sh"
T752=PowerShell C752="$SBP_WIN_PRINCIPAL" caso_752 752-fi6 ". ./f752.sh" 0

# #789 (D8): heredoc com corpo que e dado antes do gh. O mapa de cwd le o corpo como dado,
# e o `cd` depois do heredoc leva o gh ao worktree (corpo.txt fecha #12, sem evidencia: barra)
# ou ao principal (corpo.txt nao fecha nada: passa). O cwd do evento e o outro lado.
# O nome do interpretador entra como argumento: so o texto do comando, nunca executado (testa-dependencias-de-bateria).
c789() { printf 'cd %s && %s - <<'"'"'PY'"'"'\n%s\nPY\ncd %s && gh pr create -t x --body-file corpo.txt' "$1" "python" "$2" "$3"; }
C752="$SBP_WIN_PRINCIPAL" caso_752 789-ctl "$(c789 "$SBP_WIN_PRINCIPAL" 'p = 1' "$SBP_WIN_WT")" 2 "#12"
C752="$SBP_WIN_PRINCIPAL" caso_752 789-print "$(c789 "$SBP_WIN_PRINCIPAL" 'print("it'"'"'s ok")' "$SBP_WIN_WT")" 2 "#12"
C752="$SBP_WIN_PRINCIPAL" caso_752 789-dont "$(c789 "$SBP_WIN_PRINCIPAL" "# don't" "$SBP_WIN_WT")" 2 "#12"
caso_752 789-ctl-volta "$(c789 "$SBP_WIN_WT" 'p = 1' "$SBP_WIN_PRINCIPAL")" 0
caso_752 789-print-volta "$(c789 "$SBP_WIN_WT" 'print("it'"'"'s ok")' "$SBP_WIN_PRINCIPAL")" 0
caso_752 789-dont-volta "$(c789 "$SBP_WIN_WT" "# don't" "$SBP_WIN_PRINCIPAL")" 0
# Guardas: corpo que vai para shell continua codigo, e o `cd` dele move o gh.
C752="$SBP_WIN_PRINCIPAL" caso_752 789-g-stdin "$(printf '. /dev/stdin <<'"'"'EOF'"'"'\ncd %s\nEOF\ngh pr create -t x --body-file corpo.txt' "$SBP_WIN_WT")" 2 "#12"
caso_752 789-catsh "$(printf 'cat > t789.sh <<'"'"'EOF'"'"'\ngh issue close 1\nEOF\nsh t789.sh')" 2

# Resultado final
echo
echo "== resultado: $ok ok, $falhou falha(s) =="
[ $falhou -eq 0 ] && exit 0 || exit 1
