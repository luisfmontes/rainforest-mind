#!/usr/bin/env node
// @categoria: sensor
/**
 * Descobre o território do repositório e imprime o bloco de UM estágio do fluxo.
 *
 * Uso: node scripts/territorio.cjs estagio <nome> [--raiz <repo>] [--json]
 * (--json: itens do estagio como dados, sem resolver variaveis; exit 0 sempre que resolve)
 *
 * POR QUE EXISTE. Um território (conjunto de ferramentas e agentes de uma linguagem
 * ou domínio) vive em plugin próprio e declara, num `territorio.json`, o que cada
 * estágio do fluxo deve usar. A injeção por hook de abertura é cortada pelo teto de
 * entrega do harness, então cada skill de estágio chama este script e lê o bloco
 * impresso — script verificável por exit code, não prosa que o modelo pode ignorar.
 *
 * Saídas: 0 = bloco impresso ou `sem territorio`; 2 = contrato violado (território do
 * repositório com versao_contrato != 0 ou ilegível, ou apontamento para território
 * inexistente). Plugin inválido que não casa com o repositório: aviso em stderr, segue.
 * Sem território, nada muda para o repositório: imprime `sem territorio` e sai 0.
 *
 * Variáveis (D6, D7): `{arquivo}` vem de --arquivo; as demais, de
 * ~/.rainforest/territorios/<nome>.json. Variável usada sem valor: exit 3.
 * Itens (D5): agente ou skill `<plugin>:<nome>` de plugin ausente ou desabilitado é
 * indisponível — opcional vira `aviso:` e exit 0; obrigatório sai 2.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
// A descoberta e a resolução do mapa moram na lib, usada também pelos hooks (condução).
const { pluginsDisponiveis, descobrirCandidatos, lerApontamento, resolver } = require('../hooks/lib/territorio.cjs');

function falha(msg) {
  console.error(msg);
  process.exit(2);
}

function indisponivel(tipo, disponiveis) {
  const i = tipo.indexOf(':');
  return i > 0 && !disponiveis.has(tipo.slice(0, i));
}

// --json: itens do estagio como dados, sem resolver variaveis e sem falhar por item
// indisponivel ou variavel faltando (quem le decide). Interface estavel para o estado.cjs.
function imprimirJson(manifesto, estagio) {
  const e = ((manifesto && manifesto.estagios) || {})[estagio] || {};
  const disponiveis = pluginsDisponiveis();
  const itens = [];
  for (const a of e.agentes || []) itens.push({ classe: 'agente', id: a.tipo, obrigatorio: a.obrigatorio === true, disponivel: !indisponivel(a.tipo, disponiveis) });
  for (const m of e.mcp || []) itens.push({ classe: 'mcp', id: m.tool, obrigatorio: m.obrigatorio === true, quem: m.quem === 'agente' ? 'agente' : 'orquestrador', disponivel: true });
  for (const s of e.skills || []) itens.push({ classe: 'skill', id: s, obrigatorio: false, disponivel: !indisponivel(s, disponiveis) });
  for (const c of e.comandos || []) itens.push({ classe: 'comando', id: c.id, obrigatorio: c.obrigatorio === true, disponivel: true });
  console.log(JSON.stringify({ territorio: manifesto ? manifesto.nome : null, itens }));
}

// {arquivo} vem do repo em que se trabalha (nome de arquivo pode ser de terceiro) e a linha
// impressa e executada pela skill: sem aspas, `x$(cmd).prw` vira injecao de comando. Nome so
// com caracteres seguros sai cru; o resto vai entre aspas simples POSIX. As variaveis do
// config local sao do proprio usuario e entram como fragmento de comando, sem aspas.
function citarShell(v) {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(v) ? v : "'" + v.split("'").join("'\\''") + "'";
}

function imprimirEstagio(manifesto, estagio, arquivo) {
  const e = (manifesto.estagios || {})[estagio];
  const disponiveis = pluginsDisponiveis();
  const comandos = (e && e.comandos) || [];
  for (const a of (e && e.agentes) || []) {
    if (a.obrigatorio === true && indisponivel(a.tipo, disponiveis)) falha(`agente obrigatorio indisponivel: ${a.tipo}`);
  }
  const arquivoLocal = path.join(os.homedir(), '.rainforest', 'territorios', `${manifesto.nome}.json`);
  let valores = null;
  try {
    valores = JSON.parse(fs.readFileSync(arquivoLocal, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') falha(`config local ilegivel em ${arquivoLocal}: ${err.message}`);
  }
  const usadas = new Set();
  for (const c of comandos) for (const m of c.comando.matchAll(/\{(\w+)\}/g)) if (m[1] !== 'arquivo') usadas.add(m[1]);
  const faltando = [...usadas].filter((v) => !valores || typeof valores[v] !== 'string' || !valores[v].trim());
  if (faltando.length) { console.error(`variavel sem valor em ${arquivoLocal}: ${faltando.join(', ')}`); process.exit(3); }
  console.log(`territorio: ${manifesto.nome}`);
  if (!e) {
    console.log('estagio sem declaracao');
    return;
  }
  if (e.modo) console.log(`modo: ${e.modo}`);
  for (const a of e.agentes || []) {
    if (indisponivel(a.tipo, disponiveis)) {
      console.log(`aviso: agente ${a.tipo} indisponivel, papel padrao do rainforest`);
      continue;
    }
    console.log(`agente: ${a.tipo} obrigatorio=${a.obrigatorio === true} mcp=${a.mcp || 'orquestrador'}`);
  }
  for (const m of e.mcp || []) {
    console.log(`mcp: ${m.tool} quem=${m.quem || 'orquestrador'} obrigatorio=${m.obrigatorio === true}`);
  }
  for (const s of e.skills || []) {
    console.log(indisponivel(s, disponiveis) ? `aviso: skill ${s} indisponivel, papel padrao do rainforest` : `skill: ${s}`);
  }
  for (const c of comandos) {
    const cmd = c.comando.replace(/\{(\w+)\}/g, (m, v) => (v === 'arquivo' ? (arquivo === undefined ? m : citarShell(arquivo)) : valores[v]));
    console.log(`comando: ${c.id} ${cmd} obrigatorio=${c.obrigatorio === true}`);
  }
}

function main() {
  const [sub, estagio, ...resto] = process.argv.slice(2);
  if (sub !== 'estagio' || !estagio) {
    console.error('uso: territorio.cjs estagio <nome> [--raiz <repo>] [--arquivo <caminho>]');
    process.exit(1);
  }
  const i = resto.indexOf('--raiz');
  const raiz = path.resolve(i >= 0 && resto[i + 1] ? resto[i + 1] : process.cwd());
  const j = resto.indexOf('--arquivo');
  const arquivo = j >= 0 ? resto[j + 1] : undefined;
  const candidatos = descobrirCandidatos();
  const apontado = lerApontamento(raiz);
  const t = resolver(candidatos, raiz, apontado);
  if (!t && apontado) falha(`territorio apontado em .rainforest/territorio nao existe: ${apontado}`);
  if (t && t.invalido) falha(`plugin ${t.plugin}: ${t.invalido}`);
  if (resto.includes('--json')) {
    imprimirJson(t ? t.manifesto : null, estagio);
    return;
  }
  if (!t) {
    console.log('sem territorio');
    return;
  }
  imprimirEstagio(t.manifesto, estagio, arquivo);
}

main();
