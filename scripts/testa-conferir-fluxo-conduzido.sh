#!/bin/bash
# Bateria do conferir-fluxo em repositório conduzido (tarefa 6 do plano
# 2026-12-26-rainforest-conduz-protheus; D9 e D20 do design).
# Uso: bash scripts/testa-conferir-fluxo-conduzido.sh
#
# Cobre, nesta ordem:
#   1. design do time: tabela de decisões, seções 4.1 a 4.6 e ## Fora do escopo; cada
#      recusa sai 2 nomeando a falta; varredura local existe e não está vazia.
#   2. cobertura: cada D<n> da tabela cobra tarefa.
#   3. repositório não conduzido: exit e mensagem de antes, inclusive tabela fora de conduzido.
#   4. creep: isenta plano do time, gates e evidências do PRÓPRIO slug na pasta do cliente;
#      o .gates.json de outro slug na mesma pasta é acusado.
#   5. globsIsentos não lança com slug com NUL nem com estado de pasta inválida.
#   6. trava de código depois do revisar: `estado.cjs exigir --estagio verificar` herda a
#      mesma isenção; o controle com arquivo de código no commit continua recusado.
#
# Caixa git em mktemp -d, apagada por trap. CLAUDE_CONFIG_DIR, USERPROFILE e HOME apontam
# para dentro dela: nenhum caso lê a config real da máquina.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SBP="$(mktemp -d)"
trap 'rm -rf "$SBP"' EXIT
misto() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
SRC_M="$(misto "$SRC")"
SBP_M="$(misto "$SBP")"
export CLAUDE_CONFIG_DIR="$SBP_M/.claude-personal" USERPROFILE="$SBP_M" HOME="$SBP_M"
unset RFM_ESTADO_ROOT CLAUDE_PROJECT_DIR

ok=0; falhou=0
afirma() { # rotulo, esperado, obtido
  if [ "$2" = "$3" ]; then ok=$((ok+1)); echo "  ok     $1"; else falhou=$((falhou+1)); echo "  FALHA  $1 (esperava '$2', veio '$3')"; fi
}
contem() { # rotulo, trecho, texto
  case "$3" in
    *"$2"*) ok=$((ok+1)); echo "  ok     $1" ;;
    *) falhou=$((falhou+1)); echo "  FALHA  $1 (sem '$2' em: $3)" ;;
  esac
}

# cf <raiz> <args...>: conferir-fluxo a partir da raiz do caso. Saída em SAIDA, exit em RC.
cf() {
  local r="$1"; shift
  SAIDA="$(cd "$r" && RFM_ESTADO_ROOT="$r" node "$SRC_M/scripts/conferir-fluxo.cjs" "$@" 2>&1)"; RC=$?
}
# est <raiz> <args...>: estado.cjs a partir da raiz do caso.
est() {
  local r="$1"; shift
  (cd "$r" && RFM_ESTADO_ROOT="$r" node "$SRC_M/scripts/estado.cjs" "$@")
}

# estado_conduzido <raiz> <slug> <pasta>: estado do slug com o campo conducao (pasta '' = raiz).
estado_conduzido() {
  mkdir -p "$1/docs/rainforest/estado"
  printf '%s' "{\"slug\":\"$2\",\"conducao\":{\"territorio\":\"t\",\"pasta\":\"$3\",\"branch\":\"b\",\"docs\":\"gates-v2\",\"extensoes_exclusivas\":[\".prw\"],\"escritor\":\"caixa:escritor\"}}" > "$1/docs/rainforest/estado/$2.json"
}
# conduz <raiz> <slug> <pasta>: grava o campo conducao num estado que o iniciar já criou.
conduz() {
  node -e '
    const fs = require("fs");
    const [arq, pasta] = process.argv.slice(1);
    const e = JSON.parse(fs.readFileSync(arq, "utf8"));
    e.conducao = { territorio: "t", pasta, branch: "b", docs: "gates-v2", extensoes_exclusivas: [".prw"], escritor: "caixa:escritor" };
    fs.writeFileSync(arq, JSON.stringify(e, null, 2));
  ' "$1/docs/rainforest/estado/$2.json" "$3"
}
# varredura <raiz> <slug>: arquivo local de varredura, não vazio.
varredura() {
  mkdir -p "$1/docs/rainforest/varredura"
  printf 'varredura de teste\n' > "$1/docs/rainforest/varredura/$2.txt"
}
# muda <arquivo> <expr-sed>: troca o arquivo pela cópia editada pelo sed (fixture).
muda() { sed "$2" "$1" > "$1.tmp" && mv "$1.tmp" "$1"; }

