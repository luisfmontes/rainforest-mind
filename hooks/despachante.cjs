#!/usr/bin/env node
// @categoria: guia
/**
 * Despachante único dos gates do PreToolUse (#811 P1, design 2026-12-20-despachante-unico).
 *
 * Um processo só por chamada de ferramenta, no lugar de um `node` por gate. Cada gate roda
 * num `worker_thread` próprio (D1): o gate não muda, lê o payload pelo mesmo
 * `fs.readFileSync(0)` de sempre e sai pelo mesmo `process.exit`, que no worker encerra só a
 * thread. Carregar os gates como módulo no mesmo contexto dá bloqueio falso: eles trocam
 * `fs.readFileSync` e `process.exit` por conta própria (lib/duas-leituras.cjs), guardam estado
 * global e fazem `require` uns dos outros.
 *
 * A lista dos gates e o `matcher` de cada um moram em `despachante-gates.json` (D3), com os
 * mesmos conjuntos que o hooks.json tinha. Todos os gates que casam rodam em paralelo (D4):
 * algum sai 2, o despachante sai 2 com as recusas na ordem da tabela. Gate que lança exceção,
 * sai com outro código ou estoura o prazo não barra, como o harness faz com hook que falha
 * (D5); o despachante sai 1 e diz o nome dele. `prazoMs` na entrada da tabela encurta o prazo
 * daquele gate (D10). O prazo alcança também o gate parado num programa externo: o worker limita
 * `spawnSync`, `execFileSync` e `execSync` ao que resta dele (D11).
 *
 * A ordem da tabela é a ordem das recusas na mensagem. gate-orquestrador fica em primeiro (D10):
 * ele acha a própria recusa nos primeiros 500 caracteres do resultado gravado no transcrito.
 *
 * Aviso de gate que libera (#851): o harness descarta o stderr de hook que sai 0. Nesse caso o
 * texto sai tambem no stdout, em JSON: `systemMessage` aparece para o usuario e
 * `additionalContext` chega ao Claude. Sem `permissionDecision`, a permissao segue a de sempre.
 * Com exit 1 ou 2 o stdout fica vazio, porque ali o harness ja le o stderr.
 *
 * Recuo (D7): `RAINFOREST_DESPACHANTE_OFF=1` roda cada gate como processo filho, com a mesma
 * composição.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Worker, SHARE_ENV } = require('worker_threads');

const RAIZ_PLUGIN = path.resolve(__dirname, '..');
const PRAZO_GATE_MS = 590000; // abaixo dos 600 s do timeout declarado no hooks.json (D6)
const FOLGA_SINCRONA_MS = 200;
const TETO_AVISO = 9000; // o harness corta cada campo em 10.000 caracteres

// Roda no worker. A troca do fs.writeSync existe porque aviso-fluxo.cjs escreve a recusa com
// fs.writeSync(2, ...), que no worker iria direto ao fd 2 do processo, fora da captura.
// Module._load(..., true) faz `require.main === module` valer dentro do gate.
const BOOT = `
const fs = require('fs');
const Module = require('module');
const { workerData } = require('worker_threads');
const ler = fs.readFileSync;
fs.readFileSync = function (alvo, ...resto) {
  if (alvo === 0) return resto[0] ? workerData.entrada : Buffer.from(workerData.entrada);
  return ler.call(this, alvo, ...resto);
};
const escrever = fs.writeSync;
fs.writeSync = function (fd, dados, ...resto) {
  if (fd === 2) { process.stderr.write(dados); return Buffer.byteLength(dados); }
  return escrever.call(this, fd, dados, ...resto);
};
// O terminate() do worker so vale quando a chamada sincrona volta: sem limite nela, o processo
// inteiro espera, e a recusa dos outros gates nao sai. A folga deixa o prazo do pai vencer antes.
const cp = require('child_process');
for (const nome of ['spawnSync', 'execFileSync', 'execSync']) {
  const original = cp[nome];
  cp[nome] = function (...args) {
    while (args.length > 1 && args[args.length - 1] == null) args.pop();
    const ultimo = args[args.length - 1];
    const dela = args.length > 1 && !Array.isArray(ultimo) ? args.pop() : {};
    const resta = Math.max(1, workerData.fim - Date.now());
    const limite = dela.timeout > 0 && dela.timeout < resta ? {} : { timeout: resta, killSignal: 'SIGKILL' };
    return original.call(this, ...args, { ...dela, ...limite });
  };
}
Module._load(workerData.arquivo, null, true);
`;

function nomeDoGate(arquivo) {
  return path.basename(arquivo).replace(/\.cjs$/, '');
}

function msgPrazo(nome, prazoMs) {
  return Buffer.from(`despachante: ${nome} estourou o prazo de ${prazoMs} ms\n`);
}

function rodarNoWorker(arquivo, entrada, prazoMs) {
  const nome = nomeDoGate(arquivo);
  return new Promise((resolver) => {
    const partes = [];
    let codigo = null;
    let fimStderr = false;
    let resolvido = false;
    const worker = new Worker(BOOT, {
      eval: true,
      workerData: { entrada, arquivo, fim: Date.now() + prazoMs + FOLGA_SINCRONA_MS },
      env: SHARE_ENV, // a cópia do ambiente diferencia maiúsculas no Windows, e a do processo não
      stderr: true,
      stdout: true,
    });
    const acabar = (forcado) => {
      if (resolvido) return;
      if (!forcado && (codigo === null || !fimStderr)) return;
      resolvido = true;
      clearTimeout(timer);
      resolver({ nome, codigo, stderr: Buffer.concat(partes) });
    };
    const timer = setTimeout(() => {
      if (resolvido) return;
      partes.push(msgPrazo(nome, prazoMs));
      codigo = 1;
      worker.terminate().catch(() => {});
      acabar(true);
    }, prazoMs);
    worker.stdout.resume();
    worker.stderr.on('data', (d) => partes.push(Buffer.isBuffer(d) ? d : Buffer.from(d)));
    worker.stderr.on('end', () => { fimStderr = true; acabar(false); });
    worker.on('error', (err) => {
      partes.push(Buffer.from(String((err && err.stack) || err) + '\n'));
      codigo = 1;
    });
    worker.on('exit', (c) => {
      if (codigo === null) codigo = c;
      acabar(false);
    });
  });
}

function rodarNoProcesso(arquivo, entrada, prazoMs) {
  const nome = nomeDoGate(arquivo);
  return new Promise((resolver) => {
    const partes = [];
    let resolvido = false;
    const filho = spawn(process.execPath, [arquivo], { windowsHide: true });
    const timer = setTimeout(() => {
      if (resolvido) return;
      resolvido = true;
      partes.push(msgPrazo(nome, prazoMs));
      try { filho.kill(); } catch (_) { /* já saiu */ }
      resolver({ nome, codigo: 1, stderr: Buffer.concat(partes) });
    }, prazoMs);
    filho.stdout.resume();
    filho.stderr.on('data', (d) => partes.push(d));
    filho.on('error', (err) => {
      if (resolvido) return;
      resolvido = true;
      clearTimeout(timer);
      partes.push(Buffer.from(String((err && err.stack) || err) + '\n'));
      resolver({ nome, codigo: 1, stderr: Buffer.concat(partes) });
    });
    filho.on('close', (c) => {
      if (resolvido) return;
      resolvido = true;
      clearTimeout(timer);
      resolver({ nome, codigo: c === null ? 1 : c, stderr: Buffer.concat(partes) });
    });
    filho.stdin.on('error', () => {}); // EPIPE de gate que sai sem ler o stdin
    filho.stdin.end(entrada);
  });
}

