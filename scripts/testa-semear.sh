#!/bin/bash
# Bateria do scripts/semear.cjs — o coletor que alimenta a skill `semear`.
#
# O que precisa provar, nesta ordem de importancia:
#   1. que ele ACHA as observacoes do projeto mesmo com o campo `projeto` escrito
#      de varios jeitos. E o caso real: 20 valores distintos para ~6 projetos, com
#      `rainforest-mind` escrito de quatro formas e caminho do Windows dentro de
#      algumas. Comparacao por igualdade perderia dois tercos do historico — e o
#      material perdido some em silencio, que e a pior forma de perder;
#   2. que ele NAO traz ideia de outro projeto. Propor com evidencia alheia e pior
#      que nao propor: a proposta parece fundamentada e nao esta;
#   3. que ideia ABERTA aparece separada, para a skill nao repropor o que ja foi
#      proposto e ninguem executou;
#   4. que sem pasta de dados ele AVISA, em vez de devolver vazio como se o
#      historico nao existisse.
#
# A ultima secao e MUTACAO: troca a comparacao por igualdade estrita e exige que o
# item 1 pare de pegar.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC_WIN="$(cygpath -m "$SRC" 2>/dev/null || printf '%s' "$SRC")"
SBP="$(mktemp -d)"
SB="$(cygpath -m "$SBP" 2>/dev/null || printf '%s' "$SBP")"
trap 'rm -rf "$SBP"' EXIT
echo "(caixa de areia: $SB)"

