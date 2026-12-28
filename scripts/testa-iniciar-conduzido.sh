#!/bin/bash
# Bateria do `iniciar` em repositorio conduzido (tarefa 9 do plano
# 2026-12-26-rainforest-conduz-protheus): branch padrao, --pasta, campo `conducao` no estado,
# gate `design: pendente`, desfazer quando o escritor de gates falha e a linha do info/exclude.
# Repositorios e configuracao de mentira em mktemp -d, apagados por trap; CLAUDE_CONFIG_DIR,
# USERPROFILE e HOME apontam para dentro dela, e nenhum caso le a config real.
# Uso: bash scripts/testa-iniciar-conduzido.sh
set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SBP="$(mktemp -d)"
trap 'rm -rf "$SBP"' EXIT
RAIZ_SB="$(cygpath -m "$SBP" 2>/dev/null || printf '%s' "$SBP")"
export CLAUDE_CONFIG_DIR="$RAIZ_SB/cfg" USERPROFILE="$RAIZ_SB" HOME="$RAIZ_SB"
unset RFM_ESTADO_ROOT CLAUDE_PROJECT_DIR CI GITHUB_ACTIONS CHECK_GATES_FALSO
ok=0; falhou=0
caso() { # rotulo, 0 = ok
  if [ "$2" = 0 ]; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1 (exit $rc: $saida)"; fi
}
iniciar() { # dir, argumentos do iniciar; saida em $saida, exit em $rc
  local dir="$1"; shift
  saida=$(cd "$dir" && node "$SRC/scripts/estado.cjs" iniciar "$@" 2>&1); rc=$?
}
tem() { printf '%s\n' "$saida" | grep -qF -- "$1"; }
status_de() { (cd "$1" && git status --porcelain --untracked-files=all); }
linhas_exclude() { grep -cx '/docs/rainforest/' "$1/.git/info/exclude" 2>/dev/null; }
nada_gravado() { # worktree: sem estado, sem arquivo novo, sem linha no exclude do clone
  [ ! -e "$1/docs/rainforest" ] && [ -z "$(status_de "$1")" ] && [ "$(linhas_exclude "${1%-wt}")" != 1 ]
}
# eval: as expressoes sao literais escritas neste arquivo (nunca entrada externa).
json() { # arquivo, expressao JS sobre `o`: exit 0 quando verdadeira
  node -e 'const o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); process.exit(eval(process.argv[2])?0:1)' "$1" "$2"
}

# Plugins de mentira: `conduzido` tem o mapa; `caixa` e o escritor e carrega o check-gates.py.
PLUG="$RAIZ_SB/plugins/conduzido"; CAIXA="$RAIZ_SB/plugins/caixa"
VALIDADOR="$CAIXA/skills/trabalhar/assets/check-gates.py"
mkdir -p "$PLUG" "$(dirname "$VALIDADOR")" "$RAIZ_SB/cfg/plugins" "$RAIZ_SB/cfg-vazia/plugins"
cp "$SRC/test/fixtures/territorio/conduzido/territorio.json" "$PLUG/territorio.json"
cp "$SRC/test/fixtures/territorio/check-gates-falso.py" "$VALIDADOR"
printf '{"version":2,"plugins":{"conduzido@teste":[{"scope":"user","installPath":"%s","version":"1"}],"caixa@teste":[{"scope":"user","installPath":"%s","version":"1"}]}}' "$PLUG" "$CAIXA" > "$RAIZ_SB/cfg/plugins/installed_plugins.json"

SEMENTE='{"schema_version":2,"slug":"antigo","design":{"status":"pendente"}}'
novo_repo() { # nome, pastas com docs/plans ('.' = raiz; "-" = nenhuma): repo em $RAIZ_SB/<nome> na main
  local r="$RAIZ_SB/$1"; shift
  mkdir -p "$r" && (cd "$r" && git init -q -b main && git config user.name teste && git config user.email teste && git config core.autocrlf false)
  printf 'x\n' > "$r/fonte.prw"
  for p in "$@"; do
    [ "$p" = - ] && continue
    mkdir -p "$r/$p/docs/plans"; printf '%s\n' "$SEMENTE" > "$r/$p/docs/plans/antigo.gates.json"
  done
  (cd "$r" && git add -A && git commit -q -m "base de teste")
}
conduzido() { # nome, pastas...: repo na main mais o worktree $RAIZ_SB/<nome>-wt em fluxo/x
  local n="$1"
  novo_repo "$@"
  (cd "$RAIZ_SB/$n" && git worktree add -q -b fluxo/x "../$n-wt")
}

