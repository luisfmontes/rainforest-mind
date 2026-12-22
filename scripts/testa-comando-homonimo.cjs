#!/usr/bin/env node
// @categoria: sensor
/**
 * Bateria dos comandos com nome de skill (D8 de docs/rainforest/design/2026-12-21-enxertos-fork-e-creditos.md;
 * tarefa 5 do plano docs/rainforest/planos/2026-12-21-enxertos-fork-e-creditos.md).
 *
 * Um commands/<nome>.md com skills/<nome>/SKILL.md esconde a skill de mesmo nome e mostra a
 * descricao do comando no lugar do gatilho "Use quando". Esta bateria acusa o par na arvore real
 * e numa copia com o par plantado, e confere as sete skills que receberam o texto dos comandos.
 *
 * Os arquivos lidos ficam em path.join(__dirname, '..'), porque a catraca roda numa copia.
 *
 * Uso: node scripts/testa-comando-homonimo.cjs
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SRC = path.resolve(__dirname, '..');
const SETE = ['arqueologia', 'brainstorm', 'ponte', 'regua', 'semear', 'setup', 'vigiar'];

function homonimos(raiz) {
  const dirComandos = path.join(raiz, 'commands');
  if (!fs.existsSync(dirComandos)) return [];
  return fs.readdirSync(dirComandos)
    .filter((arq) => arq.endsWith('.md'))
    .map((arq) => arq.slice(0, -'.md'.length))
    .filter((nome) => fs.existsSync(path.join(raiz, 'skills', nome, 'SKILL.md')))
    .sort();
}

function lerSkill(nome) {
  return fs.readFileSync(path.join(SRC, 'skills', nome, 'SKILL.md'), 'utf8');
}

function frontmatter(texto) {
  const partes = texto.split(/^---\s*$/m);
  return partes.length >= 3 ? partes[1] : '';
}

let ok = 0;
let falhou = 0;
function caso(nome, fn) {
  try {
    fn();
    ok++;
    console.log(`ok  ${nome}`);
  } catch (e) {
    falhou++;
    console.log(`NOK ${nome}: ${e.message.split('\n')[0]}`);
  }
}

caso('arvore real sem homonimo: nenhum commands/<nome>.md tem skills/<nome>/SKILL.md', () => {
  assert.deepStrictEqual(homonimos(SRC), []);
});

caso('copia com commands/regua.md plantado acusa regua', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'homonimo-'));
  try {
    fs.mkdirSync(path.join(tmp, 'commands'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'commands', 'regua.md'), '---\ndescription: plantado\n---\n');
    fs.mkdirSync(path.join(tmp, 'skills', 'regua'), { recursive: true });
    fs.copyFileSync(path.join(SRC, 'skills', 'regua', 'SKILL.md'), path.join(tmp, 'skills', 'regua', 'SKILL.md'));
    assert.deepStrictEqual(homonimos(tmp), ['regua']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

for (const nome of SETE) {
  caso(`${nome} tem a secao da chamada direta`, () => {
    const secao = new RegExp(`^## Ao ser chamada por /rainforest-mind:${nome}\\s*$`, 'm');
    assert.ok(secao.test(lerSkill(nome)), `falta "## Ao ser chamada por /rainforest-mind:${nome}"`);
  });
  caso(`${nome} tem argument-hint entre aspas simples`, () => {
    const hint = /^argument-hint: '.*'\s*$/m;
    assert.ok(hint.test(frontmatter(lerSkill(nome))), 'argument-hint ausente ou sem aspas simples');
  });
}

console.log(`\n${ok} ok, ${falhou} falha(s) de ${ok + falhou} casos`);
process.exit(falhou ? 1 : 0);