ok=0; falhou=0
tem()     { if echo "$2" | grep -qF "$3"; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1 (esperava achar '$3')"; fi; }
nao_tem() { if echo "$2" | grep -qF "$3"; then falhou=$((falhou+1)); echo "  FALHA $1 (achou '$3')"; else ok=$((ok+1)); echo "  ok   $1"; fi; }

# Dados de mentira, com o campo `projeto` escrito dos quatro jeitos que existem
# no arquivo real — e um registro de OUTRO projeto, que nao pode vazar.
mkdir -p "$SBP/dados" "$SBP/proj/relatorios"
cat > "$SBP/dados/ideias.jsonl" <<'EOF'
{"id":"obs-nome-limpo","titulo":"OBS-LIMPO","tipo":"observacao","status":"plantada","projeto":"meu-projeto","descricao":"d","contexto":"c","ao_colher":"a","gancho":"g","plantada_em":"2026-08-01"}
{"id":"obs-com-caminho","titulo":"OBS-CAMINHO","tipo":"observacao","status":"colhida","projeto":"meu-projeto (C:\\Projetos\\meu-projeto)","descricao":"d","contexto":"c","ao_colher":"a","gancho":"g","plantada_em":"2026-08-01"}
{"id":"ideia-aberta","titulo":"IDEIA-ABERTA","status":"plantada","projeto":"meu-projeto","descricao":"d","contexto":"c","ao_colher":"a","gancho":"g","plantada_em":"2026-08-01"}
{"id":"ideia-colhida","titulo":"IDEIA-FECHADA","status":"colhida","projeto":"meu-projeto","descricao":"d","contexto":"c","ao_colher":"a","gancho":"g","plantada_em":"2026-08-01"}
{"id":"de-outro-projeto","titulo":"NAO-PODE-VAZAR","tipo":"observacao","status":"plantada","projeto":"outro-projeto-qualquer","descricao":"d","contexto":"c","ao_colher":"a","gancho":"g","plantada_em":"2026-08-01"}
EOF
printf '# INCIDENTE DE TESTE\n\ncorpo\n' > "$SBP/proj/relatorios/2026-08-01-incidente.md"

roda() { ( cd "$SBP/proj" && RFM_ROOT="$SB/dados" CLAUDE_PROJECT_DIR="$SB/proj" \
  node "$SRC/scripts/semear.cjs" --projeto meu-projeto 2>&1 ); }
S="$(roda)"

echo
echo "== 1. acha o historico mesmo com o campo projeto escrito de varios jeitos =="
tem "acha a observacao com nome limpo"        "$S" "OBS-LIMPO"
tem "acha a observacao com caminho no campo"  "$S" "OBS-CAMINHO"
tem "conta as duas, do total de 3 no acervo"  "$S" "OBSERVACOES (2 de 3)"

echo
echo "== 2. nao traz evidencia de outro projeto =="
nao_tem "registro de outro projeto fica fora" "$S" "NAO-PODE-VAZAR"

echo
echo "== 3. ideia aberta vem separada, e a fechada nao entra =="
tem     "ideia aberta aparece"        "$S" "IDEIA-ABERTA"
nao_tem "ideia ja colhida nao aparece" "$S" "IDEIA-FECHADA"
# Observacao NAO pode aparecer duas vezes: ela ja tem bloco proprio, e repetir
# infla a lista de "nao reproponha" com coisa que nao e proposta.
tem     "abertas conta so a ideia, nao a observacao" "$S" "IDEIAS ABERTAS (1 de 1)"

echo
echo "== 4. relatorio do projeto entra =="
tem "relatorio do projeto aparece" "$S" "INCIDENTE DE TESTE"

echo
echo "== 5. sem pasta de dados, AVISA em vez de devolver vazio =="
# Dois vazios diferentes, e os avisos precisam ser diferentes tambem: raiz
# DECLARADA que nao existe e erro de configuracao dele; cadeia que nao resolve
# nada e usuario novo sem setup. Um aviso so para os dois mandaria metade das
# pessoas para o comando errado.
DECL="$( cd "$SBP/proj" && RFM_ROOT="$SB/nao-existe" CLAUDE_PROJECT_DIR="$SB/proj" \
  node "$SRC/scripts/semear.cjs" --projeto meu-projeto 2>&1 )"
tem "raiz declarada e inexistente: diz qual arquivo faltou" "$DECL" "nao consegui ler"
SEM="$( cd "$SBP/proj" && env -u RFM_ROOT HOME="$SBP/lar-vazio" USERPROFILE="$SB/lar-vazio" \
  CLAUDE_PROJECT_DIR="$SB/proj" node "$SRC/scripts/semear.cjs" --projeto meu-projeto 2>&1 )"
tem "sem raiz nenhuma: manda rodar o setup" "$SEM" "sem pasta de dados"
tem "e nomeia o comando exato"              "$SEM" "setup.cjs --criar"

echo
echo "== 6. MUTACAO — comparar por igualdade estrita perde o historico =="
mkdir -p "$SBP/mut/scripts" "$SBP/mut/hooks/lib" && cp "$SRC/hooks/lib/resolver-executavel.cjs" "$SRC/hooks/lib/pastas-docs.cjs" "$SRC/hooks/lib/config.cjs" "$SRC/hooks/lib/raiz.cjs" "$SBP/mut/hooks/lib/"   # o mutante faz require do resolvedor (Issue #392)
cp "$SRC/scripts/semear.cjs" "$SBP/mut/scripts/semear-mutante.cjs"
node - "$SBP/mut/scripts/semear-mutante.cjs" <<'JS'
const fs = require("fs");
const alvo = process.argv[2];
const antes = fs.readFileSync(alvo, "utf8");
const de = "  return a.includes(b) || b.includes(a.split('-c-')[0]);";
if (!antes.includes(de)) throw new Error("ancora do combina() sumiu");
fs.writeFileSync(alvo, antes.replace(de, "  return a === b; // MUTADO"), "utf8");
JS
MUT="$( cd "$SBP/proj" && RFM_ROOT="$SB/dados" CLAUDE_PROJECT_DIR="$SB/proj" \
  node "$SBP/mut/scripts/semear-mutante.cjs" --projeto meu-projeto 2>&1 )"
if echo "$MUT" | grep -qF "OBS-CAMINHO"; then
  falhou=$((falhou+1)); echo "  FALHA mutacao sem efeito — nao e o combina() que acha o historico"
else
  ok=$((ok+1)); echo "  ok   com igualdade estrita a observacao com caminho SOME (o combina e load-bearing)"
fi

echo
echo
echo "== 7. relatorio de OUTRO projeto nao vaza para este =="
# Defeito real, achado quando o usuario perguntou se o semear usa a arqueologia: o
# bloco de relatorios caia na pasta do PLUGIN quando o projeto nao tinha
# `relatorios/`. Um repo recem-instalado recebia os 14 incidentes do rainforest
# como se fossem a historia dele — e a regra que sustenta a skill e justamente
# "toda proposta cita o registro que a origina". Citar incidente alheio produz
# proposta que PARECE fundamentada sem estar, que e pior que nao propor.
SEM_REL="$( cd "$SBP" && CLAUDE_PROJECT_DIR="$SB" RFM_ROOT="$SB/dados"   node "$SRC/scripts/semear.cjs" --projeto meu-projeto 2>&1 )"
tem     "projeto sem relatorios: conta zero"        "$SEM_REL" "RELATORIOS (0)"
nao_tem "e nao traz os relatorios do plugin"        "$SEM_REL" "rainforest"

echo
echo "== 8. o mapa da arqueologia entra quando existe =="
# Semear le o HISTORICO; arqueologia le o TERRENO. Uma nao dispara a outra —
# arqueologia custa uma sessao e e escopada a uma demanda — mas mapa ja escrito
# e evidencia barata, e ignora-la seria desperdicar a unica fonte que existe em
# projeto sem historico nenhum.
mkdir -p "$SBP/proj/docs/rainforest/mapas"
printf '| fatia | profundidade | quando |
|---|---|---|
| faturamento | 2 | 2026-08-11 |
'   > "$SBP/proj/docs/rainforest/mapas/COBERTURA.md"
COM_MAPA="$(roda)"
tem "a fatia mapeada aparece no digest" "$COM_MAPA" "faturamento"
tem "sob o bloco de mapas"              "$COM_MAPA" "MAPAS DE LEGADO"

# Repo de cliente com o plugin protheus: o mapa mora em docs/legado (#412 D1).
rm -rf "$SBP/proj/docs/rainforest/mapas"
mkdir -p "$SBP/proj/docs/legado"
printf '# Cobertura de arqueologia\n\n| Fatia | Fontes cobertos | Demanda | Data |\n|---|---|---|---|\n| expedicao-legada | A.prw | d1 | 2026-01-01 |\n' > "$SBP/proj/docs/legado/COBERTURA.md"
COM_LEGADO="$(roda)"
tem "mapa de docs/legado: a fatia aparece" "$COM_LEGADO" "expedicao-legada"
rm -rf "$SBP/proj/docs/legado"

echo
echo "== 9. sem historico NENHUM, diz o que fazer em vez de devolver vazio =="
# E o caso de quem acabou de instalar, nao uma anomalia. Tres blocos vazios e
# honesto e inutil: o primeiro uso ensinaria que a skill nao serve.
NOVO="$( cd "$SBP" && CLAUDE_PROJECT_DIR="$SB/proj-virgem" RFM_ROOT="$SB/dados"   node "$SRC/scripts/semear.cjs" --projeto nunca-usado 2>&1 )"
tem "diz que nao ha historico"          "$NOVO" "SEM HISTORICO"
tem "aponta a arqueologia como a outra fonte" "$NOVO" "Skill(arqueologia)"
tem "e o recomendador oficial para stack"     "$NOVO" "claude-automation-recommender"

# Setup comum das secoes 10-12: um vocabulario (projetos.json) de verdade. Ate
# aqui as secoes rodaram sem `projetos.json` (raiz so tem ideias.jsonl) porque
# essa e' a condicao que faz a secao 9 (projeto novo) funcionar sem recusar. Os
# tres defeitos abaixo (obs `semear-deriva-projeto-do-cwd-e-quebra-em-worktree`,
# 2026-08-21) so aparecem quando ha vocabulario para consultar.
mkdir -p "$SBP/dados-vocab" "$SBP/gitrepo-principal"
cp "$SBP/dados/ideias.jsonl" "$SBP/dados-vocab/ideias.jsonl"
( cd "$SBP/gitrepo-principal" && git init -q && git config user.email t@t \
  && git config user.name t && git commit -q --allow-empty -m init )
GITREPO_WIN="$(cygpath -m "$SBP/gitrepo-principal" 2>/dev/null || printf '%s' "$SBP/gitrepo-principal")"
cat > "$SBP/dados-vocab/projetos.json" <<EOF
{
  "meu-projeto": { "caminho": null, "apelidos": [] },
  "outro-projeto-qualquer": { "caminho": null, "apelidos": [] },
  "projeto-do-repo": { "caminho": "$GITREPO_WIN", "apelidos": [] }
}
EOF

echo
echo "== 10. slug POSICIONAL tem o mesmo efeito que --projeto =="
# O skills/semear/SKILL.md documenta no argument-hint '[vazio olha o projeto atual; ou o slug de
# outro]' — o argumento posicional, sem flag. Antes do conserto ele nao tinha
# efeito nenhum (defeito 'a' da obs de 2026-08-21).
POSICIONAL="$( cd "$SBP/proj" && RFM_ROOT="$SB/dados-vocab" CLAUDE_PROJECT_DIR="$SB/proj-generico-sem-registro" \
  node "$SRC/scripts/semear.cjs" meu-projeto 2>&1 )"
COM_FLAG="$( cd "$SBP/proj" && RFM_ROOT="$SB/dados-vocab" CLAUDE_PROJECT_DIR="$SB/proj-generico-sem-registro" \
  node "$SRC/scripts/semear.cjs" --projeto meu-projeto 2>&1 )"
tem "posicional acha a observacao"        "$POSICIONAL" "OBS-LIMPO"
tem "posicional conta igual ao --projeto" "$POSICIONAL" "OBSERVACOES (2 de 3)"
if [ "$POSICIONAL" = "$COM_FLAG" ]; then
  ok=$((ok+1)); echo "  ok   posicional e --projeto produzem a MESMA saida"
else
  falhou=$((falhou+1)); echo "  FALHA posicional e --projeto divergem"
fi

echo
echo "== 11. slug explicito fora do projetos.json RECUSA, nao devolve vazio =="
# Vazio com exit 0 parece resposta legitima sem ser (defeito 'c' da mesma obs).
# Slug explicito que ninguem registrou tem que parar o script, nao devolver
# tres blocos (0).
FANTASMA_OUT="$( cd "$SBP/proj" && RFM_ROOT="$SB/dados-vocab" CLAUDE_PROJECT_DIR="$SB/proj-generico-sem-registro" \
  node "$SRC/scripts/semear.cjs" projeto-fantasma-inexistente 2>&1 )"
FANTASMA_EXIT=$?
tem     "recusa avisa RECUSADO"                    "$FANTASMA_OUT" "RECUSADO"
tem     "recusa cita o slug pedido"                "$FANTASMA_OUT" "projeto-fantasma-inexistente"
nao_tem "recusa nao imprime bloco de acervo vazio" "$FANTASMA_OUT" "OBSERVACOES"
if [ "$FANTASMA_EXIT" != 0 ]; then
  ok=$((ok+1)); echo "  ok   exit != 0 na recusa (exit=$FANTASMA_EXIT)"
else
  falhou=$((falhou+1)); echo "  FALHA exit 0 na recusa (deveria ser != 0)"
fi

echo
echo "== 12. worktree linkado resolve pelo repositorio PRINCIPAL, nao pelo nome do worktree =="
# O defeito real: cwd num worktree linkado (`.claude/worktrees/regua`) fazia o
# basename virar 'regua', que nao e' slug de projeto nenhum. O worktree tem o
# MESMO `git rev-parse --git-common-dir` do repositorio principal — e' por ai
# que se resolve (defeito 'b' da mesma obs).
git -C "$SBP/gitrepo-principal" worktree add --detach -q "$SBP/worktrees/nome-que-nao-e-o-slug" \
  || git -C "$SBP/gitrepo-principal" worktree add --detach "$SBP/worktrees/nome-que-nao-e-o-slug"
WORKTREE_OUT="$( cd "$SBP/worktrees/nome-que-nao-e-o-slug" && RFM_ROOT="$SB/dados-vocab" \
  node "$SRC/scripts/semear.cjs" 2>&1 )"
tem     "resolve para o slug do repositorio, nao para o nome do worktree" \
  "$WORKTREE_OUT" "projeto: projeto-do-repo"
nao_tem "nao fica preso no basename do worktree (o defeito original)" \
  "$WORKTREE_OUT" "projeto: nome-que-nao-e-o-slug"

echo
echo "== 13. caminho registrado em forma CURTA (alias 8.3 do Windows) ainda casa com o real =="
# Achado na CI (windows-latest): o TEMP do runner vem como
# `<home>\RUNNER~1\...`, forma curta 8.3. `path.resolve()` NUNCA expande
# esse alias — e' string pura, nunca toca o disco — mas o
# `git rev-parse --git-common-dir` expande, porque resolve pelo filesystem de
# verdade. O caminho registrado no projetos.json pode chegar em QUALQUER uma
# das duas formas; a comparacao (`caminhoCanonico`, via
# `fs.realpathSync.native`) tem que ser imune a isso.
LONGO_POSIX="$SBP/um-nome-de-diretorio-comprido-o-bastante-pra-ganhar-alias-83"
mkdir -p "$LONGO_POSIX"
LONGO_WIN="$(cygpath -w "$LONGO_POSIX")"
CURTO_WIN="$(powershell.exe -NoProfile -Command "(New-Object -ComObject Scripting.FileSystemObject).GetFolder('$LONGO_WIN').ShortPath" | tr -d '\r')"
if [ "$CURTO_WIN" = "$LONGO_WIN" ]; then
  echo "  (pulado: este disco nao gera alias 8.3 para este caminho — nada a provar aqui)"
else
  ( cd "$LONGO_POSIX" && git init -q && git config user.email t@t && git config user.name t \
    && git commit -q --allow-empty -m init )
  git -C "$LONGO_POSIX" worktree add --detach -q "$SBP/worktree-do-alias-83"
  mkdir -p "$SBP/dados-83"
  printf '' > "$SBP/dados-83/ideias.jsonl"
  CURTO_M="$(cygpath -m "$CURTO_WIN")"
  cat > "$SBP/dados-83/projetos.json" <<EOF
{ "projeto-do-alias-83": { "caminho": "$CURTO_M", "apelidos": [] } }
EOF
  ALIAS_OUT="$( cd "$SBP/worktree-do-alias-83" && RFM_ROOT="$SB/dados-83" node "$SRC/scripts/semear.cjs" 2>&1 )"
  tem "resolve o slug mesmo com o caminho registrado na forma curta 8.3" \
    "$ALIAS_OUT" "projeto: projeto-do-alias-83"

  echo
  echo "== 13b. MUTACAO — trocar caminhoCanonico por path.resolve puro perde o alias 8.3 =="
  cp "$SRC/scripts/semear.cjs" "$SBP/mut/scripts/semear-mutante-83.cjs"
  node - "$SBP/mut/scripts/semear-mutante-83.cjs" <<'JS'
const fs = require("fs");
const alvo = process.argv[2];
const antes = fs.readFileSync(alvo, "utf8");
const de = "    return fs.realpathSync.native(p).toLowerCase();";
if (!antes.includes(de)) throw new Error("ancora do caminhoCanonico sumiu");
fs.writeFileSync(alvo, antes.replace(de, "    return path.resolve(p).toLowerCase(); // MUTADO"), "utf8");
JS
  MUT83="$( cd "$SBP/worktree-do-alias-83" && RFM_ROOT="$SB/dados-83" node "$SBP/mut/scripts/semear-mutante-83.cjs" 2>&1 )"
  if echo "$MUT83" | grep -qF "projeto: projeto-do-alias-83"; then
    falhou=$((falhou+1)); echo "  FALHA mutacao sem efeito — nao e' o realpathSync.native que resolve o alias 8.3"
  else
    ok=$((ok+1)); echo "  ok   sem o realpathSync.native, o alias 8.3 volta a NAO casar (o conserto e' load-bearing)"
  fi
fi

echo
echo "== 14. lista os transcripts do projeto, com chamadas e erros, e so os dele =="
# A fonte que veio do `retro` (mattpocock/skills v1.3): o transcript e o que
# ACONTECEU, nao o que alguem notou. Pasta do Claude Code = cwd com todo nao
# alfanumerico virando hifen; sessao de worktree ganha `<slug>--claude-worktrees-*`.
# A pasta `<slug>-vizinho` existe de verdade no disco dele (projeto cujo nome
# comeca igual) e NAO pode entrar.
SLUG14="$(node -e 'process.stdout.write(process.argv[1].replace(/[^a-zA-Z0-9]/g,"-"))' "$SB/proj")"
mkdir -p "$SBP/cfg/projects/$SLUG14" "$SBP/cfg/projects/$SLUG14--claude-worktrees-agente" "$SBP/cfg/projects/$SLUG14-vizinho"
cat > "$SBP/cfg/projects/$SLUG14/sessao-principal.jsonl" <<'J'
{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"a","is_error":false,"content":"ok"}]}}
{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"b","is_error":true,"content":"falhou"}]}}
{"type":"assistant","message":{"content":[{"type":"text","text":"tool_result citado em prosa nao conta"}]}}
linha que nao e json e menciona tool_result
J
printf '%s\n' '{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"c","content":"ok"}]}}' \
  > "$SBP/cfg/projects/$SLUG14--claude-worktrees-agente/sessao-do-agente.jsonl"
