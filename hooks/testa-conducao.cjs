#!/usr/bin/env node
'use strict';
// Bateria do predicado de condução (hooks/lib/conducao.cjs). Repositório git de mentira, plugin
// de mentira `caixa` e registro próprio, tudo numa pasta temporária apagada ao sair. Nenhum caso
// lê a config real da máquina: CLAUDE_CONFIG_DIR, USERPROFILE e HOME apontam para dentro dela.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { conducaoDe } = require('./lib/conducao.cjs');

const FIXTURE = path.join(__dirname, '..', 'test', 'fixtures', 'territorio', 'conduzido', 'territorio.json');
const RAIZ = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'conducao-t1-')));
const UMA_HORA_MS = 3600 * 1000;
const NEGATIVOS = 'rainforest-conducao.json';

let ok = 0;
let falhas = 0;
function verifica(rotulo, cond) {
  if (cond) {
    ok++;
    console.log(`ok: ${rotulo}`);
  } else {
    falhas++;
    console.log(`FALHA: ${rotulo}`);
  }
}

let seq = 0;
function pasta(nome) {
  const d = path.join(RAIZ, `${nome}-${++seq}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function mapaPadrao() {
  return JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
}

// Pasta de plugin com territorio.json: texto cru, objeto (vira JSON) ou undefined (sem arquivo).
function plugin(conteudo) {
  const d = pasta('plug');
  if (conteudo !== undefined) {
    fs.writeFileSync(path.join(d, 'territorio.json'), typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo));
  }
  return d;
}

// Config de um cenário: registro próprio em CLAUDE_CONFIG_DIR. `cfgComoArquivo` aponta a variável
// para um arquivo em vez de pasta.
function ambiente({ plugins = [], desabilitado = false, cfgComoArquivo = false } = {}) {
  let cfg;
  if (cfgComoArquivo) {
    cfg = path.join(pasta('cfg-arquivo'), 'nao-e-pasta');
    fs.writeFileSync(cfg, 'x');
  } else {
    cfg = pasta('cfg');
    fs.mkdirSync(path.join(cfg, 'plugins'), { recursive: true });
    const registro = { version: 2, plugins: {} };
    for (const p of plugins) {
      registro.plugins[p.chave || 'caixa@teste'] = [{ scope: 'user', installPath: p.installPath, version: p.version || '0.0.1' }];
    }
    fs.writeFileSync(path.join(cfg, 'plugins', 'installed_plugins.json'), JSON.stringify(registro));
    if (desabilitado) fs.writeFileSync(path.join(cfg, 'settings.json'), JSON.stringify({ enabledPlugins: { 'caixa@teste': false } }));
  }
  process.env.CLAUDE_CONFIG_DIR = cfg;
  return cfg;
}

// Repositório git de mentira. Trilho protheus em cliente-a/docs/plans; fonte .prw em cliente-a/src.
function repo({ gates = true, prw = true, apontamento, fluxoFalse = false, estado = false } = {}) {
  const r = pasta('repo');
  spawnSync('git', ['init', '-q'], { cwd: r, windowsHide: true, encoding: 'utf8' });
  if (gates) {
    const plans = path.join(r, 'cliente-a', 'docs', 'plans');
    fs.mkdirSync(plans, { recursive: true });
    fs.writeFileSync(path.join(plans, 'x.gates.json'), '{}');
  }
  if (prw) escreve(r, 'cliente-a/src/fonte.prw');
  if (apontamento !== undefined) {
    fs.mkdirSync(path.join(r, '.rainforest'), { recursive: true });
    fs.writeFileSync(path.join(r, '.rainforest', 'territorio'), apontamento);
  }
  if (fluxoFalse) {
    fs.mkdirSync(path.join(r, '.rainforest'), { recursive: true });
    fs.writeFileSync(path.join(r, '.rainforest', 'config.json'), JSON.stringify({ fluxo: false }));
  }
  if (estado) fs.mkdirSync(path.join(r, 'docs', 'rainforest', 'estado'), { recursive: true });
  return r;
}

function escreve(r, rel) {
  const arq = path.join(r, ...rel.split('/'));
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, '');
  return arq;
}

// Chama a condução capturando stdout e stderr. Um lançamento propaga e derruba a bateria.
function chamar(r, opts) {
  const out = [];
  const err = [];
  const logOrig = console.log;
  const errOrig = console.error;
  const writeOrig = process.stdout.write;
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => err.push(a.join(' '));
  process.stdout.write = (s) => {
    out.push(String(s));
    return true;
  };
  try {
    return { v: conducaoDe(r, opts), out, err };
  } finally {
    console.log = logOrig;
    console.error = errOrig;
    process.stdout.write = writeOrig;
  }
}

function arquivoNegativos(r) {
  return path.join(r, '.git', NEGATIVOS);
}

function lerNegativos(r) {
  return JSON.parse(fs.readFileSync(arquivoNegativos(r), 'utf8'));
}

// Recua o carimbo de cada negativo: o teste de 24 h sem relógio na assinatura da lib.
function recuaNegativos(r, horas) {
  const d = lerNegativos(r);
  for (const k of Object.keys(d)) d[k] = Date.now() - horas * UMA_HORA_MS;
  fs.writeFileSync(arquivoNegativos(r), JSON.stringify(d));
}

function main() {
  // 1. Sem .gates.json: a checagem barata falha e nada mais é lido.
  ambiente({ plugins: [{ installPath: plugin(mapaPadrao()) }] });
  verifica('repo sem gates.json nao e conduzido, mesmo com mapa que casa', chamar(repo({ gates: false })).v === null);

  // 2. Sem plugin com mapa: plugin instalado sem territorio.json.
  ambiente({ plugins: [{ installPath: plugin(undefined) }] });
  verifica('sem plugin com mapa nao e conduzido', chamar(repo()).v === null);

  // 3. Mapa sem o bloco conducao.
  const semConducao = mapaPadrao();
  delete semConducao.conducao;
  ambiente({ plugins: [{ installPath: plugin(semConducao) }] });
  verifica('mapa sem conducao nao e conduzido', chamar(repo()).v === null);

  // 4. Mapa ilegível.
  ambiente({ plugins: [{ installPath: plugin('{ isto nao e json') }] });
  verifica('mapa ilegivel nao e conduzido', chamar(repo()).v === null);

  // 5. Conducao malformada: só a condução se perde, com aviso no stderr.
  const malformada = mapaPadrao();
  malformada.conducao.estado = 'outro';
  ambiente({ plugins: [{ installPath: plugin(malformada) }] });
  const malf = chamar(repo());
  verifica('conducao malformada e ignorada com aviso', malf.v === null && malf.err.some((l) => l.startsWith('aviso:')));

  // 6. fluxo: false na config do repositório vence o mapa.
  ambiente({ plugins: [{ installPath: plugin(mapaPadrao()) }] });
  verifica('fluxo false vence o mapa', chamar(repo({ fluxoFalse: true })).v === null);

  // 7. Plugin desabilitado em settings.json.
  ambiente({ plugins: [{ installPath: plugin(mapaPadrao()) }], desabilitado: true });
  verifica('plugin desabilitado nao e conduzido', chamar(repo()).v === null);

  // 8. Apontamento para outro território.
  ambiente({ plugins: [{ installPath: plugin(mapaPadrao()) }] });
  verifica('apontamento para outro territorio nao e conduzido', chamar(repo({ apontamento: 'outro' })).v === null);

  // 9. docs/rainforest/estado já existe e o repositório segue conduzido (D3).
  ambiente({ plugins: [{ installPath: plugin(mapaPadrao()) }] });
  const comEstado = chamar(repo({ estado: true })).v;
  verifica('docs/rainforest/estado nao tira a conducao', comEstado !== null && comEstado.nome === 'conduzido');

  // 10. Negativo guardado é reaproveitado: sem .prw na primeira chamada, o .prw criado depois não
  // muda a resposta enquanto o negativo tem menos de 24 h.
  ambiente({ plugins: [{ installPath: plugin(mapaPadrao()) }] });
  const r10 = repo({ prw: false });
  const v10a = chamar(r10).v;
  escreve(r10, 'cliente-a/src/depois.prw');
  const v10b = chamar(r10).v;
  verifica('negativo guardado e reaproveitado', v10a === null && v10b === null && Object.keys(lerNegativos(r10)).length === 1);

  // 11. Negativo de 25 h é ignorado: a varredura roda de novo e acha o .prw.
  ambiente({ plugins: [{ installPath: plugin(mapaPadrao()) }] });
  const r11 = repo({ prw: false });
  chamar(r11);
  escreve(r11, 'cliente-a/src/depois.prw');
  recuaNegativos(r11, 25);
  const v11 = chamar(r11).v;
  verifica('negativo de 25 h e ignorado', v11 !== null && v11.nome === 'conduzido');

  // 12. Gravar .prw apaga o negativo e responde pelo mapa sem varrer.
  ambiente({ plugins: [{ installPath: plugin(mapaPadrao()) }] });
  const r12 = repo({ prw: false });
  chamar(r12);
  const v12 = chamar(r12, { gravando: path.join(r12, 'cliente-a', 'novo.prw') }).v;
  verifica('gravando .prw apaga o negativo e responde pelo mapa', v12 !== null && v12.nome === 'conduzido' && Object.keys(lerNegativos(r12)).length === 0);

  // 13. CLAUDE_CONFIG_DIR apontando para arquivo: a checagem barata falha antes de ler o registro.
  ambiente({ cfgComoArquivo: true });
  verifica('CLAUDE_CONFIG_DIR apontando para arquivo nao lanca e nao e conduzido', chamar(repo({ gates: false })).v === null);

  // 14. Erro inesperado no meio (gravando que nao e texto) vira "nao e conduzido", nunca excecao.
  ambiente({ plugins: [{ installPath: plugin(mapaPadrao()) }] });
  let v14;
  try { v14 = chamar(repo(), { gravando: 123 }).v; } catch (e) { v14 = e; }
  verifica('erro inesperado vira nao conduzido, sem lancar', v14 === null);

  // A5: mapa ilegível com trilho avisa no stderr e devolve null, com o stdout vazio.
  ambiente({ plugins: [{ installPath: plugin('{ isto nao e json') }] });
  const a5 = chamar(repo());
  verifica('A5 mapa ilegivel com trilho: devolve null e avisa no stderr',
    a5.v === null && a5.err.some((l) => l.startsWith('aviso: conducao ignorada no territorio caixa: territorio.json ilegivel')));
  verifica('A5 mapa ilegivel com trilho: stdout vazio', a5.out.length === 0);
  // Mesma raiz numa segunda avaliacao no mesmo processo: o aviso nao repete.
  const a5b = chamar(repo());
  verifica('A5 o aviso sai uma vez por processo', a5b.v === null && a5b.err.length === 0);
  // Sem trilho a checagem barata vem antes: mapa ilegivel nao imprime nada.
  ambiente({ plugins: [{ installPath: plugin('{ isto nao e json') }] });
  const a5c = chamar(repo({ gates: false }));
  verifica('A5 mapa ilegivel sem trilho: nada no stderr nem no stdout',
    a5c.v === null && a5c.err.length === 0 && a5c.out.length === 0);

  // Caso positivo: os seis campos do retorno, um a um, mais o stdout vazio.
  const plugPath = plugin(mapaPadrao());
  ambiente({ plugins: [{ installPath: plugPath }] });
  const pos = chamar(repo());
  const v = pos.v;
  verifica('caso positivo: estado e local', v !== null && v.estado === 'local');
  verifica('caso positivo: docs e gates-v2', v !== null && v.docs === 'gates-v2');
  verifica('caso positivo: extensoes_exclusivas', v !== null && JSON.stringify(v.extensoes_exclusivas) === JSON.stringify(['.prw', '.prx', '.tlpp', '.ch']));
  verifica('caso positivo: escritor e caixa:escritor', v !== null && v.escritor === 'caixa:escritor');
  verifica('caso positivo: nome e conduzido', v !== null && v.nome === 'conduzido');
  verifica('caso positivo: raizPlugin e a pasta do plugin', v !== null && fs.realpathSync.native(v.raizPlugin) === fs.realpathSync.native(plugPath));
  verifica('caso positivo: nada escrito no stdout', pos.out.length === 0);
}

try {
  main();
} finally {
  fs.rmSync(RAIZ, { recursive: true, force: true });
}
console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