# design_do_time <arquivo>: design do time válido, com D1 e D2 na tabela, sem ## Varredura.
design_do_time() {
  mkdir -p "$(dirname "$1")"
  cat > "$1" <<'EOF'
# Design de teste

## Objetivo

Objetivo de teste.

## Decisões

| ID | Ponto | Decisão | Quem |
|---|---|---|---|
| D1 | Ponto um | Decisão um. Descartado: outra | Luís |
| D2 | Ponto dois | Decisão dois. Descartado: outra | Luís |

## 4.1 Arquitetura

Texto.

## 4.2 Dados

Texto.

## 4.3 Interface

Texto.

## 4.4 Erros

Texto.

## 4.5 Segurança

Texto.

## 4.6 Testes

Texto.

## Fora do escopo

Nada.
EOF
}

# design_antigo <arquivo>: design no formato de antes (lista em ## Decisões fechadas, varredura citada).
design_antigo() {
  mkdir -p "$(dirname "$1")"
  cat > "$1" <<'EOF'
# Design antigo

## Objetivo

Objetivo.

## Decisões fechadas

- **D1 — Primeira decisão.**
- **D2 — Segunda decisão.**

## Avaliado e descartado

Nada.

## Fora de escopo

Nada.

## Em aberto

Nada.

## Varredura

docs/rainforest/varredura/s.txt
EOF
}

# plano_de_duas <arquivo>: plano com duas tarefas, cada uma atendendo uma decisão.
plano_de_duas() {
  mkdir -p "$(dirname "$1")"
  cat > "$1" <<'EOF'
# Plano de teste

### 1. Primeira [tipo: implementar]
atende: D1
arquivos: `scripts/x.cjs`
busca:
- repo | teste | busca de teste
- catalogo | pulado: teste
desfecho: construir
prova-na-base: verde — fixture de teste
mutacao:
  arquivo: `scripts/x.cjs`
  de: `alfa`
  para: `beta`
  bateria: `bash scripts/t.sh`
pronto quando: ok

### 2. Segunda [tipo: implementar]
atende: D2
arquivos: `scripts/y.cjs`
busca:
- repo | teste | busca de teste
- catalogo | pulado: teste
desfecho: construir
prova-na-base: verde — fixture de teste
mutacao:
  arquivo: `scripts/y.cjs`
  de: `alfa`
  para: `beta`
  bateria: `bash scripts/t.sh`
pronto quando: ok
EOF
}

# caso_design <rotulo> <expr-sed|-> <rc> <trecho>: refaz o design do time, edita por sed e confere.
caso_design() {
  design_do_time "$F1"
  [ "$2" = "-" ] || muda "$F1" "$2"
  cf "$R1" design --slug s
  afirma "$1: exit" "$3" "$RC"
  contem "$1: mensagem" "$4" "$SAIDA"
}

# ---------------------------------------------------------------- 1. design do time
echo "== 1. design do time (repo conduzido, pasta do cliente) =="
R1="$SBP/c1"
estado_conduzido "$R1" s cliente-a
varredura "$R1" s
F1="$R1/cliente-a/docs/plans/s-design.md"