printf '%s\n' '{"type":"user","message":{"content":"x"}}' > "$SBP/cfg/projects/$SLUG14-vizinho/sessao-alheia.jsonl"
roda14() { ( cd "$SBP/proj" && RFM_ROOT="$SB/dados" CLAUDE_PROJECT_DIR="$SB/proj" CLAUDE_CONFIG_DIR="$SB/cfg" \
  node "$1" 2>&1 ); }
S14="$(roda14 "$SRC/scripts/semear.cjs")"
tem     "bloco de sessoes aparece, 2 de 2"            "$S14" "SESSOES RECENTES (2 de 2)"
tem     "a sessao principal entra"                    "$S14" "sessao-principal.jsonl"
tem     "a sessao do worktree (subagente) entra"      "$S14" "sessao-do-agente.jsonl"
tem     "conta so tool_result de verdade, e o erro"   "$S14" "2 chamadas, 1 com erro"
nao_tem "a pasta vizinha de prefixo igual fica fora"  "$S14" "sessao-alheia.jsonl"

echo
echo "== 14b. MUTACAO — casar a pasta so pelo prefixo deixa o vizinho entrar =="
cp "$SRC/scripts/semear.cjs" "$SBP/mut/scripts/semear-mutante-14.cjs"
node - "$SBP/mut/scripts/semear-mutante-14.cjs" <<'JS'
const fs = require("fs");
const alvo = process.argv[2];
const antes = fs.readFileSync(alvo, "utf8");
const de = "return l === slug || l.startsWith(`${slug}--claude-worktrees-`);";
if (!antes.includes(de)) throw new Error("ancora do filtro de pastas sumiu");
fs.writeFileSync(alvo, antes.split(de).join("return l.startsWith(slug); // MUTADO"), "utf8");
JS
# Prova de que a mutacao pousou antes de confiar no vermelho (diagnosing-bugs, #955).
if cmp -s "$SRC/scripts/semear.cjs" "$SBP/mut/scripts/semear-mutante-14.cjs"; then
  falhou=$((falhou+1)); echo "  FALHA mutacao NAO aplicada — o mutante e identico ao original"
