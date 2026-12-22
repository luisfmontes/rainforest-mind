#!/bin/bash
# Teste do REGISTRO do hook titulo-sessao-end.cjs em hooks/hooks.json.
# Uso: bash hooks/testa-titulo-sessao-registro.sh
#
# O ponto da tarefa: titulo-sessao-end.cjs precisa ser esperado antes da
# sessao fechar (por isso e SINCRONO, sem "async": true) e precisa morar num
# grupo separado do heartbeat.cjs (donos diferentes: heartbeat apaga a
# entrada da sessao em sessoes.json e grava sem lock). Este teste le o
# hooks/hooks.json REAL do repositorio, nao uma copia de fixture: o ponto e
# conferir o arquivo que o Claude Code carrega.

set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOOKS_JSON="$SRC/hooks/hooks.json"

ok=0; falhou=0

echo
echo "=========================================="
echo "TESTE 1: entrada de titulo-sessao-end e sincrona"
echo "=========================================="
RES1=$(node -e '
  const h = require(process.argv[1]).hooks.SessionEnd;
  const e = h.flatMap(g => g.hooks).filter(x => x.command.includes("titulo-sessao-end"));
  console.log(e.length, e[0] && e[0].async === undefined);
' "$HOOKS_JSON")
echo "resultado: $RES1"
if [ "$RES1" = "1 true" ]; then
  ok=$((ok+1)); echo "  ok    uma entrada de titulo-sessao-end, sem async"
else
  falhou=$((falhou+1)); echo "  FALHA esperava '1 true', veio '$RES1'"
fi

echo
echo "=========================================="
echo "TESTE 2: titulo-sessao-end esta em grupo diferente do heartbeat.cjs"
echo "=========================================="
RES2=$(node -e '
  const h = require(process.argv[1]).hooks.SessionEnd;
  const grupoDe = (agulha) => h.findIndex(g => g.hooks.some(x => x.command.includes(agulha)));
  const gTitulo = grupoDe("titulo-sessao-end");
  const gHeartbeat = grupoDe("heartbeat.cjs");
  console.log(gTitulo, gHeartbeat, gTitulo !== gHeartbeat && gTitulo !== -1 && gHeartbeat !== -1);
' "$HOOKS_JSON")
echo "resultado (indice titulo, indice heartbeat, sao diferentes?): $RES2"
if echo "$RES2" | grep -qE ' true$'; then
  ok=$((ok+1)); echo "  ok    titulo-sessao-end esta num grupo separado do heartbeat.cjs"
else
  falhou=$((falhou+1)); echo "  FALHA titulo-sessao-end e heartbeat.cjs estao no mesmo grupo (ou um nao foi encontrado)"
fi

echo
echo "=========================================="
echo "TESTE 3: hooks.json e JSON valido e nao perdeu hooks de outros eventos"
echo "=========================================="
RES3=$(node -e '
  const h = require(process.argv[1]).hooks;
  const contar = (evt) => (h[evt] || []).flatMap(g => g.hooks).length;
  console.log(JSON.stringify({
    SessionStart: contar("SessionStart"),
    PreToolUse: contar("PreToolUse"),
    Stop: contar("Stop"),
    UserPromptSubmit: contar("UserPromptSubmit"),
  }));
' "$HOOKS_JSON" 2>&1)
echo "contagem: $RES3"
# SessionStart subiu de 5 para 6 em 2026-09-16: entrou
# hooks/memoria-manutencao-session-start.cjs (Tarefa 5 do plano
# memoria-reconciliacao-e-consolidacao), disparando a passada diaria de
# reconciliar+consolidar num filho destacado.
# PreToolUse subiu de 10 para 11 em 2026-09-26: entrou hooks/gate-busca-raiz.cjs
# (matcher Bash, design 2026-09-25-busca-na-raiz). E de 11 para 12 em 2026-09-27:
# entrou hooks/gate-bateria-sem-timeout.cjs (matcher Bash, design agente-sem-background).
# E de 12 para 13 em 2026-09-28: entrou hooks/gate-subagente-sem-gh.cjs (matcher
# Bash, design gate-subagente-sem-gh — nega `gh` de escrita em subagente).
# Em 2026-10-06 (zerar-issues-16): SessionStart 6 -> 7 com
# hooks/idioma-session-start.cjs (matcher compact, #401) e PreToolUse 13 -> 15
# com hooks/gate-subagente-sem-instalar.cjs (#402) e hooks/aviso-fluxo.cjs (#396).
# Em 2026-10-08 (memoria-por-assunto): PreToolUse 15 -> 16 com
# hooks/memoria-assunto-agente.cjs (matcher Task|Agent) e UserPromptSubmit 1 -> 2
# com hooks/memoria-assunto-prompt.cjs.
# Em 2026-10-10 (flaky-teto, tarefa 2): PreToolUse 16 -> 17 com
# hooks/gate-teto-despachos.cjs (matcher Task|Agent, no grupo da portaria).
# Em 2026-10-14 (gate-matar-por-nome, #517): PreToolUse 17 -> 18 com
# hooks/gate-matar-por-nome.cjs (matcher Bash|PowerShell, no fim do grupo).
# Em 2026-10-28 (colheita-observacoes, D6): Stop 5 -> 6 com hooks/gate-pergunta-memoria.cjs.
# Em 2026-11-12 (conta-reserva-avisa, hooks/conta-aviso-sessao.cjs): SessionStart 7 -> 8 (grupo
# novo ao fim) e UserPromptSubmit 2 -> 3 (ao fim do grupo existente).
# Em 2026-12-04 (gates-comportamento, S6 e S8): PreToolUse 18 -> 19 com
# hooks/gate-issue-no-pr.cjs (matcher Bash, no fim do grupo) e Stop 6 -> 7 com
# hooks/aviso-termo-recusado.cjs (grupo novo ao fim do evento).
# Em 2026-12-15 (forma-aceita): SessionStart 8 -> 9 com hooks/forma-gates.cjs (grupo
# novo ao fim do evento; ele tambem entra em SubagentStart, que esta bateria nao conta).
# Em 2026-12-22 (trava-orquestrador): PreToolUse 19 -> 20 com hooks/gate-orquestrador.cjs (matcher Bash|PowerShell, no fim do grupo).
# Em 2026-12-22 (#811 P1, despachante-unico): PreToolUse 20 -> 4. Os 17 gates de shell e
# escrita saíram do hooks.json e rodam dentro de hooks/despachante.cjs, um hook só (matcher
# Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit); os 3 do Task|Agent ficam como estavam.
if [ "$RES3" = '{"SessionStart":9,"PreToolUse":4,"Stop":7,"UserPromptSubmit":3}' ]; then
  ok=$((ok+1)); echo "  ok    JSON valido e contagem de SessionStart/PreToolUse/Stop/UserPromptSubmit preservada"
else
  falhou=$((falhou+1)); echo "  FALHA contagem mudou (ou JSON invalido): $RES3"
fi

echo
echo "=========================================="
echo "Resumo: $ok ok, $falhou falhas"
echo "=========================================="
[ $falhou -eq 0 ]
