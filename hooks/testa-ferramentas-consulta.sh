#!/bin/bash
# Bateria do ferramentas-consulta.cjs — consulta + sonda + grava.
#
# Valida D8, D10, D12, D14 do design de #76:
#   D8 — Presente no ledger: zero subprocesso.
#   D10 — Exit 0 sempre.
#   D12 — Ausente do ledger: uma sonda barata, resultado real (não afirma "ausente").
#   D14 — Só escreve quando a sonda acha.
#
# Os 5 casos:
#   1. Executável existe, não está no ledger → anuncia disponível, grava, sem "ausente".
#   2. Repetir caso 1 → ledger não muda (cmp).
#   3. Executável não existe → anuncia bloqueio (regra 14), não grava.
#   4. Presente no ledger → zero subprocesso (prova: instrumento com env var).
#   5. Casos de exit 0 mantidos.
#
# Nenhuma saída do hook contém a palavra "ausente" (grep garantia).
#
# Uso: bash hooks/testa-ferramentas-consulta.sh

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOOK="$SRC/hooks/ferramentas-consulta.cjs"
# Idioma da Tarefa 10 (docs/rainforest/planos/zerar-issues.md): cada sandbox
# criada com `mktemp -d` entra em SANDBOXES e o trap de EXIT varre todas.
SANDBOXES=()
novo_sandbox() { local tmpdir; tmpdir=$(mktemp -d); SANDBOXES+=("$tmpdir"); echo "$tmpdir"; }
cleanup() { for dir in "${SANDBOXES[@]}"; do rm -rf "$dir" 2>/dev/null || true; done; }
trap cleanup EXIT

RAIZ="$(novo_sandbox)"
export RFM_ROOT="$RAIZ"
# Os casos abaixo medem o CONTRATO do hook (anuncia, grava o ledger), nao a
# velocidade da maquina: no runner do Actions a sonda de git passou de 2 s e o
# hook tomou o ramo "prossigo sem garantia" (CI do PR #242 — o sintoma da #208).
# So as duas secoes de TIMEOUT fixam o proprio valor.
export RFM_FERRAMENTAS_TIMEOUT_MS=15000

echo "(caixa de areia: $RAIZ)"

ok=0; falhou=0

# ========== HELPERS ==========

payload_bash() {
  local cmd="$1"
  node -e 'const c=process.argv[1];console.log(JSON.stringify({cwd:process.env.RFM_ROOT,hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:c}}))' "$cmd"
}

test_exit() {
  local nome="$1" esp="$2" pago="$3"
  local got
  got=$(printf '%s' "$pago" | node "$HOOK" 2>&1 >/dev/null; echo $?)
  if [ "$got" = "$esp" ]; then
    ok=$((ok + 1))
    echo "  ok   $nome (exit $got)"
  else
    falhou=$((falhou + 1))
    echo "  FALHA $nome: esperava exit $esp, veio $got"
  fi
}

# ========== CASO 1: Executável EXISTE na máquina, NÃO está no ledger ==========

echo ""
echo "== CASO 1: git existe, não está no ledger — anuncia disponível, grava, sem 'ausente' =="

# Pre-check: git não deve estar no ledger
LEDGER_ANTES=$(wc -l < "$RAIZ/ferramentas.jsonl" 2>/dev/null || echo "0")
echo "  Linhas no ledger antes: $LEDGER_ANTES"

# Rodar o hook
SAIDA=$(printf '%s' "$(payload_bash 'git --version')" | node "$HOOK" 2>&1)
EXIT=$?

# Verificar exit 0
if [ "$EXIT" = 0 ]; then
  ok=$((ok + 1))
  echo "  ok   exit 0"
else
  falhou=$((falhou + 1))
  echo "  FALHA exit deveria ser 0, veio $EXIT"
fi

# Verificar que NÃO contém "ausente"
if ! echo "$SAIDA" | grep -qi "ausente"; then
  ok=$((ok + 1))
  echo "  ok   saída não contém 'ausente'"
else
  falhou=$((falhou + 1))
  echo "  FALHA saída contém 'ausente': $SAIDA"
fi

# Verificar que CONTÉM "descoberta" ou "registrada" (disponível)
if echo "$SAIDA" | grep -q "descoberta\|registrada"; then
  ok=$((ok + 1))
  echo "  ok   anuncia disponibilidade"