else
  MUT14="$(roda14 "$SBP/mut/scripts/semear-mutante-14.cjs")"
  if echo "$MUT14" | grep -qF "sessao-alheia.jsonl"; then
    ok=$((ok+1)); echo "  ok   com prefixo puro o vizinho ENTRA (o sufixo --claude-worktrees- e load-bearing)"
  else
    falhou=$((falhou+1)); echo "  FALHA mutacao sem efeito — nao e o filtro de pastas que barra o vizinho"
  fi
fi

echo
echo "== 15. repo com varios plugins: slug aninhado na pasta do repo entra (Issue #797) =="
# Um repositorio que hospeda varios plugins tem um slug por plugin. A observacao
# de cada plugin grava o slug dele, e o filtro por igualdade a deixava de fora em
# silencio (14 de 29 no caso real). O vizinho com nome de prefixo igual
# (repo15-x) nao pode entrar, e o slug sem caminho vira aviso, nao contagem.
mkdir -p "$SBP/d15" "$SBP/repo15/plugins/filho" "$SBP/repo15-x" "$SBP/repo15/plugins/sem-pasta-15" "$SBP/repo15/interno/.git"
( cd "$SBP/repo15" && git init -q && git config user.email t@t \
  && git config user.name t && git commit -q --allow-empty -m init )