S=2027-01-05-saldo-lote
GATES="cliente-a/docs/plans/$S.gates.json"

echo "== 1. caminho feliz num worktree =="
conduzido a cliente-a; A="$RAIZ_SB/a"; W="$RAIZ_SB/a-wt"
iniciar "$W" --slug "$S" --titulo t --pasta cliente-a
EST="$W/docs/rainforest/estado/$S.json"
[ $rc = 0 ]; caso "iniciar conduzido com --pasta sai 0" $?
json "$EST" 'JSON.stringify(o.conducao)===JSON.stringify({territorio:"conduzido",pasta:"cliente-a",branch:"fluxo/x",docs:"gates-v2",extensoes_exclusivas:[".prw",".prx",".tlpp",".ch"],escritor:"caixa:escritor"}) && o.titulo==="t"'
caso "estado gravado onde o gravar grava, com conducao, extensoes e escritor copiados do mapa" $?
json "$W/$GATES" 'o.design.status==="pendente" && o.slug===process.argv[1].split("/").pop().replace(".gates.json","") && o.branch==="fluxo/x"'
caso "cria o .gates.json do slug na pasta do cliente com design pendente" $?
[ "$(status_de "$W")" = "?? $GATES" ]
caso "depois do iniciar, git status nao mostra docs/rainforest" $?
[ "$(linhas_exclude "$A")" = 1 ] && tem 'exclude: linha /docs/rainforest/ gravada em'
caso "linha do exclude entra no git common dir e e anunciada" $?
tem 'o estado e local' && ! tem 'commite este arquivo' && tem 'proximo: design'
caso "saida diz que o estado e local e nao manda commitar" $?

saida=$(cd "$W" && node "$SRC/scripts/estado.cjs" nao-existe --slug "$S" 2>&1); rc=$?
[ $rc = 1 ] && tem 'uso: iniciar [--pasta <cliente>]'
caso "a linha de uso cita --pasta" $?

echo "== 2. segundo iniciar no mesmo clone =="
iniciar "$W" --slug "2027-01-06-outro" --pasta cliente-a
[ $rc = 0 ] && [ "$(linhas_exclude "$A")" = 1 ] && tem 'ja estava em'
caso "dois iniciar deixam a linha do exclude uma vez so" $?

echo "== 3. exclude preserva o que havia =="
conduzido b cliente-a
printf 'meu-ignore' > "$RAIZ_SB/b/.git/info/exclude"
iniciar "$RAIZ_SB/b-wt" --slug "$S"
printf 'meu-ignore\n/docs/rainforest/\n' > "$SBP/esperado"
[ $rc = 0 ] && cmp -s "$SBP/esperado" "$RAIZ_SB/b/.git/info/exclude"
caso "exclude sem quebra no fim: preserva a linha e acrescenta a quebra antes" $?
json "$RAIZ_SB/b-wt/docs/rainforest/estado/$S.json" 'o.conducao.pasta==="cliente-a"'
caso "um so docs/plans sem --pasta: a pasta sai dele" $?
conduzido c cliente-a
printf 'a\r\n' > "$RAIZ_SB/c/.git/info/exclude"
iniciar "$RAIZ_SB/c-wt" --slug "$S"
printf 'a\r\n/docs/rainforest/\r\n' > "$SBP/esperado"
[ $rc = 0 ] && cmp -s "$SBP/esperado" "$RAIZ_SB/c/.git/info/exclude"
caso "exclude com CRLF continua CRLF" $?
conduzido d .
rm -rf "$RAIZ_SB/d/.git/info"
iniciar "$RAIZ_SB/d-wt" --slug "$S"
[ $rc = 0 ] && [ "$(linhas_exclude "$RAIZ_SB/d")" = 1 ]
caso "sem a pasta info, ela e criada" $?
json "$RAIZ_SB/d-wt/docs/rainforest/estado/$S.json" 'o.conducao.pasta===""' && [ -f "$RAIZ_SB/d-wt/docs/plans/$S.gates.json" ]
caso "um so docs/plans na raiz: pasta vazia e gates na raiz" $?