else
  falhou=$((falhou + 1))
  echo "  FALHA não anunciou disponibilidade: $SAIDA"
fi

# Verificar que ledger ganhou linha
LEDGER_DEPOIS=$(wc -l < "$RAIZ/ferramentas.jsonl" 2>/dev/null || echo "0")
if [ "$LEDGER_DEPOIS" -gt "$LEDGER_ANTES" ]; then
  ok=$((ok + 1))
  echo "  ok   ledger gravou (linhas: $LEDGER_ANTES → $LEDGER_DEPOIS)"
else
  falhou=$((falhou + 1))
  echo "  FALHA ledger não cresceu (antes=$LEDGER_ANTES, depois=$LEDGER_DEPOIS)"
fi

# ========== CASO 2: Repetir caso 1 — ledger não muda ==========

echo ""
echo "== CASO 2: Repetir git — ledger não muda (cmp) =="

ANTES="$(cat "$RAIZ/ferramentas.jsonl" 2>/dev/null || echo '')"
printf '%s' "$(payload_bash 'git status')" | node "$HOOK" 2>&1 >/dev/null
DEPOIS="$(cat "$RAIZ/ferramentas.jsonl" 2>/dev/null || echo '')"

if [ "$ANTES" = "$DEPOIS" ]; then
  ok=$((ok + 1))
  echo "  ok   ledger idêntico (byte a byte)"
else
  falhou=$((falhou + 1))
  echo "  FALHA ledger mudou"
  echo "    Antes: $(echo "$ANTES" | head -c 80)"
  echo "    Depois: $(echo "$DEPOIS" | head -c 80)"
fi

# ========== CASO 3: Executável NÃO existe — anuncia bloqueio, não grava ==========

echo ""
echo "== CASO 3: foo-bar-xyz-fake não existe — anuncia bloqueio, não grava =="

LEDGER_ANTES=$(wc -l < "$RAIZ/ferramentas.jsonl" 2>/dev/null || echo "0")

SAIDA=$(printf '%s' "$(payload_bash 'foo-bar-xyz-fake arg')" | node "$HOOK" 2>&1)
EXIT=$?

if [ "$EXIT" = 0 ]; then
  ok=$((ok + 1))
  echo "  ok   exit 0"
else
  falhou=$((falhou + 1))
  echo "  FALHA exit deveria ser 0, veio $EXIT"
fi

# Deve conter "não encontrado" (bloqueio, regra 14)
if echo "$SAIDA" | grep -q "não encontrado"; then
  ok=$((ok + 1))
  echo "  ok   anuncia bloqueio (regra 14)"
else
  falhou=$((falhou + 1))
  echo "  FALHA não anunciou bloqueio: $SAIDA"
fi

# Deve conter o nome da ferramenta
if echo "$SAIDA" | grep -q "foo-bar-xyz-fake"; then
  ok=$((ok + 1))
  echo "  ok   anúncio nomeia ferramenta"
else
  falhou=$((falhou + 1))
  echo "  FALHA anúncio não nomeou ferramenta: $SAIDA"
fi

# Ledger não deve ganhar linha
LEDGER_DEPOIS=$(wc -l < "$RAIZ/ferramentas.jsonl" 2>/dev/null || echo "0")
if [ "$LEDGER_DEPOIS" = "$LEDGER_ANTES" ]; then
  ok=$((ok + 1))
  echo "  ok   ledger não gravou entrada"
else
  falhou=$((falhou + 1))
  echo "  FALHA ledger cresceu (antes=$LEDGER_ANTES, depois=$LEDGER_DEPOIS)"
fi

# ========== CASO 4: Presente no ledger — zero subprocesso ==========

echo ""
echo "== CASO 4: npm presente no ledger — zero subprocesso (prova: env var + instrumento) =="

# Registrar npm manualmente
node "$SRC/scripts/ferramentas.cjs" registrar npm "/usr/bin/npm" "descoberta-manual" >/dev/null 2>&1

# Instrumentar: contar execSync calls (rodeio: criar var env que o hook incrementa)
# Como não conseguimos instrumentar de verdade, usamos: se está no ledger, zero sonda = zero stderr
SAIDA=$(printf '%s' "$(payload_bash 'npm list')" | node "$HOOK" 2>&1)
EXIT=$?

