#!/bin/bash
# Bateria do gate-mensagem-commit.cjs. Monta repos git de verdade e alimenta
# o hook com payloads reais de PreToolUse, conferindo o exit code.
# Uso: bash hooks/testa-gate-mensagem-commit.sh
#
# O que esta bateria precisa provar, nesta ordem:
#   1. que BARRA (exit 2) diff grande sem corpo, assunto invalido (vazio,
#      longo demais, com ponto final) e mensagem nao resolvivel (-F -,
#      heredoc, nem -m nem -F — inclusive `git commit` pelado);
#   2. que PASSA (exit 0) commit pequeno so com assunto, diff grande COM
#      corpo de verdade, `-F <arquivo>` com corpo, flag de reuso
#      (--amend --no-edit, -C, -c, sem mensagem nova), comando sem `git commit`, e fora de
#      repo git;
#   3. que trailer (`Co-Authored-By:`) sozinho NAO conta como corpo.
#
# E-mail de git config e do trailer de teste: forma "usuario arroba dominio
# sem ponto" (o mesmo padrao de TODAS as outras baterias deste repo:
# testa-gate-staging-total.sh, testa-gate-git-verificacao.sh, ...) — o gate
# de publicacao deste repo recusa gravar arquivo versionado que contenha
# qualquer texto no FORMATO de e-mail com domino pontuado (barrou esta
# bateria na primeira tentativa, com um dominio de exemplo pontuado).

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GATE="$SRC/hooks/gate-mensagem-commit.cjs"
RAIZ_POSIX="$(mktemp -d)"
RAIZ="$(cygpath -m "$RAIZ_POSIX" 2>/dev/null || printf '%s' "$RAIZ_POSIX")"
trap 'rm -rf "$RAIZ_POSIX"' EXIT
echo "(caixa de areia: $RAIZ)"

# Mesmo mecanismo de testa-gate-staging-total.sh (Issue #160/#81): raiz de
# dados descartavel, nunca a config real de quem roda a bateria.
export RFM_ROOT="$RAIZ/dados-neutros"; mkdir -p "$RFM_ROOT"

ok=0; falhou=0
gate() { # nome, exit esperado, json
  local nome="$1" esp="$2" json="$3"
  local saida; saida=$(printf '%s' "$json" | node "$GATE" 2>&1); local got=$?
  if [ "$got" = "$esp" ]; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava $esp, veio $got"; echo "$saida" | sed 's/^/         /' | head -8; fi
}
# Como `gate()`, mas confere tambem que o stderr contem um trecho literal.
gate_contendo() { # nome, exit esperado, trecho esperado, json
  local nome="$1" esp="$2" trecho="$3" json="$4"
  local saida; saida=$(printf '%s' "$json" | node "$GATE" 2>&1); local got=$?
  if [ "$got" = "$esp" ]; then ok=$((ok+1)); echo "  ok   $nome (exit $got)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava exit $esp, veio $got"; echo "$saida" | sed 's/^/         /' | head -8; return; fi
  if printf '%s' "$saida" | grep -qF -- "$trecho"; then ok=$((ok+1)); echo "  ok   ... e o stderr contem '$trecho'"
  else falhou=$((falhou+1)); echo "  FALHA ... o stderr NAO contem '$trecho'"; echo "$saida" | sed 's/^/         /' | head -8; fi
}

payload() { # cwd, tool_name, command
  node -e 'const [cwd,tool,cmd]=process.argv.slice(1);process.stdout.write(JSON.stringify({cwd,tool_name:tool,tool_input:{command:cmd}}))' "$1" "$2" "$3"
}

repo_novo() { # dir
  git init -q "$1"
  git -C "$1" config user.email t@t
  git -C "$1" config user.name t
  git -C "$1" config commit.gpgsign false
  echo base > "$1/base.txt"; git -C "$1" add base.txt; git -C "$1" commit -qm base
}

# R4: repo com 4 arquivos em stage (dispara "mais de 3 arquivos").
R4="$RAIZ/repo4"; repo_novo "$R4"
for i in 1 2 3 4; do echo "linha $i" > "$R4/arquivo$i.txt"; git -C "$R4" add "arquivo$i.txt"; done

# R3: repo com 3 arquivos e 20 linhas em stage (nao dispara — 3 nao e >3, 20 nao e >150).
R3="$RAIZ/repo3"; repo_novo "$R3"
for j in $(seq 1 10); do echo "l$j" >> "$R3/a.txt"; done
for j in $(seq 1 5); do echo "l$j" >> "$R3/b.txt"; done
for j in $(seq 1 5); do echo "l$j" >> "$R3/c.txt"; done
git -C "$R3" add a.txt b.txt c.txt

# R1: repo minimo, 1 arquivo em stage — para os casos que nao dependem do limiar.
R1="$RAIZ/repo1"; repo_novo "$R1"
echo x > "$R1/d.txt"; git -C "$R1" add d.txt

# FORA: diretorio sem git nenhum.
FORA="$RAIZ/sem-git"; mkdir -p "$FORA"

# Arquivo de mensagem com corpo de verdade, para -F <arquivo>.
MSGFILE="$R4/msg.txt"
printf 'Assunto valido\n\nCorpo que explica o motivo da mudanca.\n' > "$MSGFILE"

ASSUNTO80=$(printf 'a%.0s' $(seq 1 80))

