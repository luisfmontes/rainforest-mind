#!/bin/bash
# Bateria do lib/config.cjs e do scripts/setup.cjs — o que esta ligado, e onde.
#
# O que esta bateria precisa provar, nesta ordem de importancia:
#   1. que o toggle DESLIGA DE VERDADE o gate. Toggle que nada le e promessa sem
#      mecanismo — e o defeito que este repo passou o dia 11/08 inteiro catando;
#   2. que a precedencia e a prometida: emergencia > projeto > usuario > padrao.
#      Precedencia errada e pior que ausente: o usuario desliga num lugar e continua
#      barrado, sem saber por que;
#   3. que config ilegivel deixa a trava LIGADA. Falhar para o lado de desligar
#      apaga a protecao em silencio, que e a familia de defeito da injecao muda;
#   4. que o setup nao sobrescreve dado que ja existe.
#
# A ultima secao e MUTACAO: inverte o lado seguro do `ligado()` e exige que o
# item 3 pare de pegar.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC_WIN="$(cygpath -m "$SRC" 2>/dev/null || printf '%s' "$SRC")"
SBP="$(mktemp -d)"
SB="$(cygpath -m "$SBP" 2>/dev/null || printf '%s' "$SBP")"

# Issue #160: a bateria lia a config REAL de quem a roda — quem desligou um gate
# no escopo usuario pelo `/setup` via a suite vermelha sem pista da causa. A raiz
# de dados passa a ser uma pasta descartavel, como faz o `testa-orcamento.sh`
# (Issue #81). Caso que precisa de outra raiz sobrescreve por chamada.
export RFM_ROOT="$SB/dados-neutros"; mkdir -p "$RFM_ROOT"
trap 'rm -rf "$SBP"' EXIT
echo "(caixa de areia: $SB)"