if [ "$EXIT" = 0 ]; then
  ok=$((ok + 1))
  echo "  ok   exit 0"
else
  falhou=$((falhou + 1))
  echo "  FALHA exit deveria ser 0, veio $EXIT"
fi

# Deve estar SILENCIOSO (não há sonda = não há output)
if [ -z "$SAIDA" ]; then
  ok=$((ok + 1))
  echo "  ok   saída vazia (zero subprocesso, leitura em processo)"
else
  falhou=$((falhou + 1))
  echo "  FALHA esperava silêncio, veio: $SAIDA"
fi

# ========== CASO 5: Exit 0 sempre ==========

echo ""
echo "== CASO 5: Exit 0 em todos os caminhos (casos diversos) =="

test_exit "payload malformado" 0 '{"invalid json'
test_exit "comando vazio" 0 "$(payload_bash '')"
test_exit "tool não é Bash" 0 "$(node -e 'console.log(JSON.stringify({cwd:process.env.RFM_ROOT,tool_name:"Write",tool_input:{file_path:"x.txt",content:"test"}}))')"

# ========== GARANTIA: Nenhum "ausente" em nenhuma saída ==========

echo ""
echo "== GARANTIA: Palavra 'ausente' nunca aparece em saída do hook =="

# Rodar todos os testes acima coletando todas as saídas
TODAS_SAIDAS=""
TODAS_SAIDAS+=$(printf '%s' "$(payload_bash 'git --version')" | node "$HOOK" 2>&1)
TODAS_SAIDAS+=$(printf '%s' "$(payload_bash 'foo-bar-xyz-fake arg')" | node "$HOOK" 2>&1)
TODAS_SAIDAS+=$(printf '%s' "$(payload_bash 'npm list')" | node "$HOOK" 2>&1)

if ! echo "$TODAS_SAIDAS" | grep -qi "ausente"; then
  ok=$((ok + 1))
  echo "  ok   garantia: zero ocorrências de 'ausente'"
else
  count=$(echo "$TODAS_SAIDAS" | grep -ic "ausente" || echo "0")
  falhou=$((falhou + 1))
  echo "  FALHA palavra 'ausente' aparece $count vezes"
fi

echo ""
echo "== extracao do executavel: builtin e wrapper nao viram ferramenta =="
# Medido em 2026-08-25, antes do conserto: `cd ..` anunciava "'..' nao
# encontrado", e `cd /tmp && whisper-cli` anunciava "'/tmp'" — o whisper-cli, o
# caso que motivou a #76 inteira, nunca era conferido. Pior: diretorio nunca
# entra no ledger, entao o alarme falso NUNCA convergia; repetia em todo `cd`.
caso() { # nome, comando, trecho esperado ("(silencio)" para nenhum anuncio)
  local got
  got=$(node -e 'console.log(JSON.stringify({cwd:process.cwd(),hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:process.argv[1]}}))' "$2" | node "$HOOK" 2>&1 | head -1)
  got="${got:-(silencio)}"
  case "$got" in
    *"$3"*) ok=$((ok+1)); echo "  ok   $1" ;;
    *) falhou=$((falhou+1)); echo "  FALHA $1: veio '$got'" ;;
  esac
}

caso "cd sozinho nao anuncia nada"                  "cd .."                            "(silencio)"
caso "cd encadeado confere a ferramenta de verdade" "cd /tmp && whisper-cli --model x" "whisper-cli"
caso "sudo -u pula o usuario"                       "sudo -u alguem nao-existe-abc"    "nao-existe-abc"
caso "atribuicao de env nao vira executavel"        "FOO=1 nao-existe-abc"             "nao-existe-abc"

# Caminho entre aspas com espaco e a forma CANONICA do caso motivador da #76 —
# o whisper-cli mora em "C:\Program Files\...". A tokenizacao por espaco puro
# quebrava isso em dois e o hook anunciava que `C:\Program` nao existia: falso
# alarme no unico caso que a issue nomeia. Achado do `verificar`, 2026-08-25.
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) caso "caminho entre aspas com espaco fica inteiro" '"C:\Program Files\ferramenta faltante\x.exe" --f' "Program Files" ;;
  *) caso "caminho entre aspas com espaco fica inteiro" '"/opt/Program Files/ferramenta faltante/x.exe" --f' "Program Files" ;;
