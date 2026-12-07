#!/usr/bin/env node
// Mede caminhos citados e o tamanho do que carrega na abertura do repositório.
// Só mede e imprime: quem julga e propõe é a janela (a semear), nunca este script.
// Faixas de tokens por camada: _core/CONVENTIONS.md:7-35 do RinDig/Interpretable-Context-Methodology.
// Uso: node scripts/lente-icm.cjs [--raiz <dir>]
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const USO = 'Uso: node scripts/lente-icm.cjs [--raiz <dir>]';
const CAMADAS = {
  L0: { piso: 300, teto: 800 },
  L2: { piso: 200, teto: 500 },
};
const RE_CRASES = /(`+)([^`]+?)\1(?!`)/g;
const RE_CAMINHO = /^[\w.\-]+(\/[\w.\-]+)+\.[A-Za-z0-9]+$/;
const RE_EXCLUIDO = /^~|^\/|^\.claude\/|^[A-Za-z]:|[<*$]/;
const STATUS_ACHADO = ['ambiguo', 'fora-da-raiz', 'linha-fora', 'simbolo-ausente'];
const RE_RESUMO = /^(\d+) âncoras: (\d+) ok, (\d+) falhas/m;

const args = process.argv.slice(2);
let raizArg = '.';
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--help') {
    console.log(USO);
    process.exit(0);
  }
  if (a === '--raiz' && i + 1 < args.length) {
    raizArg = args[++i];
  } else {
    console.error(`opção desconhecida ou sem valor: ${a}\n${USO}`);
    process.exit(1);
  }
}

const raiz = path.resolve(raizArg);
if (!fs.existsSync(raiz) || !fs.statSync(raiz).isDirectory()) {
  console.error(`--raiz não é uma pasta: ${raizArg}`);
  process.exit(1);
}
const comando = `comando: node scripts/lente-icm.cjs --raiz ${raizArg}`;

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// exclusão pelos segmentos do caminho relativo à raiz, nunca pelo absoluto
function ignorado(rel) {
  const seg = rel.split('/');
  if (seg.includes('.git') || seg.includes('node_modules')) return true;
  return seg.some((s, i) => s === '.claude' && seg[i + 1] === 'worktrees');
}

function arquivosDe(relDir = '', saida = []) {
  for (const ent of fs.readdirSync(path.join(raiz, relDir), { withFileTypes: true })) {
    const rel = relDir ? `${relDir}/${ent.name}` : ent.name;
    if (ignorado(rel)) continue;
    if (ent.isDirectory()) arquivosDe(rel, saida);
    else if (ent.isFile()) saida.push(rel);
  }
  return saida;
}

function camadaDe(rel) {
  const nome = path.posix.basename(rel);
  const naRaiz = !rel.includes('/');
  if (naRaiz && (nome === 'CLAUDE.md' || nome === 'AGENTS.md')) return 'L0';
  if (nome === 'SKILL.md' || nome === 'CONTEXT.md' || nome === 'AGENTS.md') return 'L2';
  return null;
}

const medidos = arquivosDe()
  .map((rel) => ({ rel, camada: camadaDe(rel) }))
  .filter((m) => m.camada !== null)
  .sort((a, b) => cmp(a.rel, b.rel));

// índice de nomes: o primeiro caminho, em ordem alfabética, de cada nome de arquivo do repo
const porNome = new Map();
for (const rel of arquivosDe().sort(cmp)) {
  const nome = path.posix.basename(rel);
  if (!porNome.has(nome)) porNome.set(nome, rel);
}

// raiz do plugin que contém o arquivo: a pasta mais próxima, subindo até a raiz medida,
// que tem `.claude-plugin/`. Em repo de vários plugins, `hooks/x.cjs` citado numa skill
// é relativo a essa pasta, não à raiz do repo (falso positivo medido num repo de vários plugins, 2026-12-07).
function raizDoPlugin(abs) {
  let dir = path.dirname(abs);
  while (dir.startsWith(raiz)) {
    if (fs.existsSync(path.join(dir, '.claude-plugin'))) return dir;
    if (dir === raiz) break;
    dir = path.dirname(dir);
  }
  return null;
}

// CAMINHOS: caminho simples entre crases e citação com linha ou símbolo
const linhasQuebradas = [];
const linhasSemAlvo = [];
let citados = 0;
let quebrados = 0;
let semAlvo = 0;
for (const { rel } of medidos) {
  const abs = path.join(raiz, rel);
  const linhas = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
  const plugin = raizDoPlugin(abs);
  linhas.forEach((linha, i) => {
    for (const m of linha.matchAll(RE_CRASES)) {
      const c = m[2];
      if (!RE_CAMINHO.test(c) || RE_EXCLUIDO.test(c)) continue;
      citados++;
      const existe = fs.existsSync(path.join(raiz, c)) || fs.existsSync(path.join(path.dirname(abs), c))
        || (plugin !== null && fs.existsSync(path.join(plugin, c)));
      if (!existe) {
        const movido = porNome.get(path.posix.basename(c));
        if (movido) {
          quebrados++;
          linhasQuebradas.push(`quebrado ${rel}:${i + 1} -> ${c} (existe em ${movido})`);
        } else {
          semAlvo++;
          linhasSemAlvo.push(`sem-alvo ${rel}:${i + 1} -> ${c}`);
        }
      }
    }
  });

  const r = spawnSync(process.execPath, [path.join(__dirname, 'conferir-ancoras.cjs'), abs, '--repo', raiz], {
    encoding: 'utf8',
    windowsHide: true,
  });
  const resumo = (r.stdout || '').match(RE_RESUMO);
  if (r.error || r.status === 2 || !resumo) {
    console.error(`aviso: conferir-ancoras falhou em ${rel} (exit ${r.status})`);
    continue;
  }
  let ausentes = 0;
  for (const l of r.stdout.split(/\r?\n/)) {
    const status = l.split(' ')[0];
    if (status === 'arquivo-ausente') {
      ausentes++;
      semAlvo++;
      linhasSemAlvo.push(`sem-alvo ${l.slice(status.length + 1)} (em ${rel})`);
    } else if (STATUS_ACHADO.includes(status)) {
      linhasQuebradas.push(`${l} (em ${rel})`);
    }
  }
  citados += Number(resumo[1]);
  quebrados += Number(resumo[3]) - ausentes;
}

// TAMANHO: estimativa em bytes/4, ordem decrescente de tokens
const tamanhos = medidos
  .map((m) => {
    const tokens = Math.round(fs.statSync(path.join(raiz, m.rel)).size / 4);
    const { piso, teto } = CAMADAS[m.camada];
    const situacao = tokens > teto ? 'acima' : tokens < piso ? 'abaixo' : 'dentro';
    return { rel: m.rel, camada: m.camada, piso, teto, tokens, situacao };
  })
  .sort((a, b) => b.tokens - a.tokens || cmp(a.rel, b.rel));

const saida = [
  'CAMINHOS',
  comando,
  ...linhasQuebradas,
  ...linhasSemAlvo,
  `caminhos: ${citados} citados, ${quebrados} quebrados, ${semAlvo} sem alvo no repo`,
  '',
  'TAMANHO',
  comando,
  'estimativa: bytes/4, não contagem de tokenizer',
  ...tamanhos.map((t) => `${t.tokens}\t${t.camada}\t${t.piso}-${t.teto}\t${t.situacao}\t${t.rel}`),
];
console.log(saida.join('\n'));
