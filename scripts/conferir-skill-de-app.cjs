#!/usr/bin/env node
// @categoria: sensor
/**
 * Confere a skill de verificação de um app (`.claude/skills/verificar-<app>/`)
 * e RECUSA o que a faz errar na hora de usar: SKILL.md sem frontmatter ou com
 * name e description que não batem, seção obrigatória que falta, vazia ou
 * repetida, índice de funcionalidades que não bate com os arquivos, marcador
 * por preencher, e comando que encerra processo por nome.
 *
 * POR QUE EXISTE. A skill é a receita que o agente segue para subir, dirigir e
 * limpar um app. Um defeito dela só aparece quando a verificação já quebrou.
 * Esta CLI faz o defeito aparecer antes, com arquivo e linha.
 *
 * A lógica mora em scripts/lib/skill-de-app.cjs; aqui só há argumentos e saída.
 *
 * Uso:
 *   node scripts/conferir-skill-de-app.cjs detectar [--raiz <dir>]
 *   node scripts/conferir-skill-de-app.cjs conferir --pasta <dir>
 *
 *   detectar   lista as skills verificar-<app> da raiz (padrão: diretório atual)
 *   conferir   confere uma pasta de skill
 *
 * Exit:
 *   0  detectar feito, ou conferir sem defeito
 *   1  conferir achou defeito, um por linha no stderr: <arquivo>:<linha>: <motivo>
 *   2  uso incorreto, pasta inexistente ou pasta sem SKILL.md
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { detectar, conferirPasta, ehPasta } = require(path.join(__dirname, 'lib', 'skill-de-app.cjs'));

const USO = 'uso: conferir-skill-de-app.cjs detectar [--raiz <dir>] | conferir --pasta <dir>';
const FLAGS_DO_VERBO = { detectar: ['--raiz'], conferir: ['--pasta'] };

function usar() {
  console.error(USO);
  return 2;
}

// Flag sem valor, repetida ou desconhecida para o verbo recusa o uso inteiro: não adivinha.
function lerFlags(verbo, args) {
  const permitidas = FLAGS_DO_VERBO[verbo];
  const valores = {};
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (!permitidas.includes(flag) || valores[flag] !== undefined) return null;
    const valor = args[i + 1];
    if (!valor || valor.startsWith('--')) return null;
    valores[flag] = valor;
    i++;
  }
  return valores;
}

function cmdDetectar(args) {
  const valores = lerFlags('detectar', args);
  if (valores === null) return usar();
  const raiz = valores['--raiz'] ? path.resolve(valores['--raiz']) : process.cwd();
  if (!ehPasta(raiz)) return usar();
  const achados = detectar(raiz);
  if (achados.length === 0) {
    console.log('sem skill de verificação');
  } else {
    for (const c of achados) console.log(`skill: ${c}`);
  }
  return 0;
}

function cmdConferir(args) {
  const valores = lerFlags('conferir', args);
  if (valores === null || !valores['--pasta']) return usar();
  const dir = valores['--pasta'];
  const pasta = path.resolve(dir);
  if (!ehPasta(pasta)) {
    console.error(`pasta inexistente: ${dir}`);
    return 2;
  }
  if (!fs.existsSync(path.join(pasta, 'SKILL.md'))) {
    console.error(`pasta sem SKILL.md: ${dir}`);
    return 2;
  }
  const defeitos = conferirPasta(pasta);
  if (defeitos.length === 0) {
    console.log(`ok: ${dir}`);
    return 0;
  }
  for (const d of defeitos) console.error(`${d.arquivo}:${d.linha}: ${d.motivo}`);
  return 1;
}

function main() {
  const [verbo, ...resto] = process.argv.slice(2);
  if (verbo === 'detectar') return cmdDetectar(resto);
  if (verbo === 'conferir') return cmdConferir(resto);
  return usar();
}

process.exitCode = main();