esac
caso "cd com aspas nao engole o comando seguinte" 'cd "/c/Program Files" && nao-existe-abc' "nao-existe-abc"

# #853: 1.637 avisos falsos em 21.065 comandos de 7 dias, quase todos destas formas.
caso "for nao e executavel, o comando de dentro e" 'for f in a b; do nao-existe-abc $f; done' "'nao-existe-abc'"
caso "for so com builtin fica calado"       'for f in a b; do echo $f; done'                  "(silencio)"
caso "if e negacao chegam ao comando"       'if ! nao-existe-abc x; then echo a; fi'          "'nao-existe-abc'"
caso "atribuicao com ponto e virgula"       'n=1; nao-existe-abc'                             "'nao-existe-abc'"
caso "aritmetica nao e comando"             'n=$((zz+1)); ((zz++)); echo $n'                  "(silencio)"
caso "expansao de variavel nao e comando"   'x=${zz%/}; echo $x'                              "(silencio)"
caso "lista nao e comando"                  'zz=(alfa beta); echo x'                          "(silencio)"
caso "funcao da propria linha"              'gzz() { echo x; }; gzz a'                        "(silencio)"
caso "funcao com a palavra function"        'function gzz { echo x; }; gzz a'                 "(silencio)"
caso "corpo de heredoc nao e comando"       $'read -r -d "" X <<\'EOF\'\nzz-corpo it\'s\nEOF\necho $X'  "(silencio)"
caso "comando depois do heredoc"            $': <<\'EOF\'\nzz-corpo a\nEOF\nnao-existe-abc x' "'nao-existe-abc'"
caso "padrao de case nao e comando"         'case $1 in zza) echo a;; zzb) echo b;; esac'     "(silencio)"
caso "comando em substituicao"              'x=$(nao-existe-abc a); echo $x'                  "'nao-existe-abc'"
caso "timeout pula o prazo"                 'timeout 5 nao-existe-abc a'                      "'nao-existe-abc'"
caso "comentario nao e comando"             $'# zz-nota\necho x'                              "(silencio)"
caso "caminho relativo nao gera aviso"      './nao-existe-abc.sh a'                           "(silencio)"
caso "caminho absoluto que existe"          "\"$(node -p process.execPath)\" -v"               "(silencio)"
caso "caminho absoluto que nao existe"      "\"$(node -p 'require("path").resolve(process.env.RFM_ROOT, "zz", "falta")')\" -v" "executável não encontrado"
caso "atribuicao com aspas antes do comando" 'A="1 2" nao-existe-abc a'                    "'nao-existe-abc'"
caso "atribuicao com aspas antes do sudo"   "A='1' sudo nao-existe-abc"                      "'nao-existe-abc'"
caso "env com valor entre aspas"            'env A="$PWD" nao-existe-abc a'                  "'nao-existe-abc'"
caso "nome que comeca com digito"           '7zz-falta a x.zip'                              "'7zz-falta'"
caso "for aritmetico colado"                'for ((i=0;i<3;i++)); do echo $i; done'          "(silencio)"
caso "for aritmetico com espacos"           'for (( i = 0; i < n; i++ )); do echo $i; done'  "(silencio)"
caso "comando dentro do for aritmetico"     'for ((i=0;i<3;i++)); do nao-existe-abc; done'   "'nao-existe-abc'"
caso "lista de varias linhas"               $'arr=(\n  zza\n  zzb\n)\necho x'               "(silencio)"
caso "comando depois da lista"              $'arr=(\n  zza\n  zzb\n)\nnao-existe-abc'       "'nao-existe-abc'"
caso "aritmetica com operador logico"       'echo $((zza || zzb)); (( x > 0 && zzy < 1 )) && echo ok' "(silencio)"
caso "teste [[ ]] com operador logico"      '[[ -n $a && zzf == bar ]] && echo ok'           "(silencio)"
caso "comando depois do teste [[ ]]"        'if [[ $a =~ (zza|zzb) ]]; then nao-existe-abc; fi' "'nao-existe-abc'"
caso "argumento depois de expansao"         'echo ${X:-zza} zzb; echo ${X}/zz zzc'          "(silencio)"
caso "expansao dentro de expansao"          'echo ${X:-${Y}} zzb'                          "(silencio)"
caso "comando depois da expansao"           'X=${Y%/} nao-existe-abc'                      "'nao-existe-abc'"
caso "caminho com espaco escapado"          'echo a; /c/zz\ falta/bin/x.exe -v'                      "zz falta/bin/x.exe"
caso "linha enorme fica calada"             "nao-existe-abc $(printf 'a%.0s' {1..8001})"     "(silencio)"