caso_design "1a design bom" "-" 0 "ok: 2 decisão(ões) válida(s)"
caso_design "1b falta ## 4.3" "/^## 4\.3/d" 2 "seção obrigatória ausente: ## 4.3"
caso_design "1c falta ## Objetivo" "/^## Objetivo\$/d" 2 "seção obrigatória ausente: ## Objetivo"
caso_design "1d falta ## Fora do escopo" "/^## Fora do escopo\$/d" 2 "seção obrigatória ausente: ## Fora do escopo"
caso_design "1e falta ## Decisões" "/^## Decisões\$/d" 2 "seção obrigatória ausente: ## Decisões"
caso_design "1f ## 4.1 sem título (fim de linha) conta" "s/^## 4\.1 Arquitetura\$/## 4.1/" 0 "ok: 2 decisão(ões) válida(s)"
caso_design "1g número repetido" "s/^| D2 /| D1 /" 2 "decisão(ões) repetida(s): D1"
caso_design "1h buraco na sequência" "s/^| D2 /| D3 /" 2 "esperado D2, pulou para D3"
caso_design "1i célula de decisão vazia" "s/^| D2 .*\$/| D2 | Ponto dois |   | Luís |/" 2 "decisão D2 sem texto"
caso_design "1j lista em vez de tabela" "s/^| D1 .*\$/- **D1 — um**/; s/^| D2 .*\$/- **D2 — dois**/" 0 "ok: 2 decisão(ões) válida(s)"
caso_design "1k ## Decisões fechadas aceita" "s/^## Decisões\$/## Decisões fechadas/" 0 "ok: 2 decisão(ões) válida(s)"

# 1l: tabela dentro de cerca de código não conta.
design_do_time "$F1"
awk '/^\| ID/{print "```"} {print} /^\| D2 /{print "```"}' "$F1" > "$F1.tmp" && mv "$F1.tmp" "$F1"
cf "$R1" design --slug s
afirma "1l tabela em cerca de código não conta: exit" "2" "$RC"
contem "1l tabela em cerca de código não conta: mensagem" "nenhuma decisão encontrada" "$SAIDA"

# 1m e 1n: varredura local ausente e vazia recusam.
design_do_time "$F1"
rm -f "$R1/docs/rainforest/varredura/s.txt"
cf "$R1" design --slug s
afirma "1m varredura ausente: exit" "2" "$RC"
contem "1m varredura ausente: mensagem" "varredura local ausente ou vazia" "$SAIDA"
varredura "$R1" s
: > "$R1/docs/rainforest/varredura/s.txt"
cf "$R1" design --slug s
afirma "1n varredura vazia: exit" "2" "$RC"
contem "1n varredura vazia: mensagem" "varredura local ausente ou vazia" "$SAIDA"
varredura "$R1" s

# ---------------------------------------------------------------- 2. cobertura
echo "== 2. cobertura pelas decisões da tabela =="
P1="$R1/docs/rainforest/planos/s.md"
design_do_time "$F1"
plano_de_duas "$P1"
cf "$R1" cobertura --slug s
afirma "2a cobertura com D1 e D2 atendidas: exit" "0" "$RC"
contem "2a cobertura: mensagem" "ok: cobertura válida — 2 decisão(ões), 2 tarefa(s)" "$SAIDA"
plano_de_duas "$P1"; muda "$P1" 's/^atende: D2$/atende: D1/'
cf "$R1" cobertura --slug s
afirma "2b D2 sem tarefa: exit" "2" "$RC"
contem "2b D2 sem tarefa: mensagem" "decisão D2 não tem tarefa correspondente" "$SAIDA"

# ---------------------------------------------------------------- 3. não conduzido
echo "== 3. repositório não conduzido: exit e mensagem de antes =="
R3="$SBP/c3"
mkdir -p "$R3/docs/rainforest/estado"
printf '%s' '{"slug":"s"}' > "$R3/docs/rainforest/estado/s.json"
varredura "$R3" s
design_antigo "$R3/docs/rainforest/design/s.md"
cf "$R3" design --slug s
afirma "3a design de antes (lista): exit" "0" "$RC"
contem "3a design de antes: mensagem" "ok: 2 decisão(ões) válida(s)" "$SAIDA"
muda "$R3/docs/rainforest/design/s.md" 's/^- \*\*D\([0-9]\) — .*$/| D\1 | p | d | q |/'
cf "$R3" design --slug s
afirma "3b tabela não conta fora de conduzido: exit" "2" "$RC"
contem "3b tabela não conta fora de conduzido: mensagem" "nenhuma decisão encontrada no formato D<n>" "$SAIDA"
design_antigo "$R3/docs/rainforest/design/s.md"
plano_de_duas "$R3/docs/rainforest/planos/s.md"
cf "$R3" cobertura --slug s
afirma "3c cobertura de antes: exit" "0" "$RC"
contem "3c cobertura de antes: mensagem" "ok: cobertura válida — 2 decisão(ões), 2 tarefa(s)" "$SAIDA"