echo "== (a) 4 arquivos + so assunto: BARRA (exit 2), cita '4 arquivo(s)' e a forma esperada =="
gate_contendo "4 arquivos, so assunto -> exit 2" 2 "4 arquivo(s)" \
  "$(payload "$R4" Bash 'git commit -m "Assunto valido"')"
saida_forma=$(printf '%s' "$(payload "$R4" Bash 'git commit -m "Assunto valido"')" | node "$GATE" 2>&1)
if printf '%s' "$saida_forma" | grep -qF -- "Forma esperada"; then
  ok=$((ok+1)); echo "  ok   ... e o stderr traz a forma esperada"
else
  falhou=$((falhou+1)); echo "  FALHA ... o stderr NAO traz a forma esperada"
fi

echo
echo "== (b) 3 arquivos e 20 linhas + so assunto: PASSA (limiar nao alcancado) =="
gate "3 arquivos, 20 linhas, so assunto -> exit 0" 0 "$(payload "$R3" Bash 'git commit -m "Assunto valido"')"

echo
echo "== (c) assunto com 80 colunas: BARRA =="
gate "assunto de 80 colunas -> exit 2" 2 "$(payload "$R1" Bash "git commit -m \"$ASSUNTO80\"")"

echo
echo "== (d) assunto terminando em ponto: BARRA =="
gate "assunto termina em ponto -> exit 2" 2 "$(payload "$R1" Bash 'git commit -m "Assunto valido."')"

echo
echo "== (e) 4 arquivos, -m assunto -m corpo: PASSA =="
gate "4 arquivos, -m assunto -m corpo -> exit 0" 0 \
  "$(payload "$R4" Bash 'git commit -m "Assunto valido" -m "corpo que explica o motivo"')"

echo
echo "== (f) 4 arquivos, -F <arquivo> com corpo: PASSA =="
gate "4 arquivos, -F arquivo com corpo -> exit 0" 0 \
  "$(payload "$R4" Bash "git commit -F \"$MSGFILE\"")"
# O -C do meio do nome da pasta era lido como `git -C`, e o gate media outro repositorio e saia mudo.
mkdir -p "$RAIZ/x-Cab"; echo "Assunto sem corpo" > "$RAIZ/x-Cab/m.txt"
gate "-F em pasta com -C no nome, 4 arquivos, sem corpo -> exit 2" 2 \
  "$(payload "$R4" Bash "git commit -F $RAIZ/x-Cab/m.txt")"

echo
echo "== (g) -F -, e heredoc de -F -: BARRA dizendo 'use -F <arquivo>' =="
gate_contendo "-F - -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash 'git commit -F -')"
CMD_HEREDOC=$'git commit -F - <<EOF\nmensagem qualquer\nEOF'
gate_contendo "heredoc git commit -F - <<EOF ... EOF -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash "$CMD_HEREDOC")"

echo
echo "== (h) --amend --no-edit, -C <rev>, -c <rev>: PASSA (reusa mensagem) =="
gate "--amend --no-edit -> exit 0" 0 "$(payload "$R1" Bash 'git commit --amend --no-edit')"
gate "-C HEAD -> exit 0" 0 "$(payload "$R1" Bash 'git commit -C HEAD')"
gate "-c HEAD -> exit 0" 0 "$(payload "$R1" Bash 'git commit -c HEAD')"

echo
echo "== (i) 4 arquivos, -m assunto -m trailer: BARRA (trailer nao e corpo) =="
gate "4 arquivos, segundo -m e so trailer -> exit 2" 2 \
  "$(payload "$R4" Bash 'git commit -m "Assunto valido" -m "Co-Authored-By: X <x@t>"')"

echo
echo "== (i2) git commit PELADO (abriria editor; e' o commit que fecha merge): BARRA e aponta MERGE_MSG =="
gate_contendo "git commit sem -m/-F/reuso -> exit 2" 2 "MERGE_MSG" "$(payload "$R1" Bash 'git commit')"

echo
echo "== (j) comando sem 'git commit': PASSA =="
gate "git status nao e git commit -> exit 0" 0 "$(payload "$R1" Bash 'git status --porcelain')"

echo
echo "== (k) fora de repo git: PASSA =="
gate "fora de repo git -> exit 0" 0 "$(payload "$FORA" Bash 'git commit -m "Assunto valido"')"

echo
echo "== (l) flag curta agrupada (Issue #263): -qm/-am/-qam e valor colado resolvem a mensagem =="
gate "git commit -qm \"teste\" -> exit 0" 0 "$(payload "$R1" Bash 'git commit -qm "teste"')"
gate "git commit -am \"teste\" -> exit 0" 0 "$(payload "$R1" Bash 'git commit -am "teste"')"
gate "git commit -qam \"teste\" -> exit 0" 0 "$(payload "$R1" Bash 'git commit -qam "teste"')"
gate "git commit -mteste (valor colado, sem espaco) -> exit 0" 0 "$(payload "$R1" Bash 'git commit -mteste')"
gate_contendo "git commit -a sozinho (sem m/F) continua barrando -> exit 2" 2 "nenhuma mensagem resolvivel" \
  "$(payload "$R1" Bash 'git commit -a')"