R15="$(cygpath -m "$SBP/repo15" 2>/dev/null || printf '%s' "$SBP/repo15")"
cat > "$SBP/d15/ideias.jsonl" <<'EOF'
{"id":"obs-pai","titulo":"OBS-PAI-15","tipo":"observacao","status":"plantada","projeto":"repo15","descricao":"d","contexto":"c","ao_colher":"a","gancho":"g","plantada_em":"2026-12-01"}
{"id":"obs-filho","titulo":"OBS-FILHO-15","tipo":"observacao","status":"plantada","projeto":"plugin-filho","descricao":"d","contexto":"c","ao_colher":"a","gancho":"g","plantada_em":"2026-12-01"}
{"id":"ideia-filho","titulo":"IDEIA-FILHO-15","status":"plantada","projeto":"plugin-filho","descricao":"d","contexto":"c","ao_colher":"a","gancho":"g","plantada_em":"2026-12-01"}
{"id":"obs-vizinho","titulo":"OBS-VIZINHO-15","tipo":"observacao","status":"plantada","projeto":"vizinho-15","descricao":"d","contexto":"c","ao_colher":"a","gancho":"g","plantada_em":"2026-12-01"}
{"id":"obs-solta-15","titulo":"OBS-SOLTA-15","tipo":"observacao","status":"plantada","projeto":"solta","descricao":"d","contexto":"c","ao_colher":"a","gancho":"g","plantada_em":"2026-12-01"}
{"id":"obs-fora-15","titulo":"OBS-FORA-15","tipo":"observacao","status":"plantada","projeto":"fora-15","descricao":"d","contexto":"c","ao_colher":"a","gancho":"g","plantada_em":"2026-12-01"}
{"id":"obs-interno-15","titulo":"OBS-INTERNO-15","tipo":"observacao","status":"plantada","projeto":"repo-interno-15","descricao":"d","contexto":"c","ao_colher":"a","gancho":"g","plantada_em":"2026-12-01"}
{"id":"obs-sem-pasta","titulo":"OBS-SEM-PASTA-15","tipo":"observacao","status":"plantada","projeto":"sem-pasta-15","descricao":"d","contexto":"c","ao_colher":"a","gancho":"g","plantada_em":"2026-12-01"}
EOF
cat > "$SBP/d15/projetos.json" <<EOF
{
  "repo15": { "caminho": "$R15", "apelidos": [] },
  "plugin-filho": { "caminho": "$R15/plugins/filho", "apelidos": [] },
  "vizinho-15": { "caminho": "$(cygpath -m "$SBP/repo15-x" 2>/dev/null || printf '%s' "$SBP/repo15-x")", "apelidos": [] },
  "sem-pasta-15": { "caminho": null, "apelidos": [] },
  "fora-15": { "caminho": null, "apelidos": [] },
  "repo-interno-15": { "caminho": "$R15/interno", "apelidos": [] },
  "quebrado-15": { "caminho": 123, "apelidos": [] },
  "solta": { "caminho": null, "apelidos": [] }
}
EOF
roda15() { ( cd "$SBP/repo15" && RFM_ROOT="$SB/d15" CLAUDE_PROJECT_DIR="$R15" node "$1" 2>&1 ); }
S15="$(roda15 "$SRC/scripts/semear.cjs")"
tem     "a observacao do repo entra"                 "$S15" "OBS-PAI-15"
tem     "a observacao do plugin aninhado entra"      "$S15" "OBS-FILHO-15"
tem     "com o rotulo do sub-projeto"                "$S15" "obs-filho  (sub-projeto: plugin-filho)"
tem     "a ideia aberta do plugin aninhado entra"    "$S15" "IDEIA-FILHO-15"
tem     "conta as duas, do total de 7"               "$S15" "OBSERVACOES (2 de 7)"
tem     "o cabecalho nomeia o sub-projeto"           "$S15" "inclui os sub-projetos com pasta dentro deste: plugin-filho"
nao_tem "o vizinho de prefixo igual fica fora"       "$S15" "OBS-VIZINHO-15"
nao_tem "o slug sem caminho nao entra na lista"      "$S15" "OBS-SEM-PASTA-15"
tem     "slug sem caminho com pasta aqui vira aviso" "$S15" "sem-pasta-15 tem 1 observacao(oes)"
tem     "o aviso traz o registro pronto"             "$S15" "projetos --registrar sem-pasta-15 --caminho \"$R15/plugins/sem-pasta-15\""
nao_tem "slug sem caminho e sem pasta aqui nao avisa" "$S15" "fora-15"
nao_tem "pasta com .git proprio e outro repo"        "$S15" "OBS-INTERNO-15"
nao_tem "caminho que nao e texto nao derruba"        "$S15" "TypeError"
nao_tem "o vizinho com caminho nao vira aviso"       "$S15" "vizinho-15 tem"
nao_tem "solta nao vira aviso (nao mora em repo)"    "$S15" "solta (1)"
EXP15="$( cd "$SBP/proj" && RFM_ROOT="$SB/d15" CLAUDE_PROJECT_DIR="$SB/proj" node "$SRC/scripts/semear.cjs" --projeto repo15 2>&1 )"
tem     "pedido explicito de outro cwd tambem inclui o aninhado" "$EXP15" "OBS-FILHO-15"
NUL15="$( cd "$SBP/repo15" && RFM_ROOT="$SB/d15" CLAUDE_PROJECT_DIR="$R15" node "$SRC/scripts/semear.cjs" --projeto fora-15 2>&1 )"
tem     "explicito de slug sem caminho acha o dele"          "$NUL15" "OBS-FORA-15"
nao_tem "e nao puxa os aninhados do cwd"                     "$NUL15" "OBS-FILHO-15"
mkdir -p "$SBP/d15b"
cp "$SBP/d15/ideias.jsonl" "$SBP/d15b/"
node -e 'const fs=require("fs");const m=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));m.repo15.caminho+="/";fs.writeFileSync(process.argv[2],JSON.stringify(m))' "$SBP/d15/projetos.json" "$SBP/d15b/projetos.json"
BAR15="$( cd "$SBP/repo15" && RFM_ROOT="$SB/d15b" CLAUDE_PROJECT_DIR="$R15" node "$SRC/scripts/semear.cjs" 2>&1 )"
tem     "repo registrado com barra no fim acha o aninhado"   "$BAR15" "OBS-FILHO-15"
mkdir -p "$SBP/d15c"
cp "$SBP/d15/ideias.jsonl" "$SBP/d15c/"
node -e 'const fs=require("fs");const m=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));delete m.repo15;fs.writeFileSync(process.argv[2],JSON.stringify(m))' "$SBP/d15/projetos.json" "$SBP/d15c/projetos.json"
NREG15="$( cd "$SBP/repo15" && RFM_ROOT="$SB/d15c" CLAUDE_PROJECT_DIR="$R15" node "$SRC/scripts/semear.cjs" 2>&1 )"
tem     "repo nao registrado ainda acha o aninhado"          "$NREG15" "OBS-FILHO-15"