# ---------------------------------------------------------------- 4. creep
echo "== 4. creep isenta só o próprio slug na pasta do cliente =="
R4="$SBP/c4"
mkdir -p "$R4"
(cd "$R4" && git init -q && git config user.email t@t && git config user.name t && git config commit.gpgsign false \
  && echo base > base.txt && git add base.txt && git commit -qm base)
estado_conduzido "$R4" s cliente-a
varredura "$R4" s
design_do_time "$R4/cliente-a/docs/plans/s-design.md"
plano_de_duas "$R4/docs/rainforest/planos/s.md"
(cd "$R4" && git add -A && git commit -qm "setup do fluxo s")
BASE4="$(cd "$R4" && git rev-parse HEAD)"

mkdir -p "$R4/scripts" "$R4/cliente-a/docs/plans/s-evidencias"
echo x > "$R4/scripts/x.cjs"
echo d > "$R4/cliente-a/docs/plans/s-design.md"
echo p > "$R4/cliente-a/docs/plans/s-plan.md"
echo g > "$R4/cliente-a/docs/plans/s.gates.json"
echo e > "$R4/cliente-a/docs/plans/s-evidencias/ev.txt"
echo pr > "$R4/docs/rainforest/planos/s.pr.md"
(cd "$R4" && git add -A && git commit -qm "codigo e rastro do s")
cf "$R4" creep --slug s --base "$BASE4" --head HEAD
afirma "4a rastro do próprio slug + código coberto: exit" "0" "$RC"
contem "4a: mensagem" "ok: sem creep" "$SAIDA"

echo x > "$R4/cliente-a/docs/plans/outro.gates.json"
(cd "$R4" && git add -A && git commit -qm "gates de outro slug")
cf "$R4" creep --slug s --base "$BASE4" --head HEAD
afirma "4b gates de outro slug na mesma pasta: exit" "2" "$RC"
contem "4b acusa o gates de outro slug" "cliente-a/docs/plans/outro.gates.json" "$SAIDA"
afirma "4c só o de outro slug é acusado" "1" "$(printf '%s\n' "$SAIDA" | grep -c '^  cliente-a/')"

# ---------------------------------------------------------------- 5. globsIsentos não lança
echo "== 5. globsIsentos não lança =="
saida="$(cd "$R4" && RFM_ESTADO_ROOT="$R4" node -e 'const c = require(process.argv[1]); const g = c.globsIsentos({ slug: "a\u0000b", design: null, plano: null, globsDoPlano: [] }); console.log(Array.isArray(g) ? "ok" : "nao");' "$SRC_M/scripts/conferir-fluxo.cjs" 2>&1)"; rc=$?
afirma "5a slug com NUL: não lança" "0" "$rc"
contem "5a slug com NUL: devolve lista" "ok" "$saida"
estado_conduzido "$R4" s2 "../fora"
saida="$(cd "$R4" && RFM_ESTADO_ROOT="$R4" node -e 'const c = require(process.argv[1]); const g = c.globsIsentos({ slug: "s2", design: "d.md", plano: "p.md", globsDoPlano: [] }); console.log(Array.isArray(g) ? "ok" : "nao");' "$SRC_M/scripts/conferir-fluxo.cjs" 2>&1)"; rc=$?
afirma "5b estado com pasta inválida: não lança" "0" "$rc"
contem "5b estado com pasta inválida: devolve lista" "ok" "$saida"

