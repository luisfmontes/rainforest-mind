#!/usr/bin/env node
'use strict';
// @categoria: sensor
/**
 * Bateria do veredito da regua D7 (#762; design docs/rainforest/design/2026-12-04-regua-d7.md,
 * plano docs/rainforest/planos/2026-12-04-regua-d7.md, tarefa 1).
 *
 * A regua D7 compara, na mesma janela, a fracao de sessoes com servida util do canal do
 * assunto (pedido + subagente) com a da abertura. Perda nao decide. Com menos de
 * REGUA_D7.minimo sessoes de qualquer lado, diz "sem dado".
 *
 * A caixa nasce do `criarSchema` real, em pasta temporaria. Cada sessao de assunto tem uma
 * servida no canal pedido (ou subagente); cada sessao de abertura tem uma servida no canal
 * abertura. O relatorio sai pelo comando real `RFM_ROOT=<caixa> node scripts/memoria.cjs
 * utilidade --relatorio`. Nunca toca ~/.rainforest.
 *
 * Uso: node scripts/testa-regua-d7.cjs
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');

const SRC = path.resolve(__dirname, '..');
const { criarSchema } = require(path.join(SRC, 'scripts', 'memoria.cjs'));
const { REGUA_D7 } = require(path.join(SRC, 'scripts', 'lib', 'utilidade.cjs'));

let ok = 0;
let falhou = 0;
function caso(nome, fn) {
  try {
    fn();
    ok++;
    console.log(`ok  ${nome}`);
  } catch (e) {
    falhou++;
    console.log(`FALHA  ${nome}\n  ${String(e.message).split('\n')[0]}`);
  }
}

const CAIXA = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'testa-regua-d7-')));

// Instante de cada sessao: o assunto fica sempre antes da abertura, para a janela
// comecar na primeira sessao de assunto e cobrir todas.
const tempo = (segundos) => new Date(Date.UTC(2026, 9, 8) + segundos * 1000).toISOString();

// nAssunto sessoes de assunto (uAssunto uteis), nAbertura de abertura (uAbertura uteis).
// Perda (opcional): cada sessao de assunto ganha uma nao-servida na abertura com nota 0.95.
// antigas: sessoes de abertura, todas uteis, ANTES da primeira do assunto (fora da janela).
// notaUtil: a nota das servidas uteis do assunto (0.5 exata prova o >=).
// pedidoNulo: cada sessao de abertura ganha tambem uma servida no pedido de nota nula
// (fora da conta: nao pode entrar no y do assunto).
function bancoRegua(nome, { nAssunto, uAssunto, nAbertura, uAbertura, perda = false, antigas = 0, notaUtil = 0.8, pedidoNulo = false }) {
  const dir = path.join(CAIXA, nome);
  fs.mkdirSync(dir, { recursive: true });
  const b = new DatabaseSync(path.join(dir, 'rainforest.db'));
  criarSchema(b);
  const iU = b.prepare(
    'INSERT INTO uso_memoria (origem, ref_id, sessao, servida, nota, pontuada_em, canal, posicao) VALUES (?,?,?,?,?,?,?,?)'
  );
  const iS = b.prepare(
    'INSERT INTO uso_memoria_sessoes (sessao, pontuada_em, buscas_principal, buscas_subagente, subagentes) VALUES (?,?,?,?,?)'
  );
  for (let k = 0; k < antigas; k++) {
    const s = 'antiga' + k;
    const t = tempo(-1000 + k);
    iU.run('observacao', 1, s, 1, 0.8, t, 'abertura', 1);
    iS.run(s, t, 1, 0, 0);
  }
  for (let i = 0; i < nAssunto; i++) {
    const s = 'assunto' + i;
    const t = tempo(i);
    const canal = i % 3 === 0 ? 'subagente' : 'pedido';
    iU.run('observacao', 1, s, 1, i < uAssunto ? notaUtil : 0.1, t, canal, 1);
    if (perda) iU.run('observacao', 2, s, 0, 0.95, t, 'abertura', 2);
    iS.run(s, t, 1, 0, 0);
  }
  for (let j = 0; j < nAbertura; j++) {
    const s = 'abertura' + j;
    const t = tempo(100000 + j);
    iU.run('observacao', 1, s, 1, j < uAbertura ? 0.8 : 0.1, t, 'abertura', 1);
    if (pedidoNulo) iU.run('observacao', 3, s, 1, null, t, 'pedido', 2);
    iS.run(s, t, 1, 0, 0);
  }
  b.close();
  return dir;
}

function relatorioCli(dir) {
  // pelo comando real, apontando a raiz de dados para a caixa (nunca o banco real)
  return execFileSync(process.execPath, ['--no-warnings', path.join(SRC, 'scripts', 'memoria.cjs'), 'utilidade', '--relatorio'], {
    env: Object.assign({}, process.env, { RFM_ROOT: dir }),
    cwd: dir,
    encoding: 'utf8',
    windowsHide: true,
  });
}

const linhasDe = (txt) => txt.trimEnd().split('\n');
const ultima = (txt) => linhasDe(txt).pop();
const penultima = (txt) => linhasDe(txt)[linhasDe(txt).length - 2];

function mostrar(txt) {
  console.log(linhasDe(txt).map((l) => '  | ' + l).join('\n'));
}

caso('A: assunto 15 util de 40 e abertura 8 de 40 -> FICA', () => {
  const txt = relatorioCli(bancoRegua('a', { nAssunto: 40, uAssunto: 15, nAbertura: 40, uAbertura: 8 }));
  mostrar(txt);
  assert.ok(
    ultima(txt).startsWith('régua D7: FICA o canal do assunto (assunto 38% ≥ abertura 20%)'),
    'ultima linha: ' + ultima(txt)
  );
});

caso('B: assunto 5 util de 40 e abertura 12 de 40 -> SAI', () => {
  const txt = relatorioCli(bancoRegua('b', { nAssunto: 40, uAssunto: 5, nAbertura: 40, uAbertura: 12 }));
  mostrar(txt);
  assert.ok(
    ultima(txt).startsWith('régua D7: SAI o canal do assunto (assunto 13% < abertura 30%)'),
    'ultima linha: ' + ultima(txt)
  );
});

caso('C: assunto 20 sessoes (abaixo de 30) -> sem dado suficiente, nunca FICA', () => {
  const txt = relatorioCli(bancoRegua('c', { nAssunto: 20, uAssunto: 10, nAbertura: 40, uAbertura: 5 }));
  mostrar(txt);
  assert.strictEqual(
    ultima(txt),
    'régua D7: sem dado suficiente (assunto 20, abertura 40 sessões; mínimo 30)',
    'ultima linha: ' + ultima(txt)
  );
});

caso('D: empate 10 de 40 e 10 de 40 -> FICA (>=)', () => {
  const txt = relatorioCli(bancoRegua('d', { nAssunto: 40, uAssunto: 10, nAbertura: 40, uAbertura: 10 }));
  mostrar(txt);
  assert.ok(
    ultima(txt).startsWith('régua D7: FICA o canal do assunto (assunto 25% ≥ abertura 25%)'),
    'ultima linha: ' + ultima(txt)
  );
});

caso('E: mesmo caso de A com perdas altas no assunto -> continua FICA, perda nao decide', () => {
  const txt = relatorioCli(bancoRegua('e', { nAssunto: 40, uAssunto: 15, nAbertura: 40, uAbertura: 8, perda: true }));
  mostrar(txt);
  assert.ok(
    ultima(txt).startsWith('régua D7: FICA o canal do assunto (assunto 38% ≥ abertura 20%)'),
    'ultima linha: ' + ultima(txt)
  );
  assert.ok(
    linhasDe(txt).some((l) => l.startsWith('sessões com perda: 40 de 80')),
    'faltou a linha de perda com 40 ou mais: ' + txt
  );
});

caso('F: penultima linha traz as duas fracoes e REGUA_D7.minimo vale 30', () => {
  const txt = relatorioCli(bancoRegua('f', { nAssunto: 40, uAssunto: 15, nAbertura: 40, uAbertura: 8 }));
  assert.ok(
    penultima(txt).startsWith('régua D7 na janela: assunto 15 de 40 (38%) · abertura 8 de 40 (20%)'),
    'penultima linha: ' + penultima(txt)
  );
  assert.ok(ultima(txt).startsWith('régua D7:'), 'ultima linha: ' + ultima(txt));
  assert.strictEqual(REGUA_D7.minimo, 30);
});

function casoJanela(titulo, opts, penult, ult) {
  caso(titulo, () => {
    const txt = relatorioCli(bancoRegua(titulo.slice(0, 1).toLowerCase(), opts));
    mostrar(txt);
    assert.strictEqual(penultima(txt), penult, 'penultima linha: ' + penultima(txt));
    assert.ok(ult instanceof RegExp ? ult.test(ultima(txt)) : ultima(txt) === ult, 'ultima linha: ' + ultima(txt));
  });
}

// 40 sessoes antigas de abertura, todas uteis, puxariam a abertura para 48 de 80 (60%) e o
// veredito para SAI se a conta saisse da janela.
casoJanela(
  'G: abertura util antes do canal novo fica fora da janela -> FICA',
  { nAssunto: 40, uAssunto: 10, nAbertura: 40, uAbertura: 8, antigas: 40 },
  'régua D7 na janela: assunto 10 de 40 (25%) · abertura 8 de 40 (20%)',
  'régua D7: FICA o canal do assunto (assunto 25% ≥ abertura 20%)'
);
// A servida de nota nula no pedido (sessoes de abertura) nao conta no y do assunto.
casoJanela(
  'H: servida de nota nula no pedido fica fora do y do assunto',
  { nAssunto: 40, uAssunto: 15, nAbertura: 40, uAbertura: 8, pedidoNulo: true },
  'régua D7 na janela: assunto 15 de 40 (38%) · abertura 8 de 40 (20%)',
  /^régua D7: FICA o canal do assunto/
);
casoJanela(
  'I: abertura abaixo do minimo -> sem dado suficiente, mesmo com assunto grande',
  { nAssunto: 40, uAssunto: 15, nAbertura: 20, uAbertura: 2 },
  'régua D7 na janela: assunto 15 de 40 (38%) · abertura 2 de 20 (10%)',
  'régua D7: sem dado suficiente (assunto 40, abertura 20 sessões; mínimo 30)'
);
casoJanela(
  'J: nota 0.5 exata conta como util',
  { nAssunto: 40, uAssunto: 15, nAbertura: 40, uAbertura: 8, notaUtil: 0.5 },
  'régua D7 na janela: assunto 15 de 40 (38%) · abertura 8 de 40 (20%)',
  /^régua D7: FICA o canal do assunto/
);

try {
  fs.rmSync(CAIXA, { recursive: true, force: true });
} catch (e) {
  // limpeza best-effort
}

console.log(`\n${ok} ok, ${falhou} falha(s)`);
process.exit(falhou ? 1 : 0);