echo "== 4. branch padrao e checkout principal =="
conduzido e cliente-a; E="$RAIZ_SB/e"
iniciar "$E" --slug "$S" --pasta cliente-a
[ $rc = 2 ] && printf '%s\n' "$saida" | grep -qx "git worktree add .claude/worktrees/$S -b fluxo/$S" && nada_gravado "$E"
caso "na branch padrao sai 2 com o git worktree add pronto e nada grava" $?
comando=$(printf '%s\n' "$saida" | grep '^git worktree add ')
(cd "$E" && $comando -q) >/dev/null 2>&1
iniciar "$E/.claude/worktrees/$S" --slug "$S" --pasta cliente-a
[ $rc = 0 ]; caso "o comando colado cria o worktree onde o iniciar passa" $?
export CI=1
conduzido f cliente-a
iniciar "$RAIZ_SB/f" --slug "$S"
[ $rc = 2 ] && tem 'branch padr'
caso "na branch padrao recusa tambem com CI no ambiente" $?
unset CI
(cd "$RAIZ_SB/f-wt" && git checkout -q --detach)
iniciar "$RAIZ_SB/f-wt" --slug "$S"
[ $rc = 2 ] && tem 'HEAD solto' && nada_gravado "$RAIZ_SB/f-wt"
caso "HEAD solto sai 2 e nada grava" $?
(cd "$RAIZ_SB/f" && git checkout -q -b outra)
iniciar "$RAIZ_SB/f" --slug "$S"
[ $rc = 2 ] && tem 'o checkout principal est' && [ ! -e "$RAIZ_SB/f/docs/rainforest" ]
caso "checkout principal fora da padrao segue recusado como hoje" $?
export CI=1
iniciar "$RAIZ_SB/f" --slug "$S"
[ $rc = 0 ] && [ "$(linhas_exclude "$RAIZ_SB/f")" = 1 ]
caso "no checkout principal (common dir relativo) o exclude entra no .git dele" $?
unset CI

conduzido s cliente-a
iniciar "$RAIZ_SB/s-wt/cliente-a" --slug "$S"
[ $rc = 2 ] && tem 'raiz deste reposit' && nada_gravado "$RAIZ_SB/s-wt" && [ ! -e "$RAIZ_SB/s-wt/cliente-a/docs/rainforest" ]
caso "de dentro de uma subpasta sai 2 e nada grava" $?
export CLAUDE_PROJECT_DIR="$RAIZ_SB/s"
iniciar "$RAIZ_SB/s-wt" --slug "$S"
[ $rc = 2 ] && tem 'raiz deste reposit' && nada_gravado "$RAIZ_SB/s-wt" && [ ! -e "$RAIZ_SB/s/docs/rainforest" ]
caso "raiz apontando para outro checkout sai 2 e nada grava" $?
unset CLAUDE_PROJECT_DIR

echo "== 5. --pasta =="
conduzido g . cliente-a cliente-b; G="$RAIZ_SB/g-wt"
iniciar "$G" --slug "$S"
[ $rc = 2 ] && tem '--pasta .' && tem '--pasta cliente-a' && tem '--pasta cliente-b' && nada_gravado "$G"
caso "mais de um docs/plans sem --pasta: exit 2 com a lista" $?
BS="$(node -e 'process.stdout.write(String.fromCharCode(92))')"
for ruim in nao-existe .. ../g 'cliente-a/../cliente-b' 'C:/cliente-a' "cliente-a${BS}..${BS}.." "$G/cliente-a"; do
  iniciar "$G" --slug "$S" --pasta "$ruim"
  [ $rc = 2 ] && tem 'RECUSADO' && nada_gravado "$G"
  caso "--pasta '$ruim' sai 2 e nada grava" $?
done
SRC_M="$(cygpath -m "$SRC" 2>/dev/null || printf '%s' "$SRC")"  # sem a conversao do MSYS, o node precisa de C:/
saida=$(cd "$G" && MSYS_NO_PATHCONV=1 node "$SRC_M/scripts/estado.cjs" iniciar --slug "$S" --pasta /cliente-a 2>&1); rc=$?
[ $rc = 2 ] && tem 'relativa' && nada_gravado "$G"
caso "--pasta absoluta com barra inicial sai 2" $?
iniciar "$G" --slug "$S" --pasta
[ $rc = 2 ] && tem 'pede a pasta' && nada_gravado "$G"
caso "--pasta sem valor no fim sai 2" $?
iniciar "$G" --slug "$S" --pasta --titulo t
[ $rc = 2 ] && tem 'pede a pasta' && nada_gravado "$G"
caso "--pasta seguida de outra flag sai 2" $?
mkdir -p "$RAIZ_SB/fora/docs/plans"
node -e 'require("fs").symlinkSync(process.argv[1], process.argv[2], "junction")' "$RAIZ_SB/fora" "$G/atalho"
iniciar "$G" --slug "$S" --pasta atalho
[ $rc = 2 ] && tem 'fora do reposit' && [ ! -e "$G/docs/rainforest" ] && [ -z "$(ls "$RAIZ_SB/fora/docs/plans")" ]
caso "--pasta por link que resolve para fora do repositorio sai 2" $?
node -e 'const fs=require("fs"); try { fs.unlinkSync(process.argv[1]) } catch { fs.rmdirSync(process.argv[1]) }' "$G/atalho"
iniciar "$G" --slug "$S" --pasta .
[ $rc = 0 ] && json "$G/docs/rainforest/estado/$S.json" 'o.conducao.pasta===""' && [ -f "$G/docs/plans/$S.gates.json" ]
caso "--pasta . escolhe a raiz entre varios docs/plans" $?
iniciar "$G" --slug "2027-01-07-b" --pasta cliente-b/
[ $rc = 0 ] && json "$G/docs/rainforest/estado/2027-01-07-b.json" 'o.conducao.pasta==="cliente-b"'
caso "--pasta com barra no fim grava a pasta sem ela" $?

