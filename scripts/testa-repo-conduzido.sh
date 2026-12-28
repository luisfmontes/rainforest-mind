#!/bin/bash
# Uma demanda inteira, de `iniciar` a `fechar`, num repositorio Protheus de mentira conduzido pelo
# rainforest (tarefa 14 do plano 2026-12-26-rainforest-conduz-protheus). Duas demandas: uma com
# .prw, sem_probat sim e um ambiente de cliente recusado e depois autorizado; outra so com .py.
# Os comandos sao os da referencia skills/executar/references/repo-conduzido.md, na forma literal
# `node scripts/...`: a funcao `node` abaixo so troca `scripts/` pela pasta do plugin, porque o
# repositorio do time nao tem essa pasta.
# Remoto, plugins, `gh`, config e pasta de dados sao de mentira, dentro de um mktemp -d apagado
# por trap; nada sai para a rede e nada le a config real da maquina.
# Uso: bash scripts/testa-repo-conduzido.sh
set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SBP="$(mktemp -d)"
trap 'cd /; rm -rf "$SBP"' EXIT
RAIZ_SB="$(cygpath -m "$SBP" 2>/dev/null || printf '%s' "$SBP")"
CASA="$RAIZ_SB/casa"; CFG="$RAIZ_SB/cfg"; DADOS="$RAIZ_SB/dados"
mkdir -p "$CASA" "$CFG/plugins" "$DADOS" "$SBP/bin"
export CLAUDE_CONFIG_DIR="$CFG" USERPROFILE="$CASA" HOME="$CASA" RFM_ROOT="$DADOS"
export GH_CONFIG_DIR="$RAIZ_SB/gh-config" GH_LOG="$RAIZ_SB/gh.log"
unset RFM_ESTADO_ROOT CLAUDE_PROJECT_DIR CLAUDE_PLUGIN_ROOT CI GITHUB_ACTIONS CHECK_GATES_FALSO CLAUDE_CODE_SESSION_ID GH_TOKEN GITHUB_TOKEN