# ---------------------------------------------------------------- 6. trava de código
echo "== 6. estado.cjs marcar --estagio verificar herda a isenção =="
transcrito_para() { # slug, agente_id
  local dir="$SBP_M/.claude-personal/projects/p/$1-$2-ok/subagents"
  mkdir -p "$dir"
  local arq="$dir/agent-$2.jsonl"
  node -e '
const fs = require("fs");
const [arq, slug] = process.argv.slice(1);
const linhas = [
  JSON.stringify({type:"user",message:{role:"user",content:"Slug: "+slug+"\nRevise o diff."}}),
  JSON.stringify({type:"assistant",message:{role:"assistant",content:[{type:"text",text:"Revisado.\nVEREDITO: ok"}]}}),
];
fs.writeFileSync(arq, linhas.join("\n")+"\n");
' "$arq" "$1"
  printf '{"agentType":"rainforest-mind:revisor"}' > "$dir/agent-$2.meta.json"
  printf '%s' "$arq"
}
# Plugin de mentira 'caixa' (validador falso) registrado na config de mentira da bateria.
CAIXA="$SBP/plugins/caixa"
mkdir -p "$CAIXA/skills/trabalhar/assets" "$SBP/.claude-personal/plugins"
cp "$SRC/test/fixtures/territorio/check-gates-falso.py" "$CAIXA/skills/trabalhar/assets/check-gates.py"
printf '{"version":2,"plugins":{"caixa@teste":[{"scope":"user","installPath":"%s","version":"1"}]}}' "$(misto "$CAIXA")" > "$SBP/.claude-personal/plugins/installed_plugins.json"

# prepara_fluxo <raiz> <slug>: repo conduzido com pasta cliente-a, commitado, até revisar ok.
# O slug tem data (AAAA-MM-DD-), exigida pelo plano do time.
prepara_fluxo() {
  local r="$1" s="$2"
  mkdir -p "$r"
  (cd "$r" && git init -q && git config user.email t@t && git config user.name t && git config commit.gpgsign false \
    && echo base > base.txt && git add base.txt && git commit -qm base) || return 1
  varredura "$r" "$s"
  design_do_time "$r/cliente-a/docs/plans/$s-design.md"
  muda "$r/cliente-a/docs/plans/$s-design.md" '/^| D2 /d'
  plano_de_duas "$r/docs/rainforest/planos/$s.md"
  sed '/^### 2\./,$d' "$r/docs/rainforest/planos/$s.md" > "$r/docs/rainforest/planos/$s.md.tmp" && mv "$r/docs/rainforest/planos/$s.md.tmp" "$r/docs/rainforest/planos/$s.md"
  # A mutação não é o assunto aqui, e o arquivo dela não existe na caixa.
  sed '/^mutacao:$/,/^  bateria:/c\
mutacao: n/a\
  motivo: fixture sem comportamento' "$r/docs/rainforest/planos/$s.md" > "$r/plano.tmp" && mv "$r/plano.tmp" "$r/docs/rainforest/planos/$s.md"
  # Cabeçalho do plano do time: título, Design:, Módulo: e Regressão: antes do primeiro ##.
  muda "$r/docs/rainforest/planos/$s.md" "s/^# Plano de teste\$/&\\n\\nDesign: $s-design.md\\nMódulo: teste\\nRegressão: nenhuma/"
  (cd "$r" && git add -A && git commit -qm "setup do fluxo $s") || return 1
  est "$r" iniciar --slug "$s" >/dev/null || return 1
  conduz "$r" "$s" cliente-a || return 1
  est "$r" marcar --slug "$s" --estagio design --status aprovado --json '{"ok":"ok","decisao":{"escolha":"escolha de teste","alternativa_descartada":"alternativa de teste","motivo":"motivo de teste","quem":"dev de teste"}}' >/dev/null || return 1
  (cd "$r" && RFM_ESTADO_ROOT="$r" node "$SRC_M/scripts/plano-time.cjs" gerar --slug "$s") >/dev/null || return 1
  est "$r" marcar --slug "$s" --estagio plano --status ok >/dev/null || return 1
  est "$r" exigir --slug "$s" --estagio executar >/dev/null || return 1
  est "$r" marcar --slug "$s" --estagio executar --status ok --json '{"comando":"node x.cjs","saida":"ok","mutacao":[{"tarefa":1,"resultado":"n/a","motivo":"fixture"}]}' >/dev/null || return 1
  est "$r" exigir --slug "$s" --estagio revisar >/dev/null || return 1
  est "$r" veredito --slug "$s" --estagio revisar --veredito ok --agente rainforest-mind:revisor --agente-id "$s-v1" --transcrito "$(transcrito_para "$s" "$s-v1")" >/dev/null || return 1
  est "$r" marcar --slug "$s" --estagio revisar --status ok --json '{"achados":0,"base":"HEAD","head":"HEAD"}' >/dev/null || return 1
}