echo "== 6. falha do escritor de gates desfaz tudo =="
conduzido h cliente-a; H="$RAIZ_SB/h-wt"
mv "$VALIDADOR" "$SBP/validador.py"
iniciar "$H" --slug "$S"
[ $rc = 3 ] && tem 'ausente ou desabilitado' && nada_gravado "$H"
caso "sem o validador do plugin: exit e mensagem do gates-time, sem estado nem gates.json" $?
mv "$SBP/validador.py" "$VALIDADOR"
export CHECK_GATES_FALSO=sem-biblioteca
iniciar "$H" --slug "$S"
[ $rc = 3 ] && tem 'jsonschema ausente' && nada_gravado "$H"
caso "validador sem biblioteca: exit 3, sem estado nem gates.json" $?
unset CHECK_GATES_FALSO
# Preload que faz o spawnSync de qualquer Python falhar, como numa maquina sem interpretador.
cat > "$SBP/sem-python.cjs" <<'PRELOAD'
const cp = require('child_process');
const original = cp.spawnSync;
cp.spawnSync = (exe, ...resto) => (require('path').basename(String(exe)).toLowerCase().startsWith('py')
  ? { error: new Error('ENOENT'), status: null, stdout: '', stderr: '' }
  : original(exe, ...resto));
PRELOAD
saida=$(cd "$H" && node -r "$RAIZ_SB/sem-python.cjs" "$SRC/scripts/estado.cjs" iniciar --slug "$S" 2>&1); rc=$?
[ $rc = 3 ] && tem 'nenhum Python' && nada_gravado "$H"
caso "sem Python: exit 3, sem estado nem gates.json" $?

echo "== 7. gates.json que o time ja escreveu =="
printf '{"schema_version":2,"slug":"%s","design":{"status":"pendente"},"chave_do_time":1}\n' "$S" > "$H/$GATES"
cp "$H/$GATES" "$SBP/gates-antes"
iniciar "$H" --slug "$S"
[ $rc = 2 ] && tem 'chave_do_time' && cmp -s "$SBP/gates-antes" "$H/$GATES" && [ ! -e "$H/docs/rainforest" ]
caso "validador reprova gates.json existente: fica byte a byte e sem estado" $?
printf '{"schema_version":2,"slug":"%s","design":{"status":"aprovado"}}\n' "$S" > "$H/$GATES"
cp "$H/$GATES" "$SBP/gates-antes"
iniciar "$H" --slug "$S"
[ $rc = 0 ] && tem "$GATES" && tem 'varrer.cjs' && cmp -s "$SBP/gates-antes" "$H/$GATES" && [ -f "$H/docs/rainforest/estado/$S.json" ]
caso "design aprovado em outra maquina: retoma com o gates.json byte a byte" $?
json "$H/docs/rainforest/estado/$S.json" 'o.conducao.pasta==="cliente-a" && o.conducao.retomada===true'
caso "retomada grava a conducao no estado" $?
iniciar "$H" --slug "$S"
[ $rc = 1 ] && tem 'ja existe' && cmp -s "$SBP/gates-antes" "$H/$GATES"
caso "vizinho: com o estado local presente o iniciar continua recusando" $?
rm -rf "$H/$GATES" "$H/docs/rainforest"

