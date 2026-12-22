#!/usr/bin/env node
'use strict';
/* Bateria da Issue #475: a suspeita de corte de shell do `conferir-mutacao` e por tempo, e
 * tempo sob carga mente. `mediuEFalhou` diz quando a saida pos-mutacao prova que a bateria
 * chegou a medir e falhar, e ai nao ha corte. Casos com entrada fixa, sem cronometro.
 *
 * O ultimo caso roda a catraca de verdade numa caixa: uma bateria `node --test` cujo
 * baseline dorme 4 s (acima do piso) e cuja mutacao falha na hora (abaixo de 10%). Antes
 * do conserto saia exit 5 (corte); agora sai 0 (vermelha legitima).
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { mediuEFalhou, causaDeAmbiente, fechamentoDaCatraca } = require('./conferir-mutacao.cjs');

let ok = 0;
let falhas = 0;
function caso(nome, cond, detalhe) {
  if (cond) { ok++; console.log(`ok  ${nome}`); }
  else { falhas++; console.log(`FALHA ${nome}${detalhe ? ` — ${String(detalhe).slice(0, 600)}` : ''}`); }
}

caso('resumo do node --test com falha (ℹ fail 1) e medida', mediuEFalhou('ℹ tests 1\nℹ pass 0\nℹ fail 1\n') === true);
caso('resumo TAP com falha (# fail 2) e medida', mediuEFalhou('# tests 3\n# pass 1\n# fail 2\n') === true);
caso('placar "ok: 3   falhou: 1" e medida', mediuEFalhou('ok: 3   falhou: 1') === true);
caso('placar "3 ok, 2 falhou" e medida', mediuEFalhou('3 ok, 2 falhou') === true);
caso('node --test com fail 0 nao e prova de falha', mediuEFalhou('ℹ pass 1\nℹ fail 0\n') === false);
caso('placar sem falha nao e prova', mediuEFalhou('ok: 3   falhou: 0') === false);
caso('erro de shell sem placar nao e prova (continua suspeita)', mediuEFalhou('bash: x: unbound variable\n') === false);
caso('saida vazia nao e prova', mediuEFalhou('') === false);
caso('"fail" no meio de uma frase nao e resumo', mediuEFalhou('a funcao fail 3 vezes') === false);

// enxertos-fork D1: o resumo final do pytest com failed > 0 e prova de que a bateria mediu.
caso('pytest "1 failed, 4 passed in 2.31s" e medida', mediuEFalhou('FAILED test_x.py::test_a\n1 failed, 4 passed in 2.31s\n') === true);
caso('pytest com moldura e xfailed e medida', mediuEFalhou('==== 2 failed, 10 passed, 1 xfailed in 3.10s ====\n') === true);
caso('pytest "1 failed in 0.50s" e medida', mediuEFalhou('1 failed in 0.50s') === true);
caso('pytest "3 passed, 1 failed in 1s" (ordem invertida) e medida', mediuEFalhou('3 passed, 1 failed in 1s\n') === true);
caso('pytest com warnings, errors, skipped e deselected e medida',
  mediuEFalhou('== 1 failed, 2 passed, 1 skipped, 3 deselected, 2 warnings, 1 error in 4.20s ==') === true);
caso('pytest "0 failed ... in 1s" nao e prova', mediuEFalhou('0 failed, 5 passed in 1s') === false);
caso('pytest so com erro de coleta ("1 error in 0.4s") nao e prova', mediuEFalhou('==== 1 error in 0.4s ====') === false);
caso('"1 failed" sem "in Ns" no fim nao e resumo', mediuEFalhou('1 failed, 4 passed\n') === false);
caso('"failed" em frase solta nao e resumo', mediuEFalhou('the job 2 failed in production yesterday') === false);

caso('pytest colorido (ANSI) e medida', mediuEFalhou('\x1b[31m\x1b[1m=== \x1b[1m1 failed\x1b[0m, \x1b[32m4 passed\x1b[0m in 2.31s ===\x1b[0m'));
// enxertos-fork D2: causa de ambiente e fechamento. Limite: 0xC0000000 é o primeiro erro do Windows.
caso('0xC0000142 é ambiente e sai em hexadecimal', causaDeAmbiente(0xC0000142) === 'o processo não iniciou, 0xC0000142', causaDeAmbiente(0xC0000142));
caso('o mesmo código na forma negativa dá o mesmo texto', causaDeAmbiente(0xC0000142 | 0) === 'o processo não iniciou, 0xC0000142');
caso('0xC0000000 é ambiente, 0xBFFFFFFF não é', causaDeAmbiente(0xC0000000) !== null && causaDeAmbiente(0xBFFFFFFF) === null);
caso('status null com SIGKILL cita o sinal', causaDeAmbiente(null, 'SIGKILL') === 'processo encerrado (SIGKILL)');
caso('status null sem sinal', causaDeAmbiente(null, null) === 'processo encerrado (sem sinal)');
caso('exit 6 (bateria colapsou) não é ambiente', causaDeAmbiente(6, null) === null);
{
  const so = (k) => fechamentoDaCatraca({ [k]: [1, 3] });
  caso('fechamento sem lista cheia não imprime nada', fechamentoDaCatraca({ sobreviventes: [], semMedicao: [], ambiente: [] }).length === 0);
  caso('fechamento de sobrevivente cita as tarefas', so('sobreviventes').length === 1 && so('sobreviventes')[0].includes('mutante sobrevivente na(s) tarefa(s) 1, 3'));
  caso('fechamento de sem medição não fala em sobrevivente', so('semMedicao').length === 1 && so('semMedicao')[0].includes('sem medição na(s) tarefa(s) 1, 3') && !so('semMedicao')[0].includes('sobrevivente'));
  caso('fechamento de ambiente manda conferir órfãos', so('ambiente').length === 1 && so('ambiente')[0].includes('processos órfãos') && !so('ambiente')[0].includes('sobrevivente'));
  caso('três causas, três linhas na ordem', fechamentoDaCatraca({ sobreviventes: [1], semMedicao: [2], ambiente: [3] }).map((l) => /tarefa\(s\) (\d)/.exec(l)[1]).join('') === '123');
}

// Ponta a ponta: a catraca real numa caixa.
{
  const cx = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mutacao-mediu-')));
  try {
    fs.mkdirSync(path.join(cx, 'src'));
    fs.mkdirSync(path.join(cx, 'test'));
    fs.writeFileSync(path.join(cx, 'src', 'x.js'), 'function ok(x) {\n  if (x === 1) return true;\n  return false;\n}\nmodule.exports = { ok };\n');
    fs.writeFileSync(path.join(cx, 'test', 'x.test.js'),
      "const test = require('node:test');\nconst assert = require('node:assert');\nconst { ok } = require('../src/x.js');\n" +
      "test('ok(1)', () => {\n  if (ok(1)) { const fim = Date.now() + 4000; while (Date.now() < fim) {} }\n  assert.strictEqual(ok(1), true);\n});\n");
    const r = spawnSync(process.execPath, [path.join(__dirname, 'conferir-mutacao.cjs'),
      '--arquivo', 'src/x.js', '--de', 'if (x === 1) return true;', '--para', 'if (x === 1) return false;',
      '--bateria', 'node --test test/x.test.js', '--raiz', cx], { cwd: cx, encoding: 'utf8', timeout: 120000 });
    caso('ponta a ponta: mutacao rapida que falhou medindo sai 0, nao 5 (corte)', r.status === 0,
      `exit=${r.status}\n${r.stdout}\n${r.stderr}`);
  } finally {
    fs.rmSync(cx, { recursive: true, force: true });
  }
}

console.log(`\n${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