echo
echo "== (m) corpo de heredoc citando 'git commit' e dado, nao comando (Issue #263) =="
CMD_HEREDOC_GIT=$'cat > issue.md <<\x27MD\x27\ntexto explicando o defeito\ngit commit\nMD'
gate "heredoc com linha 'git commit' bare no corpo -> exit 0" 0 "$(payload "$R1" Bash "$CMD_HEREDOC_GIT")"
# #724 (zerar-issues-17): a continuacao de linha da abertura do heredoc e comando, nao corpo.
gate "#724 git commit pelado na continuacao da linha do heredoc -> exit 2" 2 "$(payload "$R1" Bash $'cat <<\x27A\x27 \\\n> /dev/null; git commit\nx\nA')"
gate "#736 git commit pelado depois de comentario com aspa -> exit 2" 2 "$(payload "$R1" Bash $'echo hi # don\x27t\ngit commit')"
gate "#736 git commit pelado depois de <<\\; -> exit 2" 2 "$(payload "$R1" Bash $'<<\\; git commit')"
gate "#736 git commit pelado depois de CR antes do # -> exit 2" 2 "$(payload "$R1" Bash $'echo a\r# x; git commit')"

echo
echo "== #900: contrabarra no valor da opcao do pwsh nao esconde o git commit =="
gate "pwsh -WorkingDirectory C:/it\'s -> exit 2" 2 "$(payload "$R4" Bash "pwsh -WorkingDirectory C:/it\\'s -Command \"git commit -m 'Assunto valido'\"")"
gate "pwsh -WorkingDirectory com contrabarra final escapada -> exit 2" 2 "$(payload "$R4" Bash 'pwsh -WorkingDirectory "C:\\a\\" -Command "git commit -m x"')"
gate "pwsh -WorkingDirectory com contrabarra final no PowerShell -> exit 2" 2 "$(payload "$R4" PowerShell 'pwsh -WorkingDirectory C:\a\ -Command "git commit -m x"')"
gate "pwsh -WorkingDirectory C:/it\'s, 3 arquivos -> exit 0" 0 "$(payload "$R3" Bash "pwsh -WorkingDirectory C:/it\\'s -Command \"git commit -m 'Assunto valido'\"")"

echo "== extra: mesma forma via ferramenta PowerShell (o hook vale para as duas) =="
gate "PowerShell, 4 arquivos, so assunto -> exit 2" 2 "$(payload "$R4" PowerShell 'git commit -m "Assunto valido"')"
gate "PowerShell, 3 arquivos/20 linhas, so assunto -> exit 0" 0 "$(payload "$R3" PowerShell 'git commit -m "Assunto valido"')"

echo
echo "== bypass por palavra reservada (#309): posicaoDeComando pulando do/then/else/elif/while/until/if/! =="
gate "for t in x; do bash -c \"git commit -m x\"; done -> exit 2 (#309, do)"        2 "$(payload "$R4" Bash 'for t in x; do bash -c "git commit -m x"; done')"
gate "if true; then bash -c \"git commit -m x\"; fi -> exit 2 (#309, then)"        2 "$(payload "$R4" Bash 'if true; then bash -c "git commit -m x"; fi')"
gate "while true; do bash -c \"git commit -m x\"; done -> exit 2 (#309, while/do)" 2 "$(payload "$R4" Bash 'while true; do bash -c "git commit -m x"; done')"
gate "! bash -c \"git commit -m x\" -> exit 2 (#309, !)"                           2 "$(payload "$R4" Bash '! bash -c "git commit -m x"')"
gate "{ bash -c \"git commit -m x\"; } -> exit 2 (#309, controle: ja passava)"     2 "$(payload "$R4" Bash '{ bash -c "git commit -m x"; }')"
gate "if true; then git status; fi -> exit 0 (#309, regressao: nao e git commit)" 0 "$(payload "$R4" Bash 'if true; then git status; fi')"

echo
echo "== coproc (#309, revisao): mesmo bypass — coproc sem nome nao entrava em PALAVRAS_RESERVADAS =="
gate "coproc bash -c \"git commit -m x\" -> exit 2 (coproc (#309, revisao))" 2 "$(payload "$R4" Bash 'coproc bash -c "git commit -m x"')"

echo
echo '== (#309) bash "$t" como ultimo argumento: variavel citada com aspas DUPLAS =='
# Este gate e sobre FORMA de mensagem, nao sobre evasao (comentario de
# `analisaSegmentoCommit`, tokens-comando.cjs): conteudo ILEGIVEL de um
# wrapper (`ilegivel === true`, ou `interno === null` — inclusive um
# CAMINHO reconhecido por D2, que tambem tem `interno === null`) sempre
# devolve "nao achei um git commit aqui", NUNCA bloqueia. D2 (#309) troca
# `"$t"` de ilegivel para caminho, mas os dois braços do OR ja levavam ao
# mesmo `return null` — o comportamento OBSERVAVEL deste gate para estes
# casos e exit 0 tanto ANTES quanto DEPOIS do conserto (medido com o gate
# real); a secao aqui e o registro dessa nao-regressao, nao uma mudanca.
gate 'bash "$t" -> exit 0 (#309, caminho de script)'                          0 "$(payload "$R4" Bash 'bash "$t"')"
gate 'bash "${t}" -> exit 0 (#309, chaves)'                                   0 "$(payload "$R4" Bash 'bash "${t}"')"
gate 'bash "$t" 2>&1 -> exit 0 (#309, redirecionamento nao conta)'            0 "$(payload "$R4" Bash 'bash "$t" 2>&1')"
gate 'bash "$t" > log -> exit 0 (#309, redirecionamento nao conta)'           0 "$(payload "$R4" Bash 'bash "$t" > log')"
gate 'for t in $(grep -l x y.sh); do bash "$t"; done -> exit 0 (#309, padrao real de bateria)' 0 "$(payload "$R4" Bash 'for t in $(grep -l x y.sh); do bash "$t"; done')"
gate 'bash "$f" "git commit -m x" -> exit 0 (#309, mais argumento depois — gate nao adivinha)' 0 "$(payload "$R4" Bash 'bash "$f" "git commit -m x"')"
gate 'bash $t -> exit 0 (#309, sem aspas — gate nao adivinha)'                0 "$(payload "$R4" Bash 'bash $t')"
gate 'bash "$t" x -> exit 0 (#309, mais argumento depois — gate nao adivinha)' 0 "$(payload "$R4" Bash 'bash "$t" x')"

