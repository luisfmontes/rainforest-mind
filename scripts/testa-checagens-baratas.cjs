#!/usr/bin/env node
'use strict';
// Bateria de scripts/lib/checagens-baratas.cjs (2026-12-04-verificar-baratas, D1 e D2).
// Uso: node scripts/testa-checagens-baratas.cjs
//
// Cada caixa fica em mkdtemp FORA do repositório, com `git init` e três scripts
// stub no lugar de conferir-versao, conferir-glossario e conferir-caixas. Cada stub
// grava o próprio argv num arquivo na raiz da caixa e sai com o código e o texto
// que o caso escolheu. Assim o caso mede o que a lib de fato passou aos scripts.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SRC = path.resolve(__dirname, '..');
const { rodarChecagensBaratas } = require(path.join(SRC, 'scripts', 'lib', 'checagens-baratas.cjs'));

const NOMES = ['conferir-versao', 'conferir-glossario', 'conferir-caixas'];
const caixas = [];
let falhas = 0;

function registrar(nome, ok, detalhe) {
  console.log(`${ok ? 'PASSOU' : 'FALHOU'} ${nome}${ok ? '' : ` — ${detalhe}`}`);
  if (!ok) falhas++;
}

function novaCaixa({ workflow, stubs }) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'checagens-baratas-'));
  caixas.push(d);
  spawnSync('git', ['init', '-q'], { cwd: d, encoding: 'utf8', windowsHide: true });
  fs.mkdirSync(path.join(d, 'scripts'));
  if (workflow) {
    fs.mkdirSync(path.join(d, '.github', 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(d, '.github', 'workflows', 'baterias.yml'), 'name: baterias\n');
  }
  for (const nome of NOMES) {
    const s = stubs[nome] || { exit: 0, texto: '' };
    const corpo = [
      "'use strict';",
      "const fs = require('fs');",
      "const path = require('path');",
      `fs.writeFileSync(path.join(__dirname, '..', 'argv-${nome}.json'), JSON.stringify(process.argv.slice(2)));`,
      `process.stdout.write(${JSON.stringify(s.texto)});`,
      `process.exit(${s.exit});`,
      '',
    ].join('\n');
    fs.writeFileSync(path.join(d, 'scripts', `${nome}.cjs`), corpo);
  }
  return d;
}

function argvDe(d, nome) {
  const arq = path.join(d, `argv-${nome}.json`);
  if (!fs.existsSync(arq)) return null;
  return JSON.parse(fs.readFileSync(arq, 'utf8'));
}

function limpar() {
  for (const d of caixas) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) { /* caixa de teste */ }
  }
}

try {
  // A: workflow presente e os três stubs com exit 0 -> nada recusa.
  {
    const d = novaCaixa({ workflow: true, stubs: {} });
    const r = rodarChecagensBaratas({ raiz: d });
    const rodaram = NOMES.every((n) => argvDe(d, n) !== null);
    registrar('A: workflow e stubs verdes devolvem null com as três rodadas', r === null && rodaram, `retorno=${JSON.stringify(r)} rodaram=${rodaram}`);
  }

  // B: conferir-versao sai 2 com VERSAO-ATRASADA -> a recusa cita o nome e o texto.
  {
    const d = novaCaixa({ workflow: true, stubs: { 'conferir-versao': { exit: 2, texto: 'VERSAO-ATRASADA\n' } } });
    const r = rodarChecagensBaratas({ raiz: d }) || '';
    const ok = r.includes('RECUSADO') && r.includes('conferir-versao') && r.includes('VERSAO-ATRASADA');
    registrar('B: falha do conferir-versao recusa com RECUSADO, o nome e a saída', ok, `retorno=${JSON.stringify(r)}`);
  }

  // C: sem workflow, os stubs falhariam -> null e nenhum stub rodou.
  {
    const d = novaCaixa({ workflow: false, stubs: { 'conferir-versao': { exit: 1, texto: 'X\n' }, 'conferir-glossario': { exit: 1, texto: 'X\n' }, 'conferir-caixas': { exit: 1, texto: 'X\n' } } });
    const r = rodarChecagensBaratas({ raiz: d });
    const nenhum = NOMES.every((n) => argvDe(d, n) === null);
    registrar('C: sem baterias.yml devolve null e não roda nenhum stub', r === null && nenhum, `retorno=${JSON.stringify(r)} algum_rodou=${!nenhum}`);
  }

  // D: conferir-caixas recebe --raiz com a mesma raiz passada à lib.
  {
    const d = novaCaixa({ workflow: true, stubs: {} });
    rodarChecagensBaratas({ raiz: d });
    const argv = argvDe(d, 'conferir-caixas') || [];
    const i = argv.indexOf('--raiz');
    registrar('D: conferir-caixas recebe --raiz <raiz>', i >= 0 && argv[i + 1] === d, `argv=${JSON.stringify(argv)} esperado=${d}`);
  }

  // E: só o conferir-glossario falha -> a recusa cita conferir-glossario.
  {
    const d = novaCaixa({ workflow: true, stubs: { 'conferir-glossario': { exit: 1, texto: 'GLOSSARIO-X\n' } } });
    const r = rodarChecagensBaratas({ raiz: d }) || '';
    registrar('E: falha só do conferir-glossario é citada na recusa', r.includes('conferir-glossario') && r.includes('GLOSSARIO-X') && !r.includes('conferir-versao'), `retorno=${JSON.stringify(r)}`);
  }
  // F (fallback do plano): montar o fluxo até `marcar verificar ok` passa de 40 linhas
  // (exige executar com mutação, revisar com veredito e transcrito de subagente). Este caso
  // confirma que o estado.cjs chama a lib no `marcar verificar ok`, sem `--raiz`, com a
  // raiz resolvida pelo toplevel de RAIZ.
  {
    const fonte = fs.readFileSync(path.join(SRC, 'scripts', 'estado.cjs'), 'utf8');
    const chama = fonte.includes("estagio === 'verificar' && !raizCodigo && fs.existsSync(libChecagensBaratas)")
      && fonte.includes('rodarChecagensBaratas({ raiz: topo.stdout.trim() })');
    registrar('F: o estado.cjs chama a lib no marcar verificar ok (fallback, sem CLI de ponta a ponta)', chama, 'chamada não encontrada em scripts/estado.cjs');
  }
} finally {
  limpar();
}

console.log(falhas === 0 ? 'ok: 6 casos passaram, 0 falha(s)' : `falha: ${falhas} caso(s) falharam`);
process.exit(falhas === 0 ? 0 : 1);