ok=0; falhou=0; rc=0; saida=""
caso() { # rotulo, 0 = ok
  if [ "$2" = 0 ]; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1 (exit $rc: $saida)"; fi
}
node() { # `scripts/x.cjs` e o do plugin; o resto vai direto
  case "${1:-}" in
    scripts/*) local s="$1"; shift; command node "$SRC/$s" "$@" ;;
    *) command node "$@" ;;
  esac
}
roda() { saida=$("$@" 2>&1); rc=$?; }
tem() { printf '%s\n' "$saida" | grep -qF -- "$1"; }
# eval: as expressoes sao literais escritas neste arquivo (nunca entrada externa).
json() { # arquivo, expressao JS sobre `o`: exit 0 quando verdadeira
  command node -e 'const o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); process.exit(eval(process.argv[2])?0:1)' "$1" "$2"
}
commit() { git add -A && git commit -q -m "$1"; }
identidade() { git config user.name teste && git config user.email teste && git config core.autocrlf false && git config commit.gpgsign false; }

# ---- gh de mentira -------------------------------------------------------------------
cat > "$SBP/bin/gh" <<'STUB'
#!/bin/bash
printf '%s\n' "$*" >> "$GH_LOG"
echo "gh-de-mentira"
STUB
chmod +x "$SBP/bin/gh"
cat > "$SBP/bin/gh.cmd" <<'STUB'
@echo off
echo %*>>"%GH_LOG%"
echo gh-de-mentira
STUB
export PATH="$SBP/bin:$PATH"

# ---- plugins de mentira: `conduzido` tem o mapa; `caixa` e o escritor e o validador --
PLUG="$RAIZ_SB/plugins/conduzido"; CAIXA="$RAIZ_SB/plugins/caixa"
VALIDADOR="$CAIXA/skills/trabalhar/assets/check-gates.py"
mkdir -p "$PLUG" "$(dirname "$VALIDADOR")"
cp "$SRC/test/fixtures/territorio/conduzido/territorio.json" "$PLUG/territorio.json"
cp "$SRC/test/fixtures/territorio/check-gates-falso.py" "$VALIDADOR"
printf '{"version":2,"plugins":{"conduzido@teste":[{"scope":"user","installPath":"%s","version":"1"}],"caixa@teste":[{"scope":"user","installPath":"%s","version":"1"}]}}' "$PLUG" "$CAIXA" > "$CFG/plugins/installed_plugins.json"

# ---- remoto local e checkout principal -----------------------------------------------
BARE="$RAIZ_SB/remoto.git"; P="$RAIZ_SB/dev"
git init -q --bare -b main "$BARE"
git init -q -b main "$P" && cd "$P" && identidade
for cli in cliente-a cliente-b; do
  mkdir -p "$cli/docs/plans"
  printf '{"schema_version":2,"slug":"antigo","design":{"status":"pendente"}}\n' > "$cli/docs/plans/antigo.gates.json"
done
mkdir -p cliente-a/Fontes; printf 'user function legado()\nreturn\n' > cliente-a/Fontes/LEGADO.prw
commit "base de teste"
git remote add origin "$BARE" && git push -q -u origin main

echo "== 0. a caixa =="
roda command -v gh
[ "$saida" = "$SBP/bin/gh" ]; caso "o gh que o shell chama e o de mentira" $?
[ "$saida" = "$SBP/bin/gh" ] || exit 1 # sem o stub na frente, o passo do PR chamaria o gh da maquina
roda gh --version
[ "$saida" = gh-de-mentira ] && grep -qF -- '--version' "$GH_LOG"
caso "quem responde e o gh de mentira, e ele registra a chamada" $?
# `executar` e o que o `marcar fechar` usa para chamar o gh: no Windows ele acha o gh.cmd.
roda node -e 'const r=require(process.argv[1]).executar("gh",["via-node"],{windowsHide:true}); process.stdout.write(String(r.stdout||""))' "$SRC/hooks/lib/resolver-executavel.cjs"
[ $rc = 0 ] && tem gh-de-mentira && grep -qF via-node "$GH_LOG"
caso "o gh chamado pelos scripts (node) tambem e o de mentira" $?
[ ! -e "$P/scripts" ]; caso "o repositorio do time nao tem scripts/: quem resolve e o plugin" $?

S=2027-01-05-saldo-lote
W="$P/.claude/worktrees/saldo-lote"
EST="$W/docs/rainforest/estado/$S.json"
BASE_PASTA=cliente-a/docs/plans
DESIGN="$BASE_PASTA/$S-design.md"
PLAN="$BASE_PASTA/$S-plan.md"
GATES="$BASE_PASTA/$S.gates.json"
EVID="$BASE_PASTA/$S-evidencias"
MAQ="docs/rainforest/planos/$S.md"
DECISAO='"decisao":{"escolha":"consulta por lote","alternativa_descartada":"relatorio novo","motivo":"menor mudanca","quem":"teste"}'
MUT='"comando":"node harness/saldo.cjs","saida":"3 casos verdes","mutacao":[{"tarefa":1,"resultado":"n/a","motivo":"provado pelo harness"}]'
AGENTES='"territorio":{"agentes":[{"tipo":"caixa:escritor"},{"tipo":"caixa:conferente"}]}'
VERIF='"comando":"node harness/saldo.cjs","saida":"3 casos verdes","sensor_externo":"node harness/saldo.cjs","criterios":[{"tarefa":1,"veredito":"ok"}]'
LINT='"territorio":{"comandos":[{"id":"lint","comando":"advpls appre cliente-a/Fontes/SALDO.prw","saida":"limpo","exit":0}]}'

escreve_design() { # destino, titulo
  cat > "$1" <<DOC
# $2

## Objetivo

Consultar o saldo de um produto por lote.

## Decisões

| # | Ponto | Decisão | Quem |
|---|---|---|---|
| D1 | Forma da consulta | consulta por lote. Descartado: relatorio novo | dev |

## 4.1 — Visão geral

Uma consulta.

## 4.2 — Estrutura de funções

Uma funcao.

## 4.3 — Acesso a dados

Leitura.

## 4.4 — Tratamento de erros

Lote vazio devolve lista vazia.

## 4.5 — Checklist de conformidade

Ok.

## 4.6 — Premissas e aceites registrados

Nenhuma.

## Fora do escopo

Gravacao de saldo.
DOC
}
escreve_maquina() { # slug, pasta do cliente, arquivo de codigo
  mkdir -p docs/rainforest/planos
  cat > "docs/rainforest/planos/$1.md" <<PLANO
# Plano: Saldo por lote

Design: \`$2/docs/plans/$1-design.md\`
Módulo: SIGAEST
Regressão: consulta de saldo sem lote continua igual

## Tarefas

### 1. Consulta de saldo por lote [tipo: implementar]
atende: D1
arquivos: \`$3\`
depende de: nenhuma
busca:
- catalogo | saldo por lote | nada equivalente
- repo | git grep saldo | nada equivalente
desfecho: construir
mutacao: n/a
  motivo: provado pelo harness
prova: \`node harness/saldo.cjs\`
pronto quando: a consulta devolve uma linha por lote — provado por \`node harness/saldo.cjs\`
PLANO
}
png() { # destino: PNG de 1x1, gerado na hora
  command node -e 'require("fs").writeFileSync(process.argv[1], Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==","base64"))' "$1"
}
# O veredito entra como na sessao real: transcrito do subagente e payload de SubagentStop no hook.
veredito_pelo_hook() { # worktree, slug, id do agente
  local dir="$CFG/projects/p/sess-$3/subagents" carga
  mkdir -p "$dir"
  command node -e 'const fs=require("fs"); const [arq,slug]=process.argv.slice(1); fs.writeFileSync(arq,[
    JSON.stringify({type:"user",isSidechain:true,message:{role:"user",content:"Slug: "+slug+"\nRevise o diff."}}),
    JSON.stringify({type:"assistant",isSidechain:true,message:{role:"assistant",content:[{type:"text",text:"Revisado.\nVEREDITO: ok"}]}}),
  ].join("\n")+"\n")' "$dir/agent-$3.jsonl" "$2"
  printf '{"agentType":"rainforest-mind:revisor"}' > "$dir/agent-$3.meta.json"
  carga=$(command node -e 'const [cwd,cfg,id]=process.argv.slice(1); process.stdout.write(JSON.stringify({
    session_id:"sess-"+id, transcript_path:cfg+"/projects/p/sess-"+id+".jsonl", cwd, agent_id:id,
    agent_type:"rainforest-mind:revisor", hook_event_name:"SubagentStop", stop_hook_active:false,
    agent_transcript_path:cfg+"/projects/p/sess-"+id+"/subagents/agent-"+id+".jsonl",
    last_assistant_message:"Revisado.\nVEREDITO: ok"}))' "$1" "$CFG" "$3")
  saida=$(printf '%s' "$carga" | CLAUDE_PLUGIN_ROOT="$SRC" node "$SRC/hooks/veredito-revisor.cjs" 2>&1); rc=$?
}
status_wt() { # nome do worktree: coluna de status do limpar-worktrees
  node scripts/limpar-worktrees.cjs --raiz "$P" 2>&1 | awk -v n="$1" 'length($1)>=length(n) && substr($1,length($1)-length(n)+1)==n {print $2; exit}'
}
envelhece() { find docs/rainforest -exec touch -d "20 minutes ago" {} +; } # fora da janela de "em uso recente"
rastro_igual() { # slug: os quatro arquivos locais do slug estao no principal, byte a byte
  local f n=0
  for f in "docs/rainforest/estado/$1.json" "docs/rainforest/planos/$1.md" "docs/rainforest/varredura/$1.txt" "docs/rainforest/conducao/$1.json"; do
    cmp -s "$f" "$P/$f" && n=$((n+1))
  done
  saida="$n de 4 iguais"; [ "$n" = 4 ]
}

echo "== 1. respostas permanentes e iniciar =="
cd "$P"
roda node scripts/territorio.cjs local ler --chave sem_probat
[ $rc = 3 ]; caso "local ler de pergunta nunca respondida sai 3" $?
roda node scripts/territorio.cjs local gravar --chave sem_probat --valor sim
[ $rc = 0 ]; caso "local gravar sem_probat sim sai 0" $?
roda node scripts/territorio.cjs local gravar --chave ambientes_proprios --valor INTERNO
[ $rc = 0 ]; caso "local gravar ambientes_proprios sai 0" $?
json "$CASA/.rainforest/territorios/conduzido.json" 'o.sem_probat==="sim" && o.ambientes_proprios==="INTERNO"'
caso "o local gravar caiu na pasta pessoal da caixa" $?
roda node scripts/territorio.cjs local ler --chave sem_probat
[ $rc = 0 ] && [ "$saida" = sim ]; caso "local ler devolve a resposta gravada" $?
roda node scripts/territorio.cjs estagio executar
[ $rc = 0 ] && tem 'conducao: rainforest'; caso "territorio estagio executar imprime conducao: rainforest" $?
roda node scripts/estado.cjs iniciar --slug "$S" --titulo t --pasta cliente-a
[ $rc = 2 ] && tem "git worktree add .claude/worktrees/$S -b fluxo/$S" && [ ! -e "$P/docs/rainforest" ]
caso "iniciar na main e recusado com o git worktree add, sem gravar nada" $?

git worktree add -q -b fluxo/saldo-lote "$W" main
cd "$W"
roda node scripts/estado.cjs iniciar --slug "$S" --titulo t
[ $rc = 2 ] && tem cliente-a && tem cliente-b && [ ! -e "$EST" ]
caso "dois clientes sem --pasta: recusa com a lista" $?
roda node scripts/estado.cjs iniciar --slug "$S" --titulo t --pasta cliente-a
[ $rc = 0 ] && json "$EST" 'o.conducao.pasta==="cliente-a" && o.conducao.branch==="fluxo/saldo-lote"' && json "$GATES" 'o.design.status==="pendente"'
caso "iniciar conduzido: estado com conducao e gate design pendente" $?
for par in "design:$DESIGN" "planos:$MAQ" "plano-time:$PLAN" "gates:$GATES" "evidencias:$EVID"; do
  roda node scripts/pastas-docs.cjs caminho --tipo "${par%%:*}" --slug "$S"
  [ $rc = 0 ] && [ "${saida%/}" = "${par#*:}" ]; caso "pastas-docs caminho --tipo ${par%%:*}" $?
done

echo "== 2. design =="
mkdir -p docs/rainforest/varredura; printf 'nenhuma issue nem branch sobre saldo por lote\n' > "docs/rainforest/varredura/$S.txt"
escreve_design "$DESIGN" "Saldo por lote"
roda node scripts/estado.cjs marcar --slug "$S" --estagio design --status aprovado --json '{"doc":"'"$DESIGN"'","ok":"pode seguir",'"$DECISAO"'}'
[ $rc = 0 ] && json "$EST" 'o.design.status==="aprovado"' && json "$GATES" 'o.design.status==="aprovado" && o.design.decisao.escolha==="consulta por lote"'
caso "marcar design aprovado grava estado e gate design" $?

echo "== 3. plano =="
escreve_maquina "$S" cliente-a cliente-a/Fontes/SALDO.prw
roda node scripts/plano-time.cjs gerar --slug "$S"
[ $rc = 0 ] && grep -qF 'Compilação' "$PLAN"; caso "plano-time gerar escreve o -plan.md com os gates de ADVPL" $?
printf 'linha do colega\n' >> "$PLAN"
roda node scripts/estado.cjs marcar --slug "$S" --estagio plano --status ok --json '{"arquivo":"'"$MAQ"'","tarefas":1,"paralelas":[]}'
[ $rc = 2 ] && tem 'editado fora do gerador' && json "$EST" 'o.plano.status!=="ok"'
caso "-plan.md editado pelo colega: o marcar recusa" $?
roda node scripts/plano-time.cjs gerar --slug "$S" --sobrescrever
[ $rc = 0 ] && ! grep -qF 'linha do colega' "$PLAN"; caso "gerar --sobrescrever volta ao gerado" $?
roda node scripts/estado.cjs marcar --slug "$S" --estagio plano --status ok --json '{"arquivo":"'"$MAQ"'","tarefas":1,"paralelas":[]}'
[ $rc = 0 ] && json "$EST" 'o.plano.status==="ok"' && json "$GATES" "o.plan.status===\"ok\" && o.plan.file===\"$PLAN\""
caso "marcar plano ok grava o gate plan" $?

echo "== 4. executar =="
roda node scripts/estado.cjs exigir --slug "$S" --estagio executar
[ $rc = 0 ] && json "$EST" '!!o.executar.catraca_mutacao'; caso "exigir executar sai 0 e arma a catraca" $?
[ ! -e cliente-a/Fontes/SALDO.prw ]; caso "o fonte ainda nao existe quando a dispensa e gravada" $?
roda node scripts/gates-time.cjs gravar --slug "$S" --gate tests_unit --status dispensado
[ $rc = 0 ] && json "$GATES" 'o.tests_unit.status==="dispensado" && o.tests_unit.dispensa.dev==="teste"'
caso "gate tests_unit dispensado com sem_probat sim" $?
commit "design, plano do time e dispensa"
[ "$(git show --name-only --format= HEAD | grep -cF "$BASE_PASTA/")" = 3 ]
caso "commit antes do despacho leva design, -plan.md e gates" $?
printf 'user function saldo()\nreturn\n' > cliente-a/Fontes/SALDO.prw
commit "fonte integrado"
roda node scripts/gates-time.cjs gravar --slug "$S" --gate blocked --status aberto --json '{"waiting_input":"url do ambiente"}'
[ $rc = 0 ] && json "$GATES" 'o.blocked.waiting_input==="url do ambiente"'; caso "gate blocked aberto" $?
roda node scripts/gates-time.cjs gravar --slug "$S" --gate blocked --status limpo
[ $rc = 0 ] && json "$GATES" '!("blocked" in o)'; caso "gate blocked limpo tira a chave" $?
roda node scripts/gates-time.cjs gravar --slug "$S" --gate lint --status ok --json '{"comando":"advpls appre cliente-a/Fontes/SALDO.prw","exit":0}'
[ $rc = 0 ] && json "$GATES" 'o.lint.status==="ok"'; caso "gate lint ok" $?
roda node scripts/gates-time.cjs gravar --slug "$S" --gate code_review --status ok --json '{"agente":"caixa:conferente"}'
[ $rc = 0 ] && json "$GATES" 'o.code_review.status==="ok" && o.code_review.agente==="caixa:conferente"'; caso "gate code_review ok" $?
roda node scripts/gates-time.cjs ambiente --slug "$S" --nome INTERNO
[ $rc = 0 ] && tem 'proprio (lista local)'; caso "ambiente proprio sai 0 sem pedir nada" $?
roda node scripts/gates-time.cjs ambiente --slug "$S" --nome CLIENTE
[ $rc = 2 ] && tem 'de cliente'; caso "ambiente de cliente sai 2" $?
cp "$GATES" "$SBP/antes"
roda node scripts/gates-time.cjs gravar --slug "$S" --gate compile --status ok --ambiente CLIENTE --json '{"comando":"advpls cli compile.ini","exit":0}'
[ $rc = 2 ] && cmp -s "$SBP/antes" "$GATES"; caso "compile no cliente antes do ok e recusado e nao grava" $?
roda node scripts/gates-time.cjs autorizar --slug "$S" --ambiente CLIENTE --ok 'pode compilar no cliente'
[ $rc = 0 ] && json "docs/rainforest/conducao/$S.json" 'o.ambientes.some(a=>a.nome==="cliente")'
caso "autorizar grava o ok do dev no registro local" $?
roda node scripts/gates-time.cjs ambiente --slug "$S" --nome CLIENTE
[ $rc = 0 ] && tem 'autorizado neste fluxo'; caso "depois do autorizar o ambiente de cliente sai 0" $?
roda node scripts/gates-time.cjs gravar --slug "$S" --gate ambiente --status ok --json '{"tipo":"cliente","url":"http://appserver.exemplo.invalid/rest","justificativa":"ambiente interno de desenvolvimento da equipe"}'
[ $rc = 0 ] && json "$GATES" 'o.ambiente.status==="ok"'; caso "gate ambiente ok" $?
roda node scripts/gates-time.cjs gravar --slug "$S" --gate compile --status ok --ambiente CLIENTE --json '{"comando":"advpls cli compile.ini","exit":0}'
[ $rc = 0 ] && json "$GATES" 'o.compile.status==="ok"'; caso "gate compile ok no ambiente autorizado" $?
commit "lint, review e compilacao"
roda node scripts/estado.cjs marcar --slug "$S" --estagio executar --status ok --json "{$MUT}"
[ $rc = 2 ] && tem 'caixa:escritor, caixa:conferente' && json "$EST" 'o.executar.status!=="ok"'
caso "executar sem os dois agentes do mapa e recusado" $?
roda node scripts/estado.cjs marcar --slug "$S" --estagio executar --status ok --json "{$MUT,$AGENTES}"
[ $rc = 0 ] && json "$EST" 'o.executar.status==="ok"'; caso "marcar executar ok com os dois agentes" $?

echo "== 5. revisar =="
BASE=$(git merge-base HEAD main)
roda node scripts/estado.cjs exigir --slug "$S" --estagio revisar
[ $rc = 0 ] && json "$EST" '!!o.revisar.snapshot && o.revisar.vereditos.length===0'; caso "exigir revisar sai 0 e tira o instantaneo" $?
veredito_pelo_hook "$W" "$S" revisor1
[ $rc = 0 ] && json "$EST" 'o.revisar.vereditos.some(v=>v.veredito==="ok" && v.agente==="rainforest-mind:revisor")'
caso "o hook do SubagentStop grava o veredito ok no estado" $?
roda node scripts/estado.cjs marcar --slug "$S" --estagio revisar --status ok --json "{\"achados\":0,\"base\":\"$BASE\",\"head\":\"$(git rev-parse HEAD)\"}"
[ $rc = 0 ] && json "$EST" 'o.revisar.status==="ok"' && json "$GATES" 'o.spec_review.status==="ok" && o.spec_review.agente==="rainforest-mind:revisor"'
caso "marcar revisar ok grava o gate spec_review" $?

echo "== 6. verificar =="
roda node scripts/estado.cjs exigir --slug "$S" --estagio verificar
[ $rc = 0 ] && tem "pre-requisitos de 'verificar' fechados"; caso "exigir verificar sai 0" $?
roda node scripts/gates-time.cjs gravar --slug "$S" --gate deploy --status ok --ambiente CLIENTE --json '{"validated":true}'
[ $rc = 0 ] && json "$GATES" 'o.deploy.status==="ok"'; caso "gate deploy ok" $?
mkdir -p "$EVID"; png "$EVID/01-consulta.png"
roda node scripts/gates-time.cjs gravar --slug "$S" --gate qa_e2e --status ok --json '{"url":"http://appserver.exemplo.invalid/webapp"}'
[ $rc = 0 ] && json "$GATES" 'o.qa_e2e.status==="ok"'; caso "gate qa_e2e ok" $?
roda node scripts/gates-time.cjs gravar --slug "$S" --gate evidence --status ok --json '{"url":"http://appserver.exemplo.invalid/webapp","steps_without_print":0}'
[ $rc = 0 ] && json "$GATES" 'o.evidence.status==="ok" && o.evidence.prints===1'; caso "gate evidence ok conta o print" $?
commit "deploy, e2e e evidencias"
roda node scripts/estado.cjs marcar --slug "$S" --estagio verificar --status ok --json "{$VERIF,$LINT}"
[ $rc = 0 ] && json "$EST" 'o.verificar.status==="ok"'; caso "marcar verificar ok: o commit de gates e evidencias nao reabre o ciclo" $?

echo "== 7. fechar =="
roda node scripts/rastro-local.cjs copiar --slug "$S"
[ $rc = 2 ] && tem 'ainda aberto' && [ ! -e "$P/docs/rainforest" ]; caso "copiar com o fluxo aberto sai 2 e nada copia" $?
roda node scripts/estado.cjs exigir --slug "$S" --estagio fechar
[ $rc = 0 ] && tem "pre-requisitos de 'fechar' fechados"; caso "exigir fechar sai 0" $?
roda node scripts/gates-time.cjs gravar --slug "$S" --gate verify --status aprovado --ok 'conferi no ambiente'
[ $rc = 0 ] && json "$GATES" 'o.verify.status==="aprovado"'; caso "gate verify aprovado com a frase do dev" $?
commit "conferencia final"
roda node scripts/gates-time.cjs conferir --slug "$S" --pronto
[ $rc = 0 ] && tem 'pronto para subir'; caso "o .gates.json final passa em conferir --pronto" $?

roda git status --porcelain
[ -z "$saida" ]; caso "nada pendente no worktree antes do PR" $?
esperado=$(printf '%s\n' cliente-a/Fontes/SALDO.prw "$DESIGN" "$PLAN" "$GATES" "$EVID/01-consulta.png" | LC_ALL=C sort)
obtido=$(git diff --name-only "$BASE" | LC_ALL=C sort)
saida="$obtido"
[ "$obtido" = "$esperado" ]; caso "o PR do time so tem design, plano, gates, evidencias e codigo" $?
roda git push -q -u origin fluxo/saldo-lote
[ $rc = 0 ] && [ "$(git --git-dir="$BARE" rev-parse fluxo/saldo-lote)" = "$(git rev-parse HEAD)" ]
caso "a branch sobe para o remoto local" $?
roda gh pr create --title "Saldo por lote" --body "PR de mentira"
[ $rc = 0 ] && grep -qF 'pr create' "$GH_LOG"; caso "o PR e aberto no gh de mentira" $?

chamadas=$(wc -l < "$GH_LOG")
roda node scripts/estado.cjs marcar --slug "$S" --estagio fechar --status ok --json '{"nao_provado":["revisao visual do relatorio"]}'
[ $rc = 0 ] && tem completo && json "$EST" 'o.fechar.status==="ok"'; caso "marcar fechar ok completa o fluxo" $?
[ "$(wc -l < "$GH_LOG")" = "$chamadas" ]; caso "fechar na branch do fluxo nao chama o gh" $?

echo "== 8. rastro local e worktree =="
cd "$P" && git merge -q --no-ff -m "merge do PR" fluxo/saldo-lote && git push -q origin main
[ "$(git rev-parse main)" = "$(git rev-parse origin/main)" ] && [ -f "$P/$GATES" ]
caso "o PR foi mergeado na main do principal e do remoto" $?
cd "$W"
envelhece
roda status_wt saldo-lote
[ "$saida" = sujo ]; caso "antes da copia o limpar-worktrees segura o worktree" $?
roda node scripts/rastro-local.cjs copiar --slug "$S"
[ $rc = 0 ] && tem 'copiado: '; caso "copiar com o fluxo fechado sai 0" $?
rastro_igual "$S"; caso "estado, plano, varredura e registro chegam iguais ao principal" $?
roda status_wt saldo-lote
[ "$saida" = limpo ]; caso "depois da copia o limpar-worktrees da o worktree como limpo" $?
cd "$P"
roda git worktree remove "$W"
[ $rc = 0 ] && [ ! -e "$W" ] && json "$P/docs/rainforest/estado/$S.json" 'o.fechar.status==="ok"'
caso "git worktree remove: o estado fechado fica no principal" $?
roda git status --porcelain --untracked-files=all -- docs
[ -z "$saida" ]; caso "o rastro copiado nao aparece no git status do principal" $?

# ==================================================================================
echo "== 9. demanda so com .py =="
S2=2027-01-06-relatorio
W2="$P/.claude/worktrees/relatorio"
BASE2_PASTA=cliente-b/docs/plans
DESIGN2="$BASE2_PASTA/$S2-design.md"
PLAN2="$BASE2_PASTA/$S2-plan.md"
GATES2="$BASE2_PASTA/$S2.gates.json"
EVID2="$BASE2_PASTA/$S2-evidencias"
MAQ2="docs/rainforest/planos/$S2.md"
git worktree add -q -b fluxo/relatorio "$W2" main
cd "$W2"
EST2="$W2/docs/rainforest/estado/$S2.json"
roda node scripts/estado.cjs iniciar --slug "$S2" --titulo t --pasta cliente-b
[ $rc = 0 ] && json "$EST2" 'o.conducao.pasta==="cliente-b"'; caso "py: iniciar no segundo cliente" $?
mkdir -p docs/rainforest/varredura; printf 'nenhuma issue nem branch sobre o relatorio\n' > "docs/rainforest/varredura/$S2.txt"
escreve_design "$DESIGN2" "Relatorio de saldo"
roda node scripts/estado.cjs marcar --slug "$S2" --estagio design --status aprovado --json '{"doc":"'"$DESIGN2"'","ok":"pode seguir",'"$DECISAO"'}'
[ $rc = 0 ] && json "$GATES2" 'o.design.status==="aprovado"'; caso "py: design aprovado" $?
escreve_maquina "$S2" cliente-b cliente-b/relatorio.py
roda node scripts/plano-time.cjs gerar --slug "$S2"
[ $rc = 0 ] && grep -qF 'Revisão contra o design' "$PLAN2" && ! grep -qE 'Lint|Compilação|ADVPL' "$PLAN2"
caso "py: -plan.md sem as tarefas de lint, compilacao e revisao ADVPL" $?
roda node scripts/estado.cjs marcar --slug "$S2" --estagio plano --status ok --json '{"arquivo":"'"$MAQ2"'","tarefas":1,"paralelas":[]}'
[ $rc = 0 ] && json "$GATES2" 'o.plan.status==="ok"'; caso "py: plano ok" $?
roda node scripts/estado.cjs exigir --slug "$S2" --estagio executar
[ $rc = 0 ] && json "$EST2" '!!o.executar.catraca_mutacao'; caso "py: exigir executar" $?
printf 'print("saldo")\n' > cliente-b/relatorio.py
commit "fonte py, design e plano"
cp "$GATES2" "$SBP/antes"
roda node scripts/gates-time.cjs gravar --slug "$S2" --gate lint --status ok --json '{"comando":"x","exit":0}'
[ $rc = 2 ] && tem 'arquivo exclusivo' && cmp -s "$SBP/antes" "$GATES2"; caso "py: gravar lint sai 2 e nao grava" $?
roda node scripts/gates-time.cjs gravar --slug "$S2" --gate compile --status ok --ambiente INTERNO --json '{"comando":"x","exit":0}'
[ $rc = 2 ] && tem 'arquivo exclusivo' && cmp -s "$SBP/antes" "$GATES2"; caso "py: gravar compile sai 2 e nao grava" $?
roda node scripts/gates-time.cjs gravar --slug "$S2" --gate code_review --status ok --json '{"agente":"caixa:conferente"}'
[ $rc = 2 ] && tem 'arquivo exclusivo' && cmp -s "$SBP/antes" "$GATES2"; caso "py: gravar code_review sai 2 e nao grava" $?
mkdir -p "$EVID2"; printf 'GET /saldo 200\nAuthorization: Basic ***\n' > "$EVID2/requisicao.txt"
roda node scripts/gates-time.cjs gravar --slug "$S2" --gate tests_unit --status ok --json '{"evidencia":"'"$EVID2"'/requisicao.txt"}'
[ $rc = 0 ] && json "$GATES2" 'o.tests_unit.status==="ok"'; caso "py: gate tests_unit ok com a evidencia do teste por REST" $?
commit "teste por REST"
roda node scripts/estado.cjs marcar --slug "$S2" --estagio executar --status ok --json "{$MUT}"
[ $rc = 0 ] && ! tem caixa: && json "$EST2" 'o.executar.status==="ok" && !("territorio" in o.executar)'
caso "py: executar fecha sem o agente de ADVPL" $?
BASE2=$(git merge-base HEAD main)
roda node scripts/estado.cjs exigir --slug "$S2" --estagio revisar
[ $rc = 0 ] && json "$EST2" '!!o.revisar.snapshot && o.revisar.vereditos.length===0'; caso "py: exigir revisar" $?
veredito_pelo_hook "$W2" "$S2" revisor2
[ $rc = 0 ] && json "$EST2" 'o.revisar.vereditos.some(v=>v.veredito==="ok")'; caso "py: veredito pelo hook" $?
roda node scripts/estado.cjs marcar --slug "$S2" --estagio revisar --status ok --json "{\"achados\":0,\"base\":\"$BASE2\",\"head\":\"$(git rev-parse HEAD)\"}"
[ $rc = 0 ] && json "$GATES2" 'o.spec_review.status==="ok"'; caso "py: revisar ok" $?
roda node scripts/gates-time.cjs gravar --slug "$S2" --gate ambiente --status ok --json '{"tipo":"sandbox","stack":"docker"}'
[ $rc = 0 ] && json "$GATES2" 'o.ambiente.status==="ok" && o.ambiente.tipo==="sandbox"'; caso "py: gate ambiente em Docker" $?
roda node scripts/gates-time.cjs gravar --slug "$S2" --gate deploy --status ok --ambiente INTERNO --json '{"validated":true}'
[ $rc = 0 ] && json "$GATES2" 'o.deploy.status==="ok"'; caso "py: gate deploy no ambiente proprio" $?
png "$EVID2/01-resposta.png"
roda node scripts/gates-time.cjs gravar --slug "$S2" --gate evidence --status ok --json '{"url":"http://appserver.exemplo.invalid/rest","steps_without_print":0}'
[ $rc = 0 ] && json "$GATES2" 'o.evidence.status==="ok" && o.evidence.prints===1'; caso "py: gate evidence" $?
commit "gates e evidencias"
roda node scripts/estado.cjs marcar --slug "$S2" --estagio verificar --status ok --json "{$VERIF}"
[ $rc = 0 ] && ! tem lint && json "$EST2" 'o.verificar.status==="ok"'; caso "py: verificar fecha sem o comando de lint do mapa" $?
roda node scripts/gates-time.cjs gravar --slug "$S2" --gate verify --status aprovado --ok 'conferi'
[ $rc = 0 ] && json "$GATES2" 'o.verify.status==="aprovado"'; caso "py: gate verify" $?
commit "conferencia final"
roda node scripts/gates-time.cjs conferir --slug "$S2" --pronto
[ $rc = 0 ] && tem 'pronto para subir'; caso "py: conferir --pronto" $?
json "$GATES2" '!("lint" in o) && !("compile" in o) && !("code_review" in o)'
caso "py: o .gates.json final nao tem lint, compile nem code_review" $?
esperado=$(printf '%s\n' cliente-b/relatorio.py "$DESIGN2" "$PLAN2" "$GATES2" "$EVID2/01-resposta.png" "$EVID2/requisicao.txt" | LC_ALL=C sort)
obtido=$(git diff --name-only "$BASE2" | LC_ALL=C sort)
saida="$obtido"
[ "$obtido" = "$esperado" ]; caso "py: o PR so tem design, plano, gates, evidencias e codigo" $?
roda node scripts/estado.cjs marcar --slug "$S2" --estagio fechar --status ok --json '{"nao_provado":["volume real"]}'
[ $rc = 0 ] && json "$EST2" 'o.fechar.status==="ok"'; caso "py: fechar ok" $?
envelhece
roda status_wt relatorio
[ "$saida" = sujo ]; caso "py: antes da copia o worktree e segurado" $?
roda node scripts/rastro-local.cjs copiar --slug "$S2"
[ $rc = 0 ] && tem 'copiado: '; caso "py: copiar sai 0" $?
rastro_igual "$S2"; caso "py: rastro local igual no principal" $?
roda status_wt relatorio
[ "$saida" = limpo ]; caso "py: depois da copia o worktree e limpo" $?

echo "$ok ok, $falhou falha(s)"
[ "$falhou" = 0 ]