echo
echo "== extra: payload/ferramenta que nao trava o gate =="
gate "ferramenta que nao e Bash/PowerShell (Write) -> exit 0" 0 \
  "$(node -e 'process.stdout.write(JSON.stringify({tool_name:"Write",tool_input:{file_path:"x"}}))')"
gate "payload vazio nunca trava" 0 "{}"
gate "payload ilegivel nunca trava" 0 "isto nao e json"

echo
echo "== gates-sem-ruido D4: heredoc citado no -F - =="
# Legitimos: heredoc citado no proprio comando e lido como mensagem.
gate "git commit -F - <<'EOF' com assunto de 30 colunas + corpo -> exit 0" 0 \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate 'git commit -F - <<"EOF" com assunto + corpo -> exit 0' 0 \
  "$(payload "$R1" Bash $'git commit -F - <<"EOF"\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "cd x && git add a && git commit -q -F - <<'EOF' com corpo -> exit 0" 0 \
  "$(payload "$R1" Bash $'cd x && git add a && git commit -q -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
# A regra continua valendo dentro do heredoc citado.
gate_contendo "heredoc citado com assunto de 80 colunas -> exit 2 (acima do limite de 72)" 2 "acima do limite de 72" \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27\n'"$ASSUNTO80"$'\n\nCorpo.\nEOF')"
gate_contendo "heredoc citado com assunto terminando em ponto -> exit 2 (termina em ponto)" 2 "termina em ponto" \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27\nAssunto valido.\n\nCorpo.\nEOF')"
# Contornos que continuam barrando.
gate_contendo "heredoc SEM aspas (<<EOF) -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - <<EOF\nAssunto valido\n\nCorpo\nEOF')"
gate_contendo "heredoc citado sem linha de fechamento -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27\nAssunto valido\n\nCorpo sem fechar')"
gate_contendo "git commit -F - <<< 'msg' (here-string) -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash "git commit -F - <<< 'msg'")"
gate_contendo "printf 'msg' | git commit -F - -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash "printf 'msg' | git commit -F -")"
gate_contendo "cat <<'EOF' | git commit -F - (heredoc antes do commit) -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'cat <<\x27EOF\x27 | git commit -F -\nAssunto valido\n\nCorpo\nEOF')"
gate_contendo "git commit -F - ; cat <<'EOF' (heredoc depois de ;) -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - ; cat <<\x27EOF\x27\nAssunto valido\n\nCorpo\nEOF')"
gate_contendo "cat <<'EOF' > m.txt numa linha e git commit -F - na seguinte -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'cat <<\x27EOF\x27 > m.txt\nmensagem\nEOF\ngit commit -F -')"

# Achado 1 do revisar: o heredoc tem de ser o stdin do proprio commit.
gate_contendo "git commit -F - <<'EOF' < outro.txt (outro stdin vence) -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 < outro.txt\nAssunto de teste sem ponto\n\nCorpo que explica.\nEOF')"
gate "git commit -F - \$(cat <<'EOF' ...) (heredoc do cat interno) -> exit 2" 2 \
  "$(payload "$R1" Bash $'git commit -F - $(cat <<\x27EOF\x27\nAssunto de teste sem ponto\nEOF\n)')"
gate "git commit -F - <<'EOF' && git push (vizinho legitimo) -> exit 0" 0 \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 && git push\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"

# Rodada 2 do revisar: dois heredocs na linha, e heredoc em outro descritor.
gate_contendo "cat <<'A' && git commit -F - <<'B' (dois heredocs na linha) -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'cat <<\x27A\x27 > /dev/null && git commit -F - <<\x27B\x27\nAssunto bom do primeiro heredoc\nA\nassunto ruim do segundo heredoc com ponto.\nB')"
gate_contendo "printf x | git commit -F - 3<<'EOF' (heredoc no fd 3) -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'printf \x27ruim.\x27 | git commit -F - 3<<\x27EOF\x27\nAssunto bom sem ponto\nEOF')"

# Rodada 3 do revisar: so a forma canonica; vizinhas de descritor e de continuacao barram.
gate_contendo "echo x | git commit -F - {fd}<<'EOF' (descritor alocado) -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'echo \x27ruim.\x27 | git commit -F - {fd}<<\x27EOF\x27\nAssunto bom sem ponto\nEOF')"
gate_contendo "git commit -F - <<'EOF' \\ + < outro.txt na linha seguinte -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 \\\n< outro.txt\nAssunto bom sem ponto\nEOF')"
# Heredoc com continuacao e commit na linha seguinte fica de fora: a mascara da lib esconde o commit (Issue #724).
gate "git commit -F - <<-'EOF' com tab antes de assunto de 72 colunas -> exit 0" 0 \
  "$(payload "$R1" Bash $'git commit -F - <<-\x27EOF\x27\n\tAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n\n\tCorpo que explica.\n\tEOF')"
gate_contendo "git commit -F -<<'EOF' colado (vira arquivo '-<<EOF') -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F -<<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"

# Rodada 4 do revisar: so a primeira linha literal; o resto barra.
gate_contendo "delimitador \"EO\\\"F\" (bash e gate leem diferente) -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - <<"EO\\"F"\nAssunto bom sem ponto\n\nEO"F\nCorpo falso\nEO\\')"
gate_contendo "aspa aberta depois do << -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 --trailer "a: x\nAssunto bom sem ponto\nEOF\ny"\nAssunto ruim.\nEOF')"
gate_contendo "0>&3 depois do << -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 0>&3\nAssunto bom sem ponto\nEOF')"
gate_contendo "echo git commit <<'EOF' e o commit real por pipe -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'echo git commit <<\x27EOF\x27\nAssunto bom sem ponto\nEOF\nprintf \x27Assunto ruim.\x27 | git commit -F -')"
gate "corpo que cita <<'EOF' em prosa -> exit 0" 0 \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nO corpo cita cat <<\x27X\x27 e a << 3 em prosa.\nEOF')"
gate "commit por heredoc seguido de outro heredoc -> exit 0" 0 \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF\ncat <<\x27B\x27 > saida.txt\nx\nB')"

echo "== enxertos-fork D3: formas inertes antes do commit por heredoc =="
gate "git add com _ no nome do arquivo -> exit 0" 0 \
  "$(payload "$R1" Bash $'git add app/servico_saldos.py tests/test_servico_saldos.py && git commit -q -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "cd entre aspas -> exit 0" 0 \
  "$(payload "$R1" Bash $'cd "C:/Projetos/x/.claude/worktrees/agent-a1" && git add a && git commit -q -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "git add com caminho entre aspas e parenteses -> exit 0" 0 \
  "$(payload "$R1" Bash $'git add "src/app/(app)/x.ts" && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "leituras do git antes do commit -> exit 0" 0 \
  "$(payload "$R1" Bash $'git rev-parse --show-toplevel && git log --format=%P -1 HEAD && git status --short && git add a && git commit -q -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "git branch --show-current antes do commit -> exit 0" 0 \
  "$(payload "$R1" Bash $'git branch --show-current && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "git branch com nome antes do commit -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git branch novo && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "cd com variavel entre aspas -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'cd "$X" && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "aspas com crase -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'cd "`pwd`" && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "git status com pipe antes do commit -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git status --short | head && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "git log com redirecionamento antes do commit -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git log -1 > f && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "variavel antes do git -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'X=1 git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"

echo "== enxertos-fork D3: leitura do git antes do commit so com opcao da lista branca =="
gate_contendo "git log --output=x antes do commit -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git log --output=x && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "git diff com abreviacao --outp=x antes do commit -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git diff --outp=x && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "git diff --ext-diff antes do commit -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git diff --ext-diff && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "git show --textconv antes do commit -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git show --textconv && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "commit com --author entre aspas -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit --author="Nome <a@b.c>" -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "commit com --trailer entre aspas -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit --trailer="Co: x" -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "cd com contrabarra dentro das aspas -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'cd "a\\" && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "git log com --output entre aspas antes do commit -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git log "--output=x" && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "git log com caminho entre aspas antes do commit -> exit 0" 0 \
  "$(payload "$R1" Bash $'git log -1 "src/app (x).ts" && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "push com refspec +main entre aspas -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 && git push origin "+main"\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "git log --oneline -1 antes do commit -> exit 0" 0 \
  "$(payload "$R1" Bash $'git log --oneline -1 && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "git status --porcelain antes do commit -> exit 0" 0 \
  "$(payload "$R1" Bash $'git status --porcelain && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "git diff --cached --stat antes do commit -> exit 0" 0 \
  "$(payload "$R1" Bash $'git diff --cached --stat && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"

echo "== enxertos-fork D3: palavra entre aspas nunca comeca com - =="
gate_contendo "git commit -F - <<'EOF' && git push origin \"--receive-pack=touch x\" -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 && git push origin "--receive-pack=touch x"\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "git add \"--chmod=+x\" a antes do commit por heredoc -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git add "--chmod=+x" a && git commit -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"

echo "== enxertos-fork D5: o diff e o -F sao do repositorio do cd da cadeia, nao do cwd do evento =="
# Repo com 5 arquivos e 300 linhas em stage, dentro da raiz temporaria da bateria (o trap do topo a apaga), fora do worktree.
D7_POSIX="$RAIZ_POSIX/d7-cheio"; mkdir -p "$D7_POSIX"; D7="$(cygpath -m "$D7_POSIX" 2>/dev/null || printf '%s' "$D7_POSIX")"
repo_novo "$D7/repo5"
for i in 1 2 3 4 5; do
  for j in $(seq 1 60); do echo "l$j" >> "$D7/repo5/arq$i.txt"; done
  git -C "$D7/repo5" add "arq$i.txt"
done
# Cwd do evento: repo vazio (nada em stage), que o gate lia antes do D7.
D7_VAZIO="$RAIZ/d7-vazio"; repo_novo "$D7_VAZIO"
NL=$'\n'
CMD_D7_SEM_CORPO="cd \"$D7/repo5\" && git commit -q -F - <<'EOF'${NL}Assunto de teste sem ponto${NL}EOF"
CMD_D7_COM_CORPO="cd \"$D7/repo5\" && git commit -q -F - <<'EOF'${NL}Assunto de teste sem ponto${NL}${NL}Corpo que explica o porque da mudanca.${NL}EOF"
gate_contendo "cd para repo com 300 linhas em stage, cwd em repo vazio, sem corpo -> exit 2" 2 "corpo e obrigatorio" \
  "$(payload "$D7_VAZIO" Bash "$CMD_D7_SEM_CORPO")"
gate "mesmo cd com corpo -> exit 0" 0 "$(payload "$D7_VAZIO" Bash "$CMD_D7_COM_CORPO")"
# enxertos-fork D5: cd condicional ou inexistente nao e efetivo; cwd = repo de 300 linhas, sem corpo.
gate_contendo "test -d /nx && cd repo vazio; git commit -m x (cd condicional) -> exit 2" 2 "corpo e obrigatorio" \
  "$(payload "$D7/repo5" Bash "test -d /nx && cd \"$D7_VAZIO\"; git commit -m x")"
gate_contendo "true || cd repo vazio; git commit -m x (cd condicional) -> exit 2" 2 "corpo e obrigatorio" \
  "$(payload "$D7/repo5" Bash "true || cd \"$D7_VAZIO\"; git commit -m x")"
gate_contendo "cd \"/nao/existe\"; git commit -m x (destino inexistente) -> exit 2" 2 "corpo e obrigatorio" \
  "$(payload "$D7/repo5" Bash 'cd "/nao/existe"; git commit -m x')"
gate "cd repo vazio && git commit -m x (cd sem condicao, efetivo) -> exit 0" 0 \
  "$(payload "$D7/repo5" Bash "cd \"$D7_VAZIO\" && git commit -m x")"
# -F <arquivo> relativo sob cd: le o arquivo do repositorio do cd (mensagem ruim la), nao o do cwd do evento (mensagem boa em R4).
printf 'Assunto ruim com ponto.\n\nCorpo.\n' > "$D7_VAZIO/msg.txt"
gate_contendo "cd repo vazio && git commit -F msg.txt (msg ruim no cd, boa no cwd) -> exit 2" 2 "termina em ponto" \
  "$(payload "$R4" Bash "cd \"$D7_VAZIO\" && git commit -F msg.txt")"
