#!/bin/bash
# Bateria do `scripts/conferir-categoria.cjs` — a trava que exige a marca
# `@categoria` (guia | sensor | dado) em toda peça de harness do plugin.
#
# O QUE PRECISA PROVAR:
#   1. o repositorio real, na base desta tarefa, passa limpo (exit 0), com as
#      43 pecas (21 hooks + 14 conferidores, este incluso + 8 vigias) e a
#      distribuicao 15 guia / 25 sensor / 3 dado. 43 e 15 guia desde
#      2026-09-16: entrou hooks/memoria-manutencao-session-start.cjs, um hook
#      de SessionStart puro (sem outro evento) — pela regra de classificacao
#      do proprio conferir-categoria.cjs (evento, nunca o que a peca
#      inspeciona), SessionStart e guia, nao sensor. A marca do arquivo tinha
#      vindo "sensor" por engano; o conserto foi a marca, nao o numero.
#      45 e 27 sensor desde 2026-09-23: entrou hooks/veredito-revisor.cjs, hook
#      de SubagentStop (contrato de veredito) — evento de fim de agente, sensor.
#      46 e 16 guia desde 2026-09-26: entrou hooks/gate-busca-raiz.cjs, hook
#      de PreToolUse (nega find na raiz dentro de subagente) — antes da acao, guia.
#      47 e 17 guia desde 2026-09-27: entrou hooks/gate-bateria-sem-timeout.cjs,
#      hook de PreToolUse (nega bateria sem timeout em subagente) — guia.
#      48 e 18 guia desde 2026-09-28: entrou hooks/gate-subagente-sem-gh.cjs,
#      hook de PreToolUse (nega `gh` de escrita em subagente) — guia.
#      50 e 29 sensor desde 2026-09-30: entraram hooks/gate-turno-prometido.cjs
#      (Stop) e scripts/conferir-prova.cjs (prova do plano na base) — sensores.
#      53 e 21 guia desde 2026-10-06: entraram hooks/gate-subagente-sem-instalar.cjs,
#      hooks/aviso-fluxo.cjs e hooks/idioma-session-start.cjs — os tres agem antes
#      do ato (negam ou injetam contexto), guia.
#      56 e 30 sensor desde 2026-10-08: entrou scripts/conferir-glossario.cjs —
#      CLI sob demanda (todo conferir-*.cjs é sensor), sensor.
#      55 e 23 guia desde 2026-10-08: entraram hooks/memoria-assunto-prompt.cjs
#      e hooks/memoria-assunto-agente.cjs — injetam memoria antes do ato, guia.
#      57 e 31 sensor desde 2026-10-08: entrou scripts/conferir-indice-referencias.cjs
#      (indice nas references longas, confere depois do ato) — sensor.
#      58 e 24 guia desde 2026-10-10: entrou hooks/gate-teto-despachos.cjs, hook
#      de PreToolUse (nega o despacho no teto do fluxo, antes do ato) — guia.
#      59 e 25 guia desde 2026-10-14: entrou hooks/gate-matar-por-nome.cjs, hook
#      de PreToolUse (nega matar processo por nome, antes do ato) — guia.
#      60 e 32 sensor desde 2026-10-18: entrou scripts/conferir-setup.cjs (CHAVES
#      contra a tabela do SKILL.md do setup, confere depois do ato) — sensor.
#      61 e 33 sensor desde 2026-10-21: entrou hooks/aviso-fluxo-shell.cjs, hook
#      de PostToolUse (avisa codigo sem fluxo depois do comando, #564) — sensor.
#      63 e 35 sensor desde 2026-10-24: entraram scripts/conferir-busca.cjs (bloco
#      busca: do plano, no marcar plano) e scripts/conferir-ancoras.cjs (ancoras
#      do mapa da arqueologia), os dois conferem depois do ato — sensor.
#      64 e 36 sensor desde 2026-10-25: entrou hooks/aviso-duplicata.cjs, hook
#      de PostToolUse (avisa definicao que ja existe em outro arquivo, depois da
#      edicao, D4 do lote 3) — sensor.
#      65 e 37 sensor desde 2026-10-25: entrou hooks/relato-executor.cjs, hook
#      de SubagentStop (devolve a vez ao executor sem a linha ENTREGA, depois do
#      relato, D4 do lote 6) — sensor.
#      66 e 38 sensor desde 2026-10-28: entrou hooks/gate-pergunta-memoria.cjs,
#      hook de Stop (barra a pergunta Q<n> depois do turno, D6 da colheita) — sensor.
#      67 e 39 sensor desde 2026-11-11: entrou scripts/conferir-caixas.cjs
#      (acusa bateria que copia script sem a lib que ele exige) — sensor.
#      68 e 26 guia desde 2026-11-12: entrou hooks/conta-aviso-sessao.cjs, hook
#      de SessionStart e UserPromptSubmit (injeta o problema de conta aberto antes do turno) — guia.
#      69 e 27 guia desde 2026-12-04: entrou hooks/gate-issue-no-pr.cjs, hook de
#      PreToolUse (nega Issue que cita codigo ja mudado na branch, antes do ato) — guia.
#      70 e 40 sensor desde 2026-12-04: entrou hooks/aviso-termo-recusado.cjs, hook
#      de Stop (avisa termo recusado depois do turno, D3) — sensor.
#      71 e 28 guia desde 2026-12-15: entrou hooks/forma-gates.cjs, hook de
#      SessionStart e SubagentStart (diz a forma aceita pelos gates antes do ato) — guia.
#      72 e 41 sensor desde 2026-12-21: entrou hooks/aviso-orquestrador.cjs, hook de PostToolBatch (avisa depois do lote de ferramentas, antes da proxima chamada) — sensor.
#      73 e 29 guia desde 2026-12-22: entrou hooks/gate-orquestrador.cjs, hook de PreToolUse (recusa uma vez, antes do ato) — guia.
#      74 e 30 guia desde 2026-12-22: entrou hooks/despachante.cjs, hook de PreToolUse que
#      roda os 17 gates de shell e escrita (antes do ato) — guia; os 17 gates saíram do
#      hooks.json e passam a vir de hooks/despachante-gates.json, e o total não os perde.
#      75 e 42 sensor desde 2026-12-23: entrou scripts/conferir-skill-de-app.cjs,
#      que confere a forma da skill de verificação de um projeto.
#   2. peca REAL copiada para arvore temporaria, com a linha de marca apagada,
#      reprova (exit 1) e NOMEIA o caminho na saida;
#   3. peca REAL copiada com valor de marca fora do vocabulario (nem guia, nem
#      sensor, nem dado) reprova (exit 1) e nomeia o caminho e o valor;
#   4. MUTACAO: desligar a checagem de vocabulario tem que derrubar a bateria
#      (roda no fonte de producao, exit vermelho, reverte).
#
# Uso: bash scripts/testa-conferir-categoria.sh