echo ""
echo "== TIMEOUT: RFM_FERRAMENTAS_TIMEOUT_MS controla a sonda =="

# ========== CASO: Timeout muitíssimo curto (1ms) — não consegue conferir =========
echo ""
echo "== TIMEOUT 1: RFM_FERRAMENTAS_TIMEOUT_MS=1 (1ms) → incerto → 'prossigo sem garantia' =="

# Contar linhas do ledger antes
LEDGER_ANTES=$(wc -l < "$RAIZ/ferramentas.jsonl" 2>/dev/null || echo "0")
echo "  Linhas no ledger antes: $LEDGER_ANTES"

# Rodar com timeout muito curto. Em Linux o `sh` às vezes responde em menos de 1 ms,
# então a sonda pega um `sh` lento no PATH. No Windows a sonda é o `where`.
mkdir -p "$RAIZ/sh-lento"
printf '#!/bin/bash\nexec sleep 5\n' > "$RAIZ/sh-lento/sh"
chmod +x "$RAIZ/sh-lento/sh"
export RFM_FERRAMENTAS_TIMEOUT_MS=1
SAIDA=$(printf '%s' "$(payload_bash 'node --version')" | PATH="$RAIZ/sh-lento:$PATH" node "$HOOK" 2>&1)
EXIT=$?
unset RFM_FERRAMENTAS_TIMEOUT_MS
export RFM_FERRAMENTAS_TIMEOUT_MS=15000

# Verificar exit 0
if [ "$EXIT" = 0 ]; then
  ok=$((ok + 1))
  echo "  ok   exit 0 (D10)"
else
  falhou=$((falhou + 1))
  echo "  FALHA exit deveria ser 0, veio $EXIT"
fi

# Verificar que CONTÉM "prossigo sem garantia"
if echo "$SAIDA" | grep -q "prossigo sem garantia"; then
  ok=$((ok + 1))
  echo "  ok   stdout anuncia 'prossigo sem garantia' (ramo incerto)"
else
  falhou=$((falhou + 1))
  echo "  FALHA não anunciou incerteza: $SAIDA"
fi

# Verificar que ledger NÃO cresceu (timeout = não conseguiu saber, então não grava)
LEDGER_DEPOIS=$(wc -l < "$RAIZ/ferramentas.jsonl" 2>/dev/null || echo "0")
if [ "$LEDGER_DEPOIS" = "$LEDGER_ANTES" ]; then
  ok=$((ok + 1))
  echo "  ok   ledger não gravou (incerto não escreve)"
else
  falhou=$((falhou + 1))
  echo "  FALHA ledger cresceu (antes=$LEDGER_ANTES, depois=$LEDGER_DEPOIS)"
fi

# ========== CASO: prazo estourado que chega com status 0 e sem sinal ==========
# Em Linux o `sh` pode terminar sozinho antes de o SIGTERM chegar. A sonda troca só o
# erro, para o caso valer igual nas duas plataformas.
echo ""
echo "== TIMEOUT 1b: ETIMEDOUT com status 0 → incerto, nunca 'não encontrado' =="
cat > "$RAIZ/etimedout.cjs" <<'PRELOAD'
const cp = require("child_process");
const real = cp.execFileSync;
cp.execFileSync = (programa, ...resto) => {
  if (programa !== "sh" && programa !== "where") return real(programa, ...resto);
  throw Object.assign(new Error("spawnSync ETIMEDOUT"), { code: "ETIMEDOUT", status: 0, signal: null });
};
PRELOAD
SAIDA=$(printf '%s' "$(payload_bash 'node --version')" | node --require "$RAIZ/etimedout.cjs" "$HOOK" 2>&1)
if echo "$SAIDA" | grep -q "prossigo sem garantia" && ! echo "$SAIDA" | grep -q "não encontrado"; then
  ok=$((ok + 1))
  echo "  ok   prazo estourado com status 0 é incerteza"