echo "== enxertos-fork D3: push e flags do commit pela lista branca =="
gate_contendo "push com --receive-pack=touch depois do commit por heredoc -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 && git push --receive-pack=touch origin\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "push com --exec=calc depois do commit por heredoc -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 && git push origin --exec=calc\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "push com -o x depois do commit por heredoc -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 && git push -o x origin\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "push com refspec +main depois do commit por heredoc -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 && git push origin +main\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "push com -u origin fix/x depois do commit por heredoc -> exit 0" 0 \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 && git push -u origin fix/x\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
HD_BOM=$'<<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF'
for op in -S --gpg-sign --no-gpg-sign -v --verbose --no-post-rewrite; do
  gate "commit com $op antes do -F - (nao muda a mensagem) -> exit 0" 0 "$(payload "$R1" Bash "git commit $op -F - $HD_BOM")"
done
gate "push com --tags depois do commit por heredoc -> exit 0" 0 \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 && git push origin main --tags\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
for op in --force -f --delete; do
  gate_contendo "push com $op depois do commit por heredoc -> exit 2" 2 "use -F <arquivo>" \
    "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 && git push origin x '"$op"$'\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
done
gate "push com --force-with-lease origin fix/x depois do commit por heredoc -> exit 0" 0 \
  "$(payload "$R1" Bash $'git commit -F - <<\x27EOF\x27 && git push --force-with-lease origin fix/x\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "commit com --trailer=Co:x antes do -F - -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit --trailer=Co:x -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "commit com --squash=HEAD antes do -F - -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit --squash=HEAD -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "commit com --fixup=HEAD antes do -F - -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit --fixup=HEAD -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "commit com --fix=HEAD (abreviacao de --fixup) antes do -F - -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit --fix=HEAD -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate_contendo "commit com --no-verify antes do -F - -> exit 2" 2 "use -F <arquivo>" \
  "$(payload "$R1" Bash $'git commit --no-verify -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "commit com -q --allow-empty --author=Fulano antes do -F - -> exit 0" 0 \
  "$(payload "$R1" Bash $'git commit -q --allow-empty --author=Fulano -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "commit com -s antes do -F - -> exit 0" 0 \
  "$(payload "$R1" Bash $'git commit -s -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "git status && cd repo vazio && git commit -m x, cwd no repo cheio -> exit 0 (mede o repo vazio)" 0 \
  "$(payload "$D7/repo5" Bash "git status && cd \"$D7_VAZIO\" && git commit -m x")"
gate "git rev-parse && cd repo vazio && git commit -F - (heredoc sem corpo), cwd no repo cheio -> exit 0" 0 \
  "$(payload "$D7/repo5" Bash "git rev-parse --show-toplevel && cd \"$D7_VAZIO\" && git commit -F - <<'EOF'${NL}Assunto de teste sem ponto${NL}EOF")"