async function rodarGates(entrada, tabela, opcoes = {}) {
  const modo = opcoes.modo || 'worker';
  const prazoMs = opcoes.prazoMs || PRAZO_GATE_MS;
  let evento;
  try { evento = JSON.parse(entrada); } catch (_) { evento = null; }
  const ferramenta = evento && typeof evento === 'object' ? evento.tool_name : undefined;
  if (typeof ferramenta !== 'string') return { codigo: 0, stderr: Buffer.alloc(0) };

  const escolhidos = tabela.filter((g) => new RegExp('^(?:' + g.matcher + ')$').test(ferramenta));
  const rodar = modo === 'processo' ? rodarNoProcesso : rodarNoWorker;
  const resultados = await Promise.all(escolhidos.map((g) => {
    const arquivo = path.isAbsolute(g.arquivo) ? g.arquivo : path.resolve(RAIZ_PLUGIN, g.arquivo);
    return rodar(arquivo, entrada, Math.min(g.prazoMs || prazoMs, prazoMs));
  }));

  const barraram = resultados.filter((r) => r.codigo === 2);
  const falharam = resultados.filter((r) => r.codigo !== 0 && r.codigo !== 2);
  if (barraram.length > 0) {
    return { codigo: 2, stderr: Buffer.concat(barraram.map((r) => r.stderr)) };
  }
  if (falharam.length > 0) {
    const nomes = falharam.map((r) => r.nome).join(', ');
    return {
      codigo: 1,
      stderr: Buffer.concat([...resultados.map((r) => r.stderr), Buffer.from(`despachante: falhou sem barrar: ${nomes}\n`)]),
    };
  }
  return { codigo: 0, stderr: Buffer.concat(resultados.map((r) => r.stderr)) };
}

function avisoEmJson(stderr) {
  let texto = stderr.toString('utf8').trim();
  if (texto === '') return '';
  if (texto.length > TETO_AVISO) {
    // sem meio par substituto no fim: a API recusa o texto que chega assim
    texto = texto.slice(0, TETO_AVISO).replace(/[\uD800-\uDBFF]$/, '') + '\n[aviso cortado]';
  }
  return JSON.stringify({
    systemMessage: texto,
    hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: texto },
  });
}

module.exports = { rodarGates, PRAZO_GATE_MS };

if (require.main === module) {
  let entrada = '';
  try { entrada = fs.readFileSync(0, 'utf8'); } catch (_) { entrada = ''; }
  const tabela = JSON.parse(fs.readFileSync(path.join(__dirname, 'despachante-gates.json'), 'utf8'));
  const modo = process.env.RAINFOREST_DESPACHANTE_OFF === '1' ? 'processo' : 'worker';
  rodarGates(entrada, tabela, { modo }).then(({ codigo, stderr }) => {
    if (stderr.length === 0) process.exit(codigo);
    const aviso = codigo === 0 ? avisoEmJson(stderr) : '';
    process.stderr.write(stderr, () => {
      if (aviso === '') process.exit(codigo);
      process.stdout.write(aviso, () => process.exit(codigo));
    });
  });
}