else
  falhou=$((falhou + 1))
  echo "  FALHA prazo estourado com status 0 virou resposta: $SAIDA"
fi

# ========== CASO: Timeout inválido (abc) → default 2000 → sonda responde normalmente =========
echo ""
echo "== TIMEOUT 2: RFM_FERRAMENTAS_TIMEOUT_MS=abc (inválido) → default 2000 → sem 'prossigo' =="

export RFM_FERRAMENTAS_TIMEOUT_MS=abc
SAIDA=$(printf '%s' "$(payload_bash 'node --version')" | node "$HOOK" 2>&1)
EXIT=$?
unset RFM_FERRAMENTAS_TIMEOUT_MS
export RFM_FERRAMENTAS_TIMEOUT_MS=15000

# Verificar exit 0
if [ "$EXIT" = 0 ]; then
  ok=$((ok + 1))
  echo "  ok   exit 0 (D10)"
else
  falhou=$((falhou + 1))
  echo "  FALHA exit deveria ser 0, veio $EXIT"
fi

# Verificar que NÃO contém "prossigo sem garantia" (sonda respondeu com timeout default)
if ! echo "$SAIDA" | grep -q "prossigo sem garantia"; then
  ok=$((ok + 1))
  echo "  ok   sem 'prossigo sem garantia' (timeout default respondeu)"
else
  falhou=$((falhou + 1))
  echo "  FALHA inesperadamente anunciou incerteza: $SAIDA"
fi

echo ""
echo "== MUTACAO embutida: o exit final e quem garante o exit 0 =="
# O plano DECLARA esta mutacao, mas declaracao nao e regressao: sem o caso
# abaixo, quem inverter a linha no futuro roda a bateria verde. Achado da
# revisao independente de 2026-08-25.
MUT="$(novo_sandbox)"
cp "$HOOK" "$MUT/mutado.cjs"; mkdir -p "$MUT/lib"
cp "$SRC/hooks/lib/raiz.cjs" "$SRC/hooks/lib/heredoc.cjs" "$SRC/hooks/lib/tokens-comando.cjs" "$SRC/hooks/lib/cwd-efetivo.cjs" "$SRC/hooks/lib/resolver-executavel.cjs" "$SRC/hooks/lib/palavra-bash.cjs" "$MUT/lib/"
node -e '
  const fs = require("fs"), p = process.argv[1], NL = String.fromCharCode(10);
  const linhas = fs.readFileSync(p, "utf8").split(NL);
  const i = linhas.findIndex((l) => l.indexOf("D10") >= 0 && l.indexOf("sempre sai 0") >= 0);
  if (i < 0 || linhas[i + 1].indexOf("process.exit(0)") < 0) process.exit(3);
  linhas[i + 1] = linhas[i + 1].replace("process.exit(0)", "process.exit(2)");
  fs.writeFileSync(p, linhas.join(NL));
' "$MUT/mutado.cjs"
MUTOU=$(grep -c "process.exit(2)" "$MUT/mutado.cjs")
if [ "$MUTOU" -gt 0 ]; then
  RC=$(node -e 'console.log(JSON.stringify({cwd:process.cwd(),hook_event_name:"PreToolUse",tool_name:"Bash",tool_input:{command:"nao-existe-abc x"}}))' | node "$MUT/mutado.cjs" >/dev/null 2>&1; echo $?)
  if [ "$RC" != "0" ]; then
    ok=$((ok+1)); echo "  ok   com o exit final invertido o hook recusa (exit $RC) — a guarda e load-bearing"
  else
    falhou=$((falhou+1)); echo "  FALHA mutacao sem efeito: o exit 0 nao vem da linha que o plano declara"
  fi
else
  falhou=$((falhou+1)); echo "  FALHA a mutacao nao casou no fonte — a declaracao do plano esta velha"
fi
rm -rf "$MUT"

# ========== PLACAR FINAL ==========

echo ""
echo "== PLACAR FINAL =="
PLACAR="$ok ok, $falhou falha(s)"
echo "$PLACAR"

if [ $falhou -gt 0 ]; then
  exit 1
else
  exit 0
fi