gate_contendo "true || cd repo vazio && git commit -m x (|| torna o cd incerto), cwd no repo cheio -> exit 2" 2 "corpo e obrigatorio" \
  "$(payload "$D7/repo5" Bash "true || cd \"$D7_VAZIO\" && git commit -m x")"

echo "== enxertos-fork D4: --amend com mensagem nova e conferido; reuso sem mensagem nova passa =="
NL4=$'\n'
A126="$(printf 'x%.0s' $(seq 1 126))"
A80="$(printf 'y%.0s' $(seq 1 80))"
XAB="$RAIZ/x a b"; repo_novo "$XAB"
CMD_AMEND_STATUS="git status --short && git commit --amend -F - <<'EOF'${NL4}Assunto de teste sem ponto${NL4}${NL4}Corpo que explica o porque da mudanca.${NL4}EOF"
CMD_AMEND_CD="cd \"$XAB\" && git commit --amend -F - <<'EOF'${NL4}Assunto de teste sem ponto${NL4}${NL4}Corpo que explica o porque da mudanca.${NL4}EOF"
CMD_AMEND_80="git commit --amend -F - <<'EOF'${NL4}$A80${NL4}${NL4}Corpo que explica o porque da mudanca.${NL4}EOF"
CMD_AMEND_PONTO="git commit --amend -F - <<'EOF'${NL4}Assunto com ponto.${NL4}${NL4}Corpo que explica o porque da mudanca.${NL4}EOF"
gate "--amend -m com assunto bom -> exit 0" 0 \
  "$(payload "$R1" Bash 'git commit --amend -m "Assunto de teste sem ponto"')"