set -u
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$RAIZ/scripts/conferir-categoria.cjs"
[ -f "$SCRIPT" ] || { echo "FALHA: nao achei $SCRIPT"; exit 1; }

ok=0; falhou=0; pulado=0
SB_POSIX="$(mktemp -d)"
# Caminho NATIVO para o Node no Windows resolver (ver testa-conferir-duplicacao.sh).
SB="$(cygpath -m "$SB_POSIX" 2>/dev/null || printf '%s' "$SB_POSIX")"
trap 'rm -rf "$SB_POSIX"' EXIT

saiu() { if [ "$2" = "$3" ]; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1 (exit $2, esperava $3)"; fi; }
tem()  { if printf '%s' "$2" | grep -qF "$3"; then ok=$((ok+1)); echo "  ok   $1"; else falhou=$((falhou+1)); echo "  FALHA $1 (esperava '$3')"; fi; }

roda()   { node "$SCRIPT" "$@" 2>&1; }
codigo() { node "$SCRIPT" "$@" >/dev/null 2>&1; echo $?; }

# ---------------------------------------------------------------- helper
# Monta, em $1, uma copia da fatia da arvore que o conferidor varre: o
# manifesto de hooks, os .cjs que ele cita, todo scripts/conferir-*.cjs e todo
# vigias/*.md. Copiar so UM arquivo faria o conferidor acusar os outros 18~39
# como ausentes e confundiria qual caminho o caso esta testando.
montar_copia() {
  local destino="$1"
  mkdir -p "$destino/hooks" "$destino/scripts" "$destino/vigias"
  cp "$RAIZ/hooks/hooks.json" "$destino/hooks/hooks.json"
  cp "$RAIZ/hooks/despachante-gates.json" "$destino/hooks/despachante-gates.json"
  cp "$RAIZ"/hooks/*.cjs "$destino/hooks/" 2>/dev/null
  cp "$RAIZ"/scripts/conferir-*.cjs "$destino/scripts/" 2>/dev/null
  cp "$RAIZ/scripts/observar.cjs" "$destino/scripts/observar.cjs"
  cp "$RAIZ"/vigias/*.md "$destino/vigias/" 2>/dev/null
}

echo "== 1. repositorio real na base — exit 0, 75 pecas, distribuicao 30/42/3 =="
S1="$(roda --raiz "$RAIZ")"
saiu "repositorio real passa (exit 0)" "$(codigo --raiz "$RAIZ")" "0"
tem  "conta as 75 pecas"               "$S1" "Total de peças varridas: 75"
N_GUIA="$(printf '%s' "$S1" | grep -cF '>  guia')"
N_SENSOR="$(printf '%s' "$S1" | grep -cF '>  sensor')"
N_DADO="$(printf '%s' "$S1" | grep -cF '>  dado')"
if [ "$N_GUIA" = "30" ] && [ "$N_SENSOR" = "42" ] && [ "$N_DADO" = "3" ]; then
  ok=$((ok+1)); echo "  ok   distribuicao 30 guia / 42 sensor / 3 dado confere"
else
  falhou=$((falhou+1)); echo "  FALHA distribuicao: guia=$N_GUIA sensor=$N_SENSOR dado=$N_DADO (esperava 30/42/3)"
fi

echo
echo "== 2. peca REAL sem a linha de marca — reprova nomeando o caminho =="
C2="$SB/c2"
montar_copia "$C2"
# hooks/gate-worktree.cjs e um guia real do conjunto — apaga so a linha
# '// @categoria: guia' da copia, deixando o resto do arquivo intacto.
sed -i '/^\/\/ @categoria: guia$/d' "$C2/hooks/gate-worktree.cjs"
if grep -q '@categoria' "$C2/hooks/gate-worktree.cjs"; then
  falhou=$((falhou+1)); echo "  FALHA nao consegui apagar a linha de marca da copia"
else
  ok=$((ok+1)); echo "  ok   linha de marca apagada da copia (controle)"
fi
S2="$(roda --raiz "$C2")"
saiu "arvore com peca sem marca reprova (exit 1)" "$(codigo --raiz "$C2")" "1"
tem  "nomeia hooks/gate-worktree.cjs na saida"     "$S2" "hooks/gate-worktree.cjs"
tem  "diz que esta sem marca"                      "$S2" "sem marca"

echo
echo "== 3. peca REAL com valor fora do vocabulario — reprova nomeando caminho e valor =="
C3="$SB/c3"
montar_copia "$C3"
sed -i 's/^<!-- @categoria: sensor -->$/<!-- @categoria: talvez -->/' "$C3/vigias/sentinela-foco.md"
if grep -q '@categoria: talvez' "$C3/vigias/sentinela-foco.md"; then
  ok=$((ok+1)); echo "  ok   valor trocado para fora do vocabulario na copia (controle)"
else
  falhou=$((falhou+1)); echo "  FALHA nao consegui trocar o valor da marca na copia"
fi
S3="$(roda --raiz "$C3")"
saiu "arvore com valor fora do vocabulario reprova (exit 1)" "$(codigo --raiz "$C3")" "1"
tem  "nomeia vigias/sentinela-foco.md na saida"               "$S3" "vigias/sentinela-foco.md"
tem  "cita o valor invalido"                                  "$S3" "talvez"

echo
echo "== 4. MUTACAO: desligar a checagem de vocabulario tem que derrubar a bateria =="
# Controle: a copia 2 (sem marca) tem que continuar reprovando antes da mutacao.
saiu "controle: copia 2 ainda reprova antes da mutacao" "$(codigo --raiz "$C2")" "1"
cp "$SCRIPT" "$SB/original.cjs"
node -e "
  const fs = require('fs');
  const p = process.argv[1];
  const s = fs.readFileSync(p, 'utf8');
  const alvo = 'else status = { ok: true, categoria: valor };';
  if (!s.includes(alvo)) { console.error('MUTACAO NAO APLICADA'); process.exit(1); }
  // Mutacao: toda peca vira 'ok', mesmo sem marca ou com valor invalido —
  // desliga exatamente o que este script existe para travar.
  const mutado = s.replace(
    'let status;\n    if (erro) status = { ok: false, motivo: erro };\n    else if (!valor) status = { ok: false, motivo: \'sem marca @categoria\' };\n    else if (!CATEGORIAS_VALIDAS.has(valor)) status = { ok: false, motivo: \`valor fora do vocabulário: \"\${valor}\"\` };\n    else status = { ok: true, categoria: valor };',
    'let status = { ok: true, categoria: valor || \'(mutado)\' };'
  );
  if (mutado === s) { console.error('MUTACAO NAO APLICADA (bloco nao encontrado)'); process.exit(1); }
  fs.writeFileSync(p, mutado);
" "$SCRIPT"
if [ $? -ne 0 ]; then
  falhou=$((falhou+1)); echo "  FALHA nao consegui aplicar a mutacao"
else
  C4="$(codigo --raiz "$C2")"
  if [ "$C4" = "0" ]; then
    ok=$((ok+1)); echo "  ok   com a checagem sabotada, a copia sem marca passa (exit 0) — prova que a checagem era a trava"
  else
    falhou=$((falhou+1)); echo "  FALHA mutacao aplicada mas a copia ainda reprova (exit $C4) — a guarda nao mede o que devia"
  fi
fi
cp "$SB/original.cjs" "$SCRIPT"
saiu "restaurado, volta a reprovar a copia 2" "$(codigo --raiz "$C2")" "1"

echo
echo "== resultado: $ok ok, $falhou falha(s), $pulado pulado(s) =="
[ "$falhou" -eq 0 ] && [ "$pulado" -eq 0 ]