echo
echo "== 15b. MUTACAO — sem o aninhado no filtro, o plugin some =="
mkdir -p "$SBP/mut15/scripts"
cp "$SRC/scripts/"*.cjs "$SBP/mut15/scripts/" 2>/dev/null
cp -r "$SRC/scripts/lib" "$SBP/mut15/scripts/" 2>/dev/null
mkdir -p "$SBP/mut15/hooks" && cp -r "$SRC/hooks/lib" "$SBP/mut15/hooks/"
node - "$SBP/mut15/scripts/semear.cjs" <<'JS'
const fs = require("fs");
const alvo = process.argv[2];
const antes = fs.readFileSync(alvo, "utf8");
const de = "o.projeto === slug || combina(o.projeto, slug) || aninhados.has(o.projeto)";
if (!antes.includes(de)) throw new Error("ancora do filtro sumiu");
fs.writeFileSync(alvo, antes.split(de).join("o.projeto === slug || combina(o.projeto, slug) /* MUTADO */"), "utf8");
JS
if cmp -s "$SRC/scripts/semear.cjs" "$SBP/mut15/scripts/semear.cjs"; then
  falhou=$((falhou+1)); echo "  FALHA mutacao NAO aplicada"
else
  M15="$(roda15 "$SBP/mut15/scripts/semear.cjs")"
  if echo "$M15" | grep -qF "OBS-PAI-15" && ! echo "$M15" | grep -qF "OBS-FILHO-15"; then
    ok=$((ok+1)); echo "  ok   sem o aninhado o plugin SOME e o repo continua (o filtro novo e load-bearing)"
  else
    falhou=$((falhou+1)); echo "  FALHA mutacao sem o efeito esperado"
  fi
