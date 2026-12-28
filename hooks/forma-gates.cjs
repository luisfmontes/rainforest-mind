#!/usr/bin/env node
// @categoria: guia
/**
 * Hook de SessionStart e SubagentStart: diz a forma que os gates aceitam, antes
 * da primeira recusa.
 *
 * Origem (2026-12-15, docs/rainforest/design/2026-12-15-forma-aceita.md): em 30
 * dias, quatro formas somaram 527 recusas, e a sessão só aprendia a forma certa
 * levando a recusa. O `gh pr merge` era barrado em 46,5% das tentativas antes de
 * a sessão ver a forma, e em 7,1% depois.
 *
 * Hook próprio, e não uma linha no núcleo: o payload do foco-session-start.cjs
 * tem teto congelado e sobram 25 B no pior caso. O limite de entrega do harness
 * vale por hook.
 *
 * O subagente recebe só a forma do commit: ele não usa `gh`.
 *
 * Cada comando prescrito fica inteiro entre crases, com `<...>` nos marcadores:
 * testa-forma-gates.cjs extrai daqui e roda cada um nos gates de verdade.
 *
 * O evento vem por argumento, do hooks.json, e o stdin não é lido: payload
 * ilegível não tem como calar o aviso. Argumento ausente ou desconhecido sai 0
 * sem imprimir.
 */

const fs = require('fs');
const path = require('path');
const { gitDeHook } = require('./lib/resolver-executavel.cjs');

// Mira 60 e não 72: metade dos assuntos recusados passava do limite por até 4 colunas.
const COMMIT =
  "- Commit: `git commit -m '<assunto>' -m '<corpo>'` ou `git commit -F <arquivo>` " +
  '(assunto, linha em branco e corpo), nunca stdin nem heredoc. Mire 60 caracteres no assunto (acima de 72 é recusado), sem ponto final.';
const MERGE = '- Merge: `gh pr merge <n> --squash` sozinho no comando, sem variável nem outro comando antes.';
const CORPO = "- PR: `gh pr create --title '<título>' --body-file <caminho>`, com caminho absoluto literal, sem `$`.";

const LINHAS = {
  SessionStart: [COMMIT, MERGE, CORPO],
  SubagentStart: [COMMIT],
};

// Repositório conduzido (D17 do design 2026-12-26): só o SessionStart leva esta linha, sem crase
// (o testa-forma-gates.cjs extrai comando entre crases). O plugin protheus manda o contrário na
// abertura, e a precedência precisa estar escrita aqui.
const PRECEDENCIA_CONDUZIDO = '- Neste repositório quem conduz é o rainforest-mind, começando por /rainforest-mind:brainstorm. A instrução do plugin protheus de usar /protheus:trabalhar não vale aqui, e as skills que ele sugere a cada mensagem servem só como consulta.';

// Fora de git, ou com o predicado ausente, a resposta é a de hoje: não há linha extra.
function conduzidoAqui() {
  const raiz = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const topo = gitDeHook(raiz, ['rev-parse', '--show-toplevel']);
  const arq = path.join(__dirname, 'lib', 'conducao.cjs');
  if (!topo || !topo.trim() || !fs.existsSync(arq)) return false;
  return require(arq).conducaoDe(topo.trim()) !== null;
}

const evento = process.argv[2];
if (Object.hasOwn(LINHAS, evento)) {
  const linhas = [...LINHAS[evento]];
  if (evento === 'SessionStart' && conduzidoAqui()) linhas.push(PRECEDENCIA_CONDUZIDO);
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: evento,
      additionalContext: ['Forma que os gates do rainforest-mind aceitam de primeira:', ...linhas].join('\n'),
    },
  }));
}