# verifica <raiz> <slug>: marcar verificar ok, a porta em que a trava de código depois do revisar roda.
verifica() {
  est "$1" exigir --slug "$2" --estagio verificar >/dev/null || return 1
  est "$1" marcar --slug "$2" --estagio verificar --status ok --json '{"comando":"bash test.sh","saida":"3 casos","sensor_externo":"bash test.sh"}' 2>&1
}

R6a="$SBP/c6a"
prepara_fluxo "$R6a" 2027-01-05-s6a; afirma "6 prepara o fluxo até revisar ok (6a)" "0" "$?"
# O .gates.json do próprio slug já existe (marcar design o gravou): o caso o sobrescreve e o commita.
(cd "$R6a" && printf 'g\n' > cliente-a/docs/plans/2027-01-05-s6a.gates.json && git add cliente-a/docs/plans/2027-01-05-s6a.gates.json && git commit -qm "gates do proprio slug")
SAIDA="$(verifica "$R6a" 2027-01-05-s6a)"; RC=$?
afirma "6a commit só com o gates do próprio slug: exit" "0" "$RC"

R6b="$SBP/c6b"
prepara_fluxo "$R6b" 2027-01-05-s6b; afirma "6 prepara o fluxo até revisar ok (6b)" "0" "$?"
(cd "$R6b" && printf 'o\n' > cliente-a/docs/plans/outro.gates.json && git add cliente-a/docs/plans/outro.gates.json && git commit -qm "gates de outro slug")
SAIDA="$(verifica "$R6b" 2027-01-05-s6b)"; RC=$?
afirma "6b commit com o gates de outro slug derruba: exit" "2" "$RC"
contem "6b acusa o gates de outro slug" "outro.gates.json" "$SAIDA"

R6c="$SBP/c6c"
prepara_fluxo "$R6c" 2027-01-05-s6c; afirma "6 prepara o fluxo até revisar ok (6c)" "0" "$?"
(cd "$R6c" && echo x > scripts-x.cjs && git add scripts-x.cjs && git commit -qm "codigo depois do revisar")
SAIDA="$(verifica "$R6c" 2027-01-05-s6c)"; RC=$?
afirma "6c controle: código depois do revisar segue recusado: exit" "2" "$RC"
contem "6c acusa o arquivo de código" "scripts-x.cjs" "$SAIDA"

# ---------------------------------------------------------------- 7. deriva
echo "== 7. deriva conta as decisões do design em tabela =="
R7="$SBP/c7"
novo7() { mkdir -p "$R7" && cd "$R7" && git init -q; }
(novo7)
design_do_time "$R7/cliente-a/docs/plans/s7-design.md"
plano_de_duas "$R7/docs/rainforest/planos/s7.md"
printf 'Design: `cliente-a/docs/plans/s7-design.md`\n\n%s\n' "$(cat "$R7/docs/rainforest/planos/s7.md")" > "$R7/plano.tmp" && mv "$R7/plano.tmp" "$R7/docs/rainforest/planos/s7.md"
cf "$R7" deriva --slug s7
contem "7 deriva conta D1 e D2 da tabela" "decisões: 2 com âncora" "$SAIDA"

echo "resultado: $ok ok, $falhou falha(s)"
[ "$falhou" -eq 0 ]