fi

echo
echo "== 15c. MUTACAO — prefixo sem separador deixa o vizinho entrar =="
cp "$SRC/scripts/semear.cjs" "$SBP/mut15/scripts/semear.cjs"
node - "$SBP/mut15/scripts/semear.cjs" <<'JS'
const fs = require("fs");
const alvo = process.argv[2];
const antes = fs.readFileSync(alvo, "utf8");
const de = "if (!(c.startsWith(raiz + '\\\\') || c.startsWith(raiz + '/'))) continue;";
if (!antes.includes(de)) throw new Error("ancora do prefixo sumiu");
fs.writeFileSync(alvo, antes.split(de).join("if (!c.startsWith(raiz)) continue; // MUTADO"), "utf8");
JS
if cmp -s "$SRC/scripts/semear.cjs" "$SBP/mut15/scripts/semear.cjs"; then
  falhou=$((falhou+1)); echo "  FALHA mutacao NAO aplicada"
else
  M15C="$(roda15 "$SBP/mut15/scripts/semear.cjs")"
  if echo "$M15C" | grep -qF "OBS-VIZINHO-15"; then
    ok=$((ok+1)); echo "  ok   sem o separador o vizinho ENTRA (o separador e load-bearing)"
  else
    falhou=$((falhou+1)); echo "  FALHA mutacao sem efeito — o vizinho continua fora"
  fi
fi

echo "== resultado: $ok ok, $falhou falha(s) =="
[ "$falhou" = 0 ]