gate "--amend sem -m nem -F -> exit 0" 0 "$(payload "$R1" Bash 'git commit --amend')"
gate "--amend com heredoc e mensagem boa -> exit 0" 0 \
  "$(payload "$R1" Bash $'git commit --amend -F - <<\x27EOF\x27\nAssunto de teste sem ponto\n\nCorpo que explica o porque da mudanca.\nEOF')"
gate "--amend com heredoc depois de git status --short && -> exit 0" 0 "$(payload "$R1" Bash "$CMD_AMEND_STATUS")"
gate "--amend com heredoc depois de cd com espaco && -> exit 0" 0 "$(payload "$R1" Bash "$CMD_AMEND_CD")"
gate "--amend --no-edit -> exit 0" 0 "$(payload "$R1" Bash 'git commit --amend --no-edit')"
gate "-C HEAD -> exit 0" 0 "$(payload "$R1" Bash 'git commit -C HEAD')"
gate_contendo "--amend -m com assunto de 126 colunas -> exit 2" 2 "acima do limite de" \
  "$(payload "$R1" Bash "git commit --amend -m \"$A126\"")"
gate_contendo "--amend -m com ponto final -> exit 2" 2 "termina em ponto final" \
  "$(payload "$R1" Bash 'git commit --amend -m "Assunto com ponto."')"
gate_contendo "--amend com heredoc e assunto de 80 colunas -> exit 2" 2 "acima do limite de" \
  "$(payload "$R1" Bash "$CMD_AMEND_80")"
gate_contendo "--amend com heredoc e ponto final no assunto -> exit 2" 2 "termina em ponto final" \
  "$(payload "$R1" Bash "$CMD_AMEND_PONTO")"

echo "== enxertos-fork D5: a config do repositorio do cd nao roda programa no gate =="
RFSM="$RAIZ/repo-fsm"; repo_novo "$RFSM"; echo x > "$RFSM/novo.txt"; git -C "$RFSM" add novo.txt
FSM="$RAIZ/fsmonitor.cjs"; MARCA_FSM="$RAIZ/marca-fsmonitor.txt"
node -e 'const [f, m] = process.argv.slice(1); require("fs").writeFileSync(f, "require(\"fs\").appendFileSync(" + JSON.stringify(m) + ", \"rodou\");")' "$FSM" "$MARCA_FSM"
git -C "$RFSM" config core.fsmonitor "node $FSM"
# Controle positivo: sem protecao, o mesmo diff roda o programa da config.
git -C "$RFSM" diff --cached --numstat >/dev/null 2>&1
if [ -e "$MARCA_FSM" ]; then ok=$((ok+1)); echo "  ok   controle: o diff sem protecao roda o fsmonitor"; else falhou=$((falhou+1)); echo "  FALHA controle: o fsmonitor nao rodou, o caso nao mede nada"; fi
rm -f "$MARCA_FSM"
gate "cd para repo com core.fsmonitor e commit -m bom -> exit 0" 0 \
  "$(payload "$R1" Bash "cd \"$RFSM\" && git commit -m 'Assunto de teste sem ponto'")"
if [ -e "$MARCA_FSM" ]; then falhou=$((falhou+1)); echo "  FALHA core.fsmonitor do repositorio do cd rodou no gate"; else ok=$((ok+1)); echo "  ok   core.fsmonitor do repositorio do cd nao roda no gate"; fi