echo "== 8. estado so com leve =="
mkdir -p "$H/docs/rainforest/estado"
printf '{"slug":"%s","leve":{"branch":"fluxo/x","motivo":"m"}}' "$S" > "$H/docs/rainforest/estado/$S.json"
cp "$H/docs/rainforest/estado/$S.json" "$SBP/leve-antes"
export CHECK_GATES_FALSO=sem-biblioteca
iniciar "$H" --slug "$S"
[ $rc = 3 ] && cmp -s "$SBP/leve-antes" "$H/docs/rainforest/estado/$S.json" && [ ! -e "$H/$GATES" ]
caso "falha de gates sobre estado so com leve: o estado volta byte a byte" $?
unset CHECK_GATES_FALSO
iniciar "$H" --slug "$S"
[ $rc = 0 ] && json "$H/docs/rainforest/estado/$S.json" 'o.leve.motivo==="m" && o.conducao.pasta==="cliente-a"'
caso "iniciar sobre estado so com leve preserva o leve e ganha conducao" $?

echo "== 9. repositorios nao conduzidos =="
novo_repo comum -; C="$RAIZ_SB/comum"
iniciar "$C" --slug "$S" --pasta cliente-a
[ $rc = 2 ] && tem 'so vale em repositorio conduzido' && [ ! -e "$C/docs/rainforest" ]
caso "--pasta em repositorio nao conduzido sai 2" $?
iniciar "$C" --slug "$S"
[ $rc = 0 ] && tem 'commite este arquivo' && json "$C/docs/rainforest/estado/$S.json" '!("conducao" in o)' && [ "$(linhas_exclude "$C")" = 0 ] && [ ! -e "$C/docs/plans" ]
caso "repositorio comum continua igual: sem conducao, sem exclude, manda commitar" $?
novo_repo prot cliente-a .; P="$RAIZ_SB/prot"
saida=$(cd "$P" && CLAUDE_CONFIG_DIR="$RAIZ_SB/cfg-vazia" node "$SRC/scripts/estado.cjs" iniciar --slug "$S" 2>&1); rc=$?
[ $rc = 2 ] && tem 'segue o trilho protheus' && [ ! -e "$P/docs/rainforest" ]
caso "repositorio protheus sem mapa continua recusado como hoje" $?

echo "== 10. copia parcial: sem as libs vale o comportamento de hoje =="
# A caixa so roda o `iniciar`: as ausencias abaixo sao require tardio de outros subcomandos.
# caixa-sem: hooks/gate-matar-por-nome.cjs — usado por scripts/lib/skill-de-app.cjs ao conferir uma skill de app
# caixa-sem: scripts/conferir-categoria.cjs — usado so pelo estagio revisar
# caixa-sem: scripts/conferir-fluxo.cjs — usado por marcar e pelos estagios, nao pelo iniciar
# caixa-sem: scripts/memoria.cjs — usado por hooks/lib/memoria-assunto.cjs, que o iniciar nao chama
# caixa-sem: scripts/painel-fluxo.cjs — usado so ao gravar o painel
CX="$RAIZ_SB/caixa-parcial"; mkdir -p "$CX/scripts/lib" "$CX/hooks/lib"
cp "$SRC/scripts/estado.cjs" "$CX/scripts/"
cp -r "$SRC/scripts/lib/." "$CX/scripts/lib/"
cp -r "$SRC/hooks/lib/." "$CX/hooks/lib/"
conduzido i cliente-a; I="$RAIZ_SB/i-wt"
# Sem o gates-time.cjs (nao copiado), com o conducao.cjs: fluxo comum, sem conducao.
saida=$(cd "$I" && node "$CX/scripts/estado.cjs" iniciar --slug "$S" 2>&1); rc=$?
[ $rc = 0 ] && tem 'commite este arquivo' && json "$I/docs/rainforest/estado/$S.json" '!("conducao" in o)' && [ ! -e "$I/$GATES" ] && [ "$(linhas_exclude "$RAIZ_SB/i")" != 1 ]
caso "sem o gates-time: fluxo comum, sem conducao, gates.json nem exclude" $?
rm -f "$CX/hooks/lib/conducao.cjs"
conduzido j .; J="$RAIZ_SB/j-wt"  # worktree novo, sem estado anterior; o trilho de hoje so olha o docs/plans da raiz
saida=$(cd "$J" && node "$CX/scripts/estado.cjs" iniciar --slug "$S" 2>&1); rc=$?
[ $rc = 2 ] && tem 'segue o trilho protheus' && [ ! -e "$J/docs/rainforest" ]
caso "sem o conducao.cjs: recusa do trilho protheus, como hoje" $?

echo "$ok ok, $falhou falha(s)"
[ "$falhou" = 0 ]