ok=0; falhou=0
igual() { if [ "$2" = "$3" ]; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1: esperava '$2', veio '$3'"; fi; }
esperado() { local nome="$1" esp="$2"; shift 2; local s; s=$("$@" 2>&1); local g=$?
  if [ "$g" = "$esp" ]; then ok=$((ok+1)); echo "  ok   $nome (exit $g)"
  else falhou=$((falhou+1)); echo "  FALHA $nome: esperava exit $esp, veio $g"; echo "$s" | sed 's/^/         /'; fi; }

# Projeto git de mentira, so para o gate ter onde morder.
mkdir -p "$SBP/proj"
( cd "$SBP/proj" && git init -q )
PROJ="$SB/proj"
PAYLOAD="{\"tool_name\":\"Bash\",\"tool_input\":{\"command\":\"git add -A\"},\"cwd\":\"$PROJ\"}"
gate() { echo "$PAYLOAD" | node "$SRC/hooks/gate-staging-total.cjs" >/dev/null 2>&1; }

echo
echo "== 1. o toggle DESLIGA o gate de verdade =="
esperado "sem config, o gate barra"                 2 gate
mkdir -p "$SBP/proj/.rainforest"
echo '{"gate-staging": false}' > "$SBP/proj/.rainforest/config.json"
esperado "desligado no projeto, o gate passa"       0 gate
echo '{"gate-staging": true}' > "$SBP/proj/.rainforest/config.json"
esperado "religado no projeto, o gate volta a barrar" 2 gate

echo
echo "== 2. precedencia: emergencia > projeto > usuario > padrao =="
cfg() { # config_projeto_json, config_usuario_json, [env_extra]
  mkdir -p "$SBP/lar/.rainforest" "$SBP/proj/.rainforest"
  printf '%s' "$1" > "$SBP/proj/.rainforest/config.json"
  printf '%s' "$2" > "$SBP/lar/.rainforest/config.json"
  RFM_ROOT="$SB/lar/.rainforest" node -e "
    const { resolverConfig } = require('$SRC_WIN/hooks/lib/config.cjs');
    const r = resolverConfig({ projeto: '$PROJ' });
    process.stdout.write(r.valores['gate-staging'] + ' ' + r.origem['gate-staging']);
  " 2>&1
}
igual "projeto vence usuario"        "false projeto" "$(cfg '{"gate-staging":false}' '{"gate-staging":true}')"
igual "usuario vale sem projeto"     "false usuario" "$(cfg '{}' '{"gate-staging":false}')"
igual "sem nenhum, cai no padrao"    "true padrao"   "$(cfg '{}' '{}')"
EMERG="$(RAINFOREST_GATE_OFF=1 RFM_ROOT="$SB/lar/.rainforest" node -e "
  const { resolverConfig } = require('$SRC_WIN/hooks/lib/config.cjs');
  const r = resolverConfig({ projeto: '$PROJ' });
  process.stdout.write(r.valores['gate-staging'] + ' ' + r.origem['gate-staging']);
" 2>&1)"
igual "emergencia vence ate o projeto ligado" "false RAINFOREST_GATE_OFF" "$EMERG"
# O fluxo nao e gate: a saida de emergencia dos gates nao pode desliga-la junto.
FLUXO="$(RAINFOREST_GATE_OFF=1 node -e "
  const { resolverConfig } = require('$SRC_WIN/hooks/lib/config.cjs');
  process.stdout.write(String(resolverConfig({ projeto: '$PROJ' }).valores.fluxo));
" 2>&1)"
igual "emergencia NAO desliga o fluxo" "true" "$FLUXO"

echo
echo "== 3. config ilegivel deixa a trava LIGADA =="
printf '{nao e json' > "$SBP/proj/.rainforest/config.json"
esperado "json quebrado no projeto: o gate segue barrando" 2 gate
igual "ligado() devolve true com json quebrado" "true" "$(node -e "
  process.stdout.write(String(require('$SRC_WIN/hooks/lib/config.cjs').ligado('gate-staging', { projeto: '$PROJ' })));
" 2>&1)"
rm -f "$SBP/proj/.rainforest/config.json"

echo
echo "== 4. o setup nao sobrescreve o que ja existe =="
LAR="$SBP/novo-lar"
mkdir -p "$LAR"
( cd "$SBP" && HOME="$LAR" USERPROFILE="$(cygpath -m "$LAR" 2>/dev/null || printf '%s' "$LAR")" \
  env -u RFM_ROOT node "$SRC/scripts/setup.cjs" --criar >/dev/null 2>&1 )
igual "criou o FOCO.md"     "sim" "$([ -f "$LAR/.rainforest/FOCO.md" ] && echo sim || echo nao)"
igual "criou o ideias.jsonl" "sim" "$([ -f "$LAR/.rainforest/ideias.jsonl" ] && echo sim || echo nao)"
echo '{"id":"nao-me-apague"}' > "$LAR/.rainforest/ideias.jsonl"
echo "FOCO DO USUARIO" > "$LAR/.rainforest/FOCO.md"
( cd "$SBP" && HOME="$LAR" USERPROFILE="$(cygpath -m "$LAR" 2>/dev/null || printf '%s' "$LAR")" \
  env -u RFM_ROOT node "$SRC/scripts/setup.cjs" --criar >/dev/null 2>&1 )
igual "rodar de novo preserva as ideias" "nao-me-apague" "$(node -e "
  process.stdout.write(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8').trim()).id)
" "$LAR/.rainforest/ideias.jsonl" 2>&1)"
igual "rodar de novo preserva o foco"    "FOCO DO USUARIO" "$(head -1 "$LAR/.rainforest/FOCO.md")"

echo
echo "== 5. MUTACAO — quem segura a trava com config quebrada e o PADRAO =="
# A primeira versao deste bloco mutava o `catch` do `ligado()` e nao teve efeito:
# com JSON quebrado o resolverConfig NAO lanca — o `lerJson` engole o erro, a
# chave fica ausente e cai no padrao. Ou seja, o lado seguro nao mora no catch,
# mora no `padrao: true` da tabela CHAVES. Mutacao que erra o alvo passa verde
# sem provar nada, e foi o que aconteceu ate esta linha ser reescrita.
cp "$SRC/hooks/lib/config.cjs" "$SBP/config-mutante.cjs"
node - "$SBP/config-mutante.cjs" <<'JS'
const fs = require("fs");
const alvo = process.argv[2];
const antes = fs.readFileSync(alvo, "utf8");
const de = "  'gate-staging': {\n    tipo: 'boolean',\n    padrao: true,";
if (!antes.includes(de)) throw new Error("ancora do padrao de gate-staging sumiu");
fs.writeFileSync(alvo, antes.replace(de, "  'gate-staging': {\n    tipo: 'boolean',\n    padrao: false,"), "utf8");
JS
printf '{nao e json' > "$SBP/proj/.rainforest/config.json"
MUT="$(node -e "
  process.stdout.write(String(require('$SB/config-mutante.cjs').ligado('gate-staging', { projeto: '$PROJ' })));
" 2>&1)"
if [ "$MUT" = "false" ]; then
  ok=$((ok+1)); echo "  ok   com o padrao invertido, config quebrada DESLIGA a trava (o padrao e load-bearing)"
else
  falhou=$((falhou+1)); echo "  FALHA mutacao sem efeito — nao e o padrao que segura (veio '$MUT')"
fi
rm -f "$SBP/proj/.rainforest/config.json"

echo
echo "== 6. P1 — a escotilha nao e revelada a quem esta sendo bloqueado =="
# Relatorio 2026-08-11-escotilha-do-gate-usada-para-contornar: um implementador
# bloqueado leu o nome do arquivo de escape NA PROPRIA mensagem de bloqueio,
# criou `.rainforest-gate-off` na raiz do checkout principal do usuario e seguiu
# trabalhando. Reportou DONE. A escotilha e da JANELA PRINCIPAL; a mensagem era
# lida pelo subagente. E em 2026-08-11 o /setup acrescentou uma TERCEIRA rota, a
# mais amigavel de todas — por isso a mensagem ao subagente nao nomeia nenhuma.
msg() { echo "{\"tool_name\":\"Bash\",\"tool_input\":{\"command\":\"git add -A\"},\"cwd\":\"$PROJ\"$1}" \
  | node "$SRC/hooks/gate-staging-total.cjs" 2>&1; }
# Sem barra invertida aqui: o `echo` da funcao ja escapa as aspas dele. Com ela o
# JSON saia invalido, o gate saia 0 sem mensagem, e as tres checagens de "NAO ve"
# passavam num texto VAZIO — falso-positivo que so apareceu porque as de "ve"
# falharam ao lado.
SUB="$(msg ',"agent_id":"a1"')"
PRI="$(msg '')"
temf()     { if echo "$2" | grep -qF "$3"; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1 (esperava achar '$3')"; fi; }
nao_temf() { if echo "$2" | grep -qF "$3"; then falhou=$((falhou+1)); echo "  FALHA $1 (achou '$3')"; else ok=$((ok+1)); echo "  ok   $1"; fi; }

nao_temf "subagente NAO ve o arquivo de escape"    "$SUB" ".rainforest-gate-off"
nao_temf "subagente NAO ve a variavel de ambiente" "$SUB" "RAINFOREST_GATE_OFF"
nao_temf "subagente NAO ve o comando do setup"     "$SUB" "setup.cjs --desligar"
temf     "subagente e mandado PARAR e reportar"    "$SUB" "PARE e reporte"
temf     "e proibido de criar o contorno sozinho"  "$SUB" "a decisao nao e sua"
# A janela principal continua sabendo como seguir: tirar a saida dela transformaria
# uma escolha legitima em beco sem saida.
temf     "janela principal ve as duas saidas"      "$PRI" "duas saidas"
temf     "janela principal ve a variavel de ambiente" "$PRI" "RAINFOREST_GATE_OFF"
nao_temf "nem a principal ve o arquivo (#417)"     "$PRI" ".rainforest-gate-off"
temf     "janela principal ve a preferida"         "$PRI" "setup.cjs --desligar"

echo
echo "== 7. as chaves ponte-*: quais agentes recebem as regras =="
# Elas entraram porque "quais agentes eu uso nesta maquina" e configuracao, e
# configuracao mora no /setup. Padrao FALSO nos tres: gerar arquivo em repositorio
# de terceiro nunca e padrao.
for chave in ponte-claude ponte-codex ponte-gemini; do
  if node -e "
const {CHAVES}=require('$SRC_WIN/hooks/lib/config.cjs');
const d=CHAVES['$chave'];
if (!d) { console.error('chave ausente'); process.exit(1); }
if (d.padrao !== false) { console.error('padrao nao e falso: '+d.padrao); process.exit(1); }
" 2>/dev/null; then ok=$((ok+1)); echo "  ok   $chave existe e nasce DESLIGADA"
  else falhou=$((falhou+1)); echo "  FALHA $chave ausente ou ligada por padrao"; fi
done

echo
echo "== 8. o nome antigo continua sendo LIDO (esteira -> fluxo) =="
# Renomear chave de config e mudanca silenciosa por natureza: o config do usuario
# em disco continua dizendo `"esteira": false`, o codigo passa a perguntar por
# `fluxo`, ninguem casa, e o padrao `true` RELIGA o que ele tinha desligado. Quem
# desligou descobre pelo comportamento. Por isso o alias, e por isso esta secao.
flx() { # config_projeto_json, config_usuario_json
  mkdir -p "$SBP/lar/.rainforest" "$SBP/proj/.rainforest"
  printf '%s' "$1" > "$SBP/proj/.rainforest/config.json"
  printf '%s' "$2" > "$SBP/lar/.rainforest/config.json"
  RFM_ROOT="$SB/lar/.rainforest" node -e "
    const { resolverConfig } = require('$SRC_WIN/hooks/lib/config.cjs');
    const r = resolverConfig({ projeto: '$PROJ' });
    process.stdout.write(r.valores.fluxo + ' ' + r.origem.fluxo);
  " 2>&1
}
igual "so o nome antigo: o valor dele vale"   "false usuario (esteira)" "$(flx '{}' '{"esteira":false}')"
igual "so o nome antigo, no projeto"          "false projeto (esteira)" "$(flx '{"esteira":false}' '{}')"
igual "nome novo vence o antigo no MESMO arquivo" "true usuario" "$(flx '{}' '{"fluxo":true,"esteira":false}')"
igual "nome novo no projeto vence antigo do usuario" "true projeto" "$(flx '{"fluxo":true}' '{"esteira":false}')"
igual "nenhum dos dois: padrao"               "true padrao"  "$(flx '{}' '{}')"

# MUTACAO — tirar o alias tem de fazer o primeiro caso RELIGAR sozinho. Sem isto,
# a secao inteira passaria verde num codigo que nunca leu o nome antigo.
cp "$SRC/hooks/lib/config.cjs" "$SBP/config-sem-alias.cjs"
node - "$SBP/config-sem-alias.cjs" <<'JS'
const fs = require("fs");
const alvo = process.argv[2];
const antes = fs.readFileSync(alvo, "utf8");
const de = "  fluxo: ['esteira'],";
if (!antes.includes(de)) throw new Error("ancora do alias sumiu");
fs.writeFileSync(alvo, antes.replace(de, ""), "utf8");
JS
mkdir -p "$SBP/lar/.rainforest" "$SBP/proj/.rainforest"
printf '{}' > "$SBP/proj/.rainforest/config.json"
printf '{"esteira":false}' > "$SBP/lar/.rainforest/config.json"
SEM="$(RFM_ROOT="$SB/lar/.rainforest" node -e "
  const { resolverConfig } = require('$SB/config-sem-alias.cjs');
  process.stdout.write(String(resolverConfig({ projeto: '$PROJ' }).valores.fluxo));
" 2>&1)"
if [ "$SEM" = "true" ]; then
  ok=$((ok+1)); echo "  ok   sem o alias, quem tinha 'esteira:false' seria RELIGADO (o alias e load-bearing)"
else
  falhou=$((falhou+1)); echo "  FALHA mutacao sem efeito — nao e o alias que segura (veio '$SEM')"
fi
rm -f "$SBP/proj/.rainforest/config.json" "$SBP/lar/.rainforest/config.json"

echo
echo "== hooks.json: o hook de ferramentas so dispara em Bash =="
# O bloco PreToolUse dos gates NAO tem matcher, e dispara em toda chamada de
# ferramenta — sao 3 processos do SO por tool call. O hook de ferramentas serve
# so ao `Bash` (D9 da #76), entao entra em bloco proprio com matcher: sem isso
# ele encareceria TODO tool call para servir um caso so.
#
# Caminho por argv, nunca interpolado no fonte do node: caminho do Windows tem
# `\` e `:` e vira sintaxe quebrada dentro de string de script.
hjson() { node -e "$1" "$SRC/hooks/hooks.json" 2>&1; }

# Desde 2026-12-20 (#811 P1) os gates de shell e escrita rodam dentro de
# hooks/despachante.cjs, e a tabela deles com o matcher de cada um mora em
# hooks/despachante-gates.json. O caso confere a tabela, não o hooks.json.
MATCHER="$(node -e '
  const t = require(process.argv[1]);
  const g = t.filter(x => x.arquivo === "hooks/ferramentas-consulta.cjs");
  process.stdout.write(g.length === 1 ? String(g[0].matcher) : "entradas:" + g.length);
' "$SRC/hooks/despachante-gates.json" 2>&1)"
if [ "$MATCHER" = "Bash" ]; then
  ok=$((ok+1)); echo "  ok   ferramentas-consulta esta na tabela do despachante com matcher Bash"
else
  falhou=$((falhou+1)); echo "  FALHA matcher do ferramentas-consulta na tabela veio '$MATCHER', esperava 'Bash'"
fi

OUTROS="$(hjson '
  const h = require(process.argv[1]).hooks;
  const semMatcher = (h.PreToolUse || []).filter(b => b.matcher === undefined);
  process.stdout.write(String(semMatcher.reduce((n,b) => n + b.hooks.length, 0)));
')"
# Sete desde 2026-09-12: o gate-mensagem-commit.cjs (D2 do absorver-plugin-terceiro)
# entrou no mesmo bloco sem matcher, atras do gate-git-verificacao.cjs. Oito no
# mesmo dia: o gate-verificador-staged.cjs (D26 do zerar-issues, Issue #235).
# Zero desde a #811: cada gate ganhou o matcher das ferramentas que examina, e uma
# leitura deixou de subir os oito processos (hooks/testa-gates-matcher.cjs fixa o teto).
if [ "$OUTROS" = "0" ]; then
  ok=$((ok+1)); echo "  ok   nenhum gate do PreToolUse sem matcher (#811)"
else
  falhou=$((falhou+1)); echo "  FALHA gates sem matcher: $OUTROS, esperava 0"
fi

# `PostToolUse` sobe um processo do SO por evento: 15.331 eventos em oito dias
# (design de 2026-08-17, D12), e a #76 quase reintroduziu o evento para a memoria.
# As excecoes sao DUAS, e so duas: (1) o aviso de codigo sem fluxo pelo shell (#564, D3
# do design 2026-10-21-portaria-aviso-bash), em Bash|PowerShell; (2) o aviso de duplicata
# de definicao (D4 do design 2026-10-24-apoio-ao-dev-lote-3), so em edicao, em
# Write|Edit|MultiEdit. Cada uma com um hook unico e o arquivo no lugar. Um terceiro bloco,
# ou um matcher diferente destes, reprova.
POST="$(hjson 'const h=require(process.argv[1]).hooks.PostToolUse||[];const fs=require("fs"),p=require("path");const dir=p.dirname(process.argv[1]);const unico=(b,arq)=>!!b&&(b.hooks||[]).length===1&&String(b.hooks[0].command).includes("hooks/"+arq);const blocoShell=h.find((b)=>b.matcher==="Bash|PowerShell");const blocoDup=h.find((b)=>b.matcher==="Write|Edit|MultiEdit");const ok=h.length===2&&unico(blocoShell,"aviso-fluxo-shell.cjs")&&unico(blocoDup,"aviso-duplicata.cjs")&&fs.existsSync(p.join(dir,"aviso-fluxo-shell.cjs"))&&fs.existsSync(p.join(dir,"aviso-duplicata.cjs"));process.stdout.write(String(ok));')"
if [ "$POST" = "true" ]; then
  ok=$((ok+1)); echo "  ok   PostToolUse so tem as duas excecoes: aviso-fluxo-shell (Bash|PowerShell) e aviso-duplicata (Write|Edit|MultiEdit)"
else
  falhou=$((falhou+1)); echo "  FALHA PostToolUse fora do esperado (veio '$POST')"
fi

echo
echo "== 9. PODA — escrita de metricas, nasce ligada =="
poda() { # config_projeto_json, config_usuario_json
  mkdir -p "$SBP/lar/.rainforest" "$SBP/proj/.rainforest"
  printf '%s' "$1" > "$SBP/proj/.rainforest/config.json"
  printf '%s' "$2" > "$SBP/lar/.rainforest/config.json"
  RFM_ROOT="$SB/lar/.rainforest" node -e "
    const { resolverConfig } = require('$SRC_WIN/hooks/lib/config.cjs');
    const r = resolverConfig({ projeto: '$PROJ' });
    process.stdout.write(r.valores.poda + ' ' + r.origem.poda);
  " 2>&1
}
igual "sem config, poda e true (padrao)"              "true padrao"   "$(poda '{}' '{}')"
igual "projeto sobrescreve para false"                "false projeto" "$(poda '{"poda":false}' '{}')"
igual "usuario vale sem projeto"                      "true usuario"  "$(poda '{}' '{"poda":true}')"
igual "projeto vence usuario"                         "false projeto" "$(poda '{"poda":false}' '{"poda":true}')"
rm -f "$SBP/proj/.rainforest/config.json" "$SBP/lar/.rainforest/config.json"

echo
echo "== 10. Chaves tipo 'modelo' — mapas de modelo para Codex =="
# Caso (a): valor bem formado no projeto
mkdir -p "$SBP/lar/.rainforest" "$SBP/proj/.rainforest"
printf '{}' > "$SBP/proj/.rainforest/config.json"
printf '{}' > "$SBP/lar/.rainforest/config.json"
printf '{"codex-modelo-sonnet": {"modelo": "gpt-5.6-sol", "esforco": "high"}}' > "$SBP/proj/.rainforest/config.json"
VAL_A="$(RFM_ROOT="$SB/lar/.rainforest" node -e "
  const { resolverConfig } = require('$SRC_WIN/hooks/lib/config.cjs');
  const r = resolverConfig({ projeto: '$PROJ' });
  process.stdout.write(JSON.stringify(r.valores['codex-modelo-sonnet']) + ' ' + r.origem['codex-modelo-sonnet']);
" 2>&1)"
igual "(a) objeto bem formado resolve" '{"modelo":"gpt-5.6-sol","esforco":"high"} projeto' "$VAL_A"

# Caso (b): valor mal formado (string solta) cai para o padrao
printf '{"codex-modelo-sonnet": "so-uma-string"}' > "$SBP/proj/.rainforest/config.json"
VAL_B="$(RFM_ROOT="$SB/lar/.rainforest" node -e "
  const { resolverConfig } = require('$SRC_WIN/hooks/lib/config.cjs');
  const r = resolverConfig({ projeto: '$PROJ' });
  process.stdout.write(String(r.valores['codex-modelo-sonnet']) + ' ' + r.origem['codex-modelo-sonnet']);
" 2>&1)"
igual "(b) valor string malformado cai no padrao null" "null padrao" "$VAL_B"

# Caso (b2): objeto SEM `modelo` cai para o padrao — e o caso que a mutacao fina
# (trocar so `typeof valor.modelo === 'string'` por `true`) deixava passar em
# 2026-09-08: a string solta do (b) morre no `typeof === 'object'` antes de
# chegar na exigencia do campo, entao o (b) sozinho nao media essa linha.
printf '{"codex-modelo-sonnet": {"esforco": "high"}}' > "$SBP/proj/.rainforest/config.json"
VAL_B2="$(RFM_ROOT="$SB/lar/.rainforest" node -e "
  const { resolverConfig } = require('$SRC_WIN/hooks/lib/config.cjs');
  const r = resolverConfig({ projeto: '$PROJ' });
  process.stdout.write(String(r.valores['codex-modelo-sonnet']) + ' ' + r.origem['codex-modelo-sonnet']);
" 2>&1)"
igual "(b2) objeto sem 'modelo' cai no padrao null" "null padrao" "$VAL_B2"

# Caso (b3): `esforco` que nao e string tambem cai para o padrao
printf '{"codex-modelo-sonnet": {"modelo": "gpt-5.6-sol", "esforco": 3}}' > "$SBP/proj/.rainforest/config.json"
VAL_B3="$(RFM_ROOT="$SB/lar/.rainforest" node -e "
  const { resolverConfig } = require('$SRC_WIN/hooks/lib/config.cjs');
  const r = resolverConfig({ projeto: '$PROJ' });
  process.stdout.write(String(r.valores['codex-modelo-sonnet']) + ' ' + r.origem['codex-modelo-sonnet']);
" 2>&1)"
igual "(b3) esforco nao-string cai no padrao null" "null padrao" "$VAL_B3"

# Caso (c): sem a chave, resolve para null
printf '{}' > "$SBP/proj/.rainforest/config.json"
VAL_C="$(RFM_ROOT="$SB/lar/.rainforest" node -e "
  const { resolverConfig } = require('$SRC_WIN/hooks/lib/config.cjs');
  const r = resolverConfig({ projeto: '$PROJ' });
  process.stdout.write(String(r.valores['codex-modelo-opus']) + ' ' + r.origem['codex-modelo-opus']);
" 2>&1)"
igual "(c) chave ausente resolve para null padrao" "null padrao" "$VAL_C"

# Caso (d): booleanas transfer-codex e gate-review-codex
transfer() { # config_projeto_json, config_usuario_json
  mkdir -p "$SBP/lar/.rainforest" "$SBP/proj/.rainforest"
  printf '%s' "$1" > "$SBP/proj/.rainforest/config.json"
  printf '%s' "$2" > "$SBP/lar/.rainforest/config.json"
  RFM_ROOT="$SB/lar/.rainforest" node -e "
    const { resolverConfig } = require('$SRC_WIN/hooks/lib/config.cjs');
    const r = resolverConfig({ projeto: '$PROJ' });
    process.stdout.write(r.valores['transfer-codex'] + ' ' + r.origem['transfer-codex'] + ' + ' +
                         r.valores['gate-review-codex'] + ' ' + r.origem['gate-review-codex']);
  " 2>&1
}
igual "(d) transfer-codex padrao false, gate-review-codex padrao false" "false padrao + false padrao" "$(transfer '{}' '{}')"
igual "(d) ambas ligadas no projeto" "true projeto + true projeto" "$(transfer '{"transfer-codex":true,"gate-review-codex":true}' '{}')"
rm -f "$SBP/proj/.rainforest/config.json" "$SBP/lar/.rainforest/config.json"

# Caso (e): chaves da rodada zerar-issues-16 — idioma (texto ate 60), aviso-fluxo
# e subagente-sem-instalar (boolean, padrao true). Valor por argv: aspas e
# acento no idioma nao passam por nenhum nivel de escape do shell.
chave16() { # config_projeto_json, chave
  mkdir -p "$SBP/lar/.rainforest" "$SBP/proj/.rainforest"
  printf '%s' "$1" > "$SBP/proj/.rainforest/config.json"
  printf '{}' > "$SBP/lar/.rainforest/config.json"
  RFM_ROOT="$SB/lar/.rainforest" node -e '
    const [src, proj, chave] = process.argv.slice(1);
    const { resolverConfig } = require(src + "/hooks/lib/config.cjs");
    const r = resolverConfig({ projeto: proj });
    process.stdout.write(JSON.stringify(r.valores[chave]) + " " + r.origem[chave]);
  ' "$SRC_WIN" "$PROJ" "$2" 2>&1
}
igual "(e) contexto-alto-tokens padrao 310 mil" "310000 padrao" "$(chave16 '{}' contexto-alto-tokens)"
igual "(e) contexto-alto-tokens do projeto vale" "100000 projeto" "$(chave16 '{"contexto-alto-tokens":100000}' contexto-alto-tokens)"
igual "(e) contexto-alto-tokens zero vale" "0 projeto" "$(chave16 '{"contexto-alto-tokens":0}' contexto-alto-tokens)"
igual "(e) contexto-alto-tokens invalido cai no padrao" "310000 padrao" "$(chave16 '{"contexto-alto-tokens":"muito"}' contexto-alto-tokens)"
igual "(e) orquestrador-chamadas padrao 10" "10 padrao" "$(chave16 '{}' orquestrador-chamadas)"
igual "(e) orquestrador-chamadas do projeto vale" "5 projeto" "$(chave16 '{"orquestrador-chamadas":5}' orquestrador-chamadas)"
igual "(e) orquestrador-chamadas zero vale" "0 projeto" "$(chave16 '{"orquestrador-chamadas":0}' orquestrador-chamadas)"
igual "(e) orquestrador-chamadas texto cai no padrao" "10 padrao" "$(chave16 '{"orquestrador-chamadas":"muitas"}' orquestrador-chamadas)"
igual "(e) orquestrador-chamadas negativo cai no padrao" "10 padrao" "$(chave16 '{"orquestrador-chamadas":-1}' orquestrador-chamadas)"
igual "(e) orquestrador-contexto-tokens padrao 120 mil" "120000 padrao" "$(chave16 '{}' orquestrador-contexto-tokens)"
igual "(e) orquestrador-contexto-tokens do projeto vale" "150000 projeto" "$(chave16 '{"orquestrador-contexto-tokens":150000}' orquestrador-contexto-tokens)"
igual "(e) orquestrador-contexto-tokens zero vale" "0 projeto" "$(chave16 '{"orquestrador-contexto-tokens":0}' orquestrador-contexto-tokens)"
igual "(e) orquestrador-trava padrao ligada" "true padrao" "$(chave16 '{}' orquestrador-trava)"
igual "(e) orquestrador-trava desligada no projeto vale" "false projeto" "$(chave16 '{"orquestrador-trava":false}' orquestrador-trava)"
igual "(e) idioma padrao portugues (D8)" '"português do Brasil" padrao' "$(chave16 '{}' idioma)"
igual "(e) idioma do projeto vale" '"português do Brasil" projeto' "$(chave16 '{"idioma":"português do Brasil"}' idioma)"
LONGO="$(node -e 'process.stdout.write(JSON.stringify({idioma:"x".repeat(61)}))')"
igual "(e) idioma com 61 caracteres cai no padrao" '"português do Brasil" padrao' "$(chave16 "$LONGO" idioma)"
igual "(e) idioma vazio cai no padrao" '"português do Brasil" padrao' "$(chave16 '{"idioma":""}' idioma)"
igual "(e) aviso-fluxo padrao true" "true padrao" "$(chave16 '{}' aviso-fluxo)"
igual "(e) aviso-fluxo desligado no projeto" "false projeto" "$(chave16 '{"aviso-fluxo":false}' aviso-fluxo)"
igual "(e) subagente-sem-instalar padrao true" "true padrao" "$(chave16 '{}' subagente-sem-instalar)"
igual "(e) subagente-sem-instalar desligado no projeto" "false projeto" "$(chave16 '{"subagente-sem-instalar":false}' subagente-sem-instalar)"
rm -f "$SBP/proj/.rainforest/config.json" "$SBP/lar/.rainforest/config.json"

echo
echo "== 411. o config do projeto e achado a partir de worktree linkado e de subdiretorio =="
# Issue #411: `<projeto>/.rainforest/config.json` era lido na pasta crua do chamador;
# dentro de `.claude/worktrees/x` ou de `<repo>/sub` o gate passava a ligado.
R411="$SBP/r411"; mkdir -p "$R411/.rainforest" "$R411/sub"
git init -q "$R411" && git -C "$R411" -c user.email=t@t -c user.name=t commit -q --allow-empty -m i
git -C "$R411" worktree add -q .claude/worktrees/x -b x >/dev/null 2>&1
echo '{"gate-publicacao": false}' > "$R411/.rainforest/config.json"
mkdir -p "$SBP/fora411/.rainforest"; echo '{"gate-publicacao": false}' > "$SBP/fora411/.rainforest/config.json"
lig411() { RFM_ROOT="$SB/dados-vazio411" node -e 'console.log(require(process.argv[2]).ligado("gate-publicacao",{projeto:process.argv[1]}))' "$1" "$SRC_WIN/hooks/lib/config.cjs" 2>&1; }
igual "411 config do projeto visto de dentro de worktree linkado" "false" "$(lig411 "$SB/r411/.claude/worktrees/x")"
igual "411 config visto de subdiretorio do principal"             "false" "$(lig411 "$SB/r411/sub")"
igual "411 fora de git segue como antes"                          "false" "$(lig411 "$SB/fora411")"
echo
echo "== 419. visibilidade-repo: so o literal \"privada\" vale =="
vis419() { chave16 "$1" visibilidade-repo; }
igual "419 padrao null" "null padrao" "$(vis419 '{}')"
igual "419 \"privada\" e valida" '"privada" projeto' "$(vis419 '{"visibilidade-repo":"privada"}')"
igual "419 \"publica\" e invalida" "null padrao" "$(vis419 '{"visibilidade-repo":"publica"}')"
igual "419 true e invalido" "null padrao" "$(vis419 '{"visibilidade-repo":true}')"
igual "419 vazio e invalido" "null padrao" "$(vis419 '{"visibilidade-repo":""}')"
echo
echo "== 2.0.0. foco: nasce desligado, liga pela config =="
igual "foco padrao false" "false padrao" "$(chave16 '{}' foco)"
igual "foco true do projeto vale" "true projeto" "$(chave16 '{"foco":true}' foco)"
foco20() { # config_projeto_json -> focoLigado()
  printf '%s' "$1" > "$SBP/proj/.rainforest/config.json"
  RFM_ROOT="$SB/lar/.rainforest" node -e '
    const [src, proj] = process.argv.slice(1);
    process.stdout.write(String(require(src + "/hooks/lib/config.cjs").focoLigado({ projeto: proj })));
  ' "$SRC_WIN" "$PROJ" 2>&1
}
igual "focoLigado sem chave e false" "false" "$(foco20 '{}')"
igual "focoLigado com foco true e true" "true" "$(foco20 '{"foco":true}')"
igual "focoLigado com json quebrado e false" "false" "$(foco20 '{quebrado')"
rm -f "$SBP/proj/.rainforest/config.json" "$SBP/lar/.rainforest/config.json"
echo
echo "== #608 D3: tipo 'padroes' (saude-ignorar-config-dirs) =="
padroes() { # json_do_valor -> validarTipo(valor, 'padroes')
  node -e '
    const { validarTipo } = require(process.argv[1] + "/hooks/lib/config.cjs");
    process.stdout.write(String(validarTipo(JSON.parse(process.argv[2]), "padroes")));
  ' "$SRC_WIN" "$1" 2>&1
}
igual "padroes: [\"*bench*\"] e valido"  "true"  "$(padroes '["*bench*"]')"
igual "padroes: [] e valido"             "true"  "$(padroes '[]')"
igual "padroes: null e valido"           "true"  "$(padroes 'null')"
igual "padroes: [\"\"] e invalido"       "false" "$(padroes '[""]')"
igual "padroes: \"x\" e invalido"        "false" "$(padroes '"x"')"
igual "padroes: [1] e invalido"          "false" "$(padroes '[1]')"
echo
echo "== resultado: $ok ok, $falhou falha(s) =="
[ "$falhou" = 0 ]