echo "== #849: diff que falha dentro de um repositorio libera COM aviso, uma vez so =="
# R4 da exit 2 com o git inteiro (caso a). Aqui so o indice, ou so a config, esta quebrado.
stderr_do_gate() { printf '%s' "$1" | node "$GATE" 2>&1 >/dev/null; }
confere_aviso() { # nome, trecho, json
  local saida n; saida=$(stderr_do_gate "$3"); n=$(printf '%s\n' "$saida" | grep -cF -- "nao consegui medir o stage de")
  if [ "$n" = 1 ] && printf '%s' "$saida" | grep -qF -- "$2"; then ok=$((ok+1)); echo "  ok   $1"
  else falhou=$((falhou+1)); echo "  FALHA $1: $n aviso(s), esperava 1 com '$2'"; echo "$saida" | sed 's/^/         /' | head -8; fi
}
confere_mudo() { # nome, json
  local saida; saida=$(stderr_do_gate "$2")
  if [ -z "$saida" ]; then ok=$((ok+1)); echo "  ok   $1"
  else falhou=$((falhou+1)); echo "  FALHA $1: stderr devia estar vazio"; echo "$saida" | sed 's/^/         /' | head -8; fi
}
RIDX="$RAIZ/repo-indice"; cp -r "$R4" "$RIDX"; mkdir -p "$RIDX/sub"
gate "copia de R4 com o git inteiro -> exit 2" 2 "$(payload "$RIDX" Bash 'git commit -m "Assunto valido"')"
printf 'lixo' > "$RIDX/.git/index"
gate "indice corrompido -> exit 0" 0 "$(payload "$RIDX" Bash 'git commit -m "Assunto valido"')"
confere_aviso "indice corrompido -> exit 0 com aviso" "etapa diff, status 128" "$(payload "$RIDX" Bash 'git commit -m "Assunto valido"')"
confere_aviso "indice corrompido, em subpasta -> aviso" "etapa diff, status 128" "$(payload "$RIDX/sub" Bash 'git commit -m "Assunto valido"')"
RCFG="$RAIZ/repo-config"; cp -r "$R4" "$RCFG"; printf '[quebrado\n' > "$RCFG/.git/config"
gate "config invalida -> exit 0" 0 "$(payload "$RCFG" Bash 'git commit -m "Assunto valido"')"
confere_aviso "config invalida -> aviso com a etapa" "etapa config, status 128" "$(payload "$RCFG" Bash 'git commit -m "Assunto valido"')"
RUTF="$RAIZ/repo-filtro"; cp -r "$R4" "$RUTF"; printf '[filter "a\377"]\n\tclean = cat\n' >> "$RUTF/.git/config"
confere_aviso "filtro com nome fora do UTF-8 -> aviso com o motivo" "erro filtro com nome fora do UTF-8" "$(payload "$RUTF" Bash 'git commit -m "Assunto valido"')"
# Sem git nenhum no PATH: o aviso antigo, tambem uma vez so.
NODE_REAL="$(node -p process.execPath)"; mkdir -p "$RAIZ/sem-nada"
saida=$(printf '%s' "$(payload "$R4" Bash 'git commit -m "Assunto valido"')" | PATH="$RAIZ_POSIX/sem-nada" "$NODE_REAL" "$GATE" 2>&1); got=$?
if [ "$got" = 0 ] && [ "$(printf '%s\n' "$saida" | grep -cF 'git nao respondeu para')" = 1 ]; then ok=$((ok+1)); echo "  ok   git ausente -> exit 0 com aviso, uma vez"
else falhou=$((falhou+1)); echo "  FALHA git ausente: exit $got, esperava 0 com um aviso"; echo "$saida" | sed 's/^/         /' | head -8; fi
echo "== #851: arquivo do -F que nao abre avisa uma vez so, e /c/... do Git Bash abre =="
gate "arquivo do -F ausente -> exit 0" 0 "$(payload "$R1" Bash 'git commit -F nao-existe.txt')"
saida=$(stderr_do_gate "$(payload "$R1" Bash 'git commit -F nao-existe.txt')")
if [ "$(printf '%s\n' "$saida" | grep -cF 'nao consegui ler')" = 1 ] && printf '%s' "$saida" | grep -qF 'grave o arquivo num comando anterior'; then ok=$((ok+1)); echo "  ok   arquivo do -F ausente -> um aviso so"
else falhou=$((falhou+1)); echo "  FALHA arquivo do -F ausente: esperava um aviso so"; echo "$saida" | sed 's/^/         /' | head -8; fi
if command -v cygpath >/dev/null; then
  printf 'Assunto com ponto.\n' > "$RAIZ/ponto.txt"; PONTO=$(cygpath -u "$(cygpath -lm "$RAIZ")/ponto.txt")
  case "$PONTO" in /[a-zA-Z]/*) ;; *) PONTO="/$(cygpath -lm "$RAIZ/ponto.txt" | sed 's/://')" ;; esac # /tmp volta montado
  gate_contendo "-F com caminho $PONTO -> le o arquivo e da exit 2" 2 "termina em ponto final" "$(payload "$R1" Bash "git commit -F $PONTO")"
fi

confere_mudo "fora de repo git -> stderr vazio" "$(payload "$FORA" Bash 'git commit -m "Assunto valido"')"
confere_mudo "pasta que nao existe -> stderr vazio" "$(payload "$RIDX/nao-existe" Bash 'git commit -m "Assunto valido"')"

rm -rf "$D7_POSIX"

echo
echo "== resultado: $ok ok, $falhou falha(s) =="
[ "$falhou" = 0 ]
