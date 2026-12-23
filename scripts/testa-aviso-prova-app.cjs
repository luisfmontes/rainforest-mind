#!/usr/bin/env node
'use strict';
// Bateria do aviso do verificar sem prova no app (scripts/lib/aviso-prova-app.cjs, plano 2026-12-21, tarefa 2).
// Uso: node scripts/testa-aviso-prova-app.cjs
//
// Cada caso monta uma caixa em mkdtemp, fora do repositório, com o scripts/estado.cjs real
// e as libs que ele carrega, e roda o `marcar` por spawnSync. O aviso sai no stderr; o exit
// e o estado gravado são conferidos em todo caso. Nenhum caso lê o fonte da lib.
// Home e config apontam para dentro da caixa: nunca o ~/.rainforest nem o estado deste repo.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SRC = path.resolve(__dirname, '..');
const SLUG = 'aviso-prova-app';
const LIB = 'scripts/lib/aviso-prova-app.cjs';
const ARQS_BASE = [
  'scripts/estado.cjs',
  'scripts/conferir-fluxo.cjs',
  'scripts/conferir-mutacao.cjs',
  'scripts/conferir-categoria.cjs',
  'scripts/painel-fluxo.cjs',
  'scripts/lib/primeiro-prompt-jsonl.cjs',
  'scripts/lib/extrair-veredito.cjs',
  'scripts/lib/skill-de-app.cjs',
  'hooks/lib/raiz.cjs',
  'hooks/lib/config.cjs',
  'hooks/lib/trava-jsonl.cjs',
  'hooks/lib/resolver-executavel.cjs',
  'hooks/lib/contar-ocorrencias.cjs',
  'hooks/lib/pastas-docs.cjs',
  'hooks/lib/caminho-leve.cjs',
  'hooks/lib/slug-branch.cjs',
  'hooks/lib/caminho-real.cjs',
];
const JSON_EXECUTAR = JSON.stringify({
  comando: 'node script.cjs',
  saida: 'ok',
  mutacao: [{ tarefa: 1, resultado: 'vermelho', fixture: 'caso-1' }],
});
// O comando cita uma peca sensor do repo (conferir-categoria), senão o verificar recusa por fachada.
const VERIF_BASE = { comando: 'node scripts/conferir-categoria.cjs', saida: 'ok' };
const PROVA_COMPLETA = { skill: 'verificar-loja', funcionalidade: 'cadastro de cliente', evidencia: 'evidencia/print.png' };

const caixas = [];
let total = 0;
const falhas = [];

function checar(nome, cond, detalhe) {
  total++;
  if (cond) {
    console.log(`ok   ${nome}`);
  } else {
    falhas.push(nome);
    console.log(`FALHA ${nome} — ${detalhe}`);
  }
}

function novaCaixa({ comLib = true, skills = [] } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aviso-prova-app-'));
  caixas.push(d);
  const arqs = comLib ? [...ARQS_BASE, LIB] : ARQS_BASE;
  for (const rel of arqs) {
    const destino = path.join(d, rel);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.copyFileSync(path.join(SRC, rel), destino);
  }
  fs.mkdirSync(path.join(d, 'home'), { recursive: true });
  fs.writeFileSync(path.join(d, 'FOCO.md'), '');
  fs.mkdirSync(path.join(d, 'evidencia'), { recursive: true });
  fs.writeFileSync(path.join(d, 'evidencia', 'print.png'), 'x');
  for (const nome of skills) {
    const pasta = path.join(d, '.claude', 'skills', nome);
    fs.mkdirSync(pasta, { recursive: true });
    fs.writeFileSync(path.join(pasta, 'SKILL.md'), `---\nname: ${nome}\ndescription: teste\n---\n`);
  }
  spawnSync('git', ['init', '-q'], { cwd: d, encoding: 'utf8', windowsHide: true });
  return d;
}

function ambiente(d) {
  const env = {
    ...process.env,
    RFM_ESTADO_ROOT: d,
    RFM_ROOT: d,
    HOME: path.join(d, 'home'),
    USERPROFILE: path.join(d, 'home'),
    CLAUDE_CONFIG_DIR: path.join(d, 'home', '.claude'),
  };
  delete env.CLAUDE_PROJECT_DIR;
  return env;
}

function rodar(d, args) {
  const r = spawnSync(process.execPath, [path.join(d, 'scripts', 'estado.cjs'), ...args], {
    cwd: d,
    env: ambiente(d),
    encoding: 'utf8',
    windowsHide: true,
  });
  return { rc: r.status, err: r.stderr || '', out: r.stdout || '' };
}

// Fluxo fechado até o estágio anterior ao verificar. Sem arquivo de plano no disco.
function fluxoAte(d) {
  const passos = [
    ['iniciar', '--slug', SLUG],
    ['marcar', '--slug', SLUG, '--estagio', 'design', '--status', 'aprovado'],
    ['marcar', '--slug', SLUG, '--estagio', 'plano', '--status', 'ok'],
    ['exigir', '--slug', SLUG, '--estagio', 'executar'],
    ['marcar', '--slug', SLUG, '--estagio', 'executar', '--status', 'ok', '--json', JSON_EXECUTAR],
    ['marcar', '--slug', SLUG, '--estagio', 'revisar', '--status', 'ok'],
  ];
  let err = '';
  for (const p of passos) {
    const r = rodar(d, p);
    err += r.err;
    if (r.rc !== 0) return { err, falha: `${p.join(' ')} saiu ${r.rc}: ${r.err.trim()}` };
  }
  return { err, falha: null };
}

function verificar(d, extra, status = 'ok', mais = []) {
  return rodar(d, ['marcar', '--slug', SLUG, '--estagio', 'verificar', '--status', status, '--json', JSON.stringify({ ...VERIF_BASE, ...extra }), ...mais]);
}

function statusGravado(d, estagio) {
  const arq = path.join(d, 'docs', 'rainforest', 'estado', `${SLUG}.json`);
  if (!fs.existsSync(arq)) return null;
  const bloco = JSON.parse(fs.readFileSync(arq, 'utf8'))[estagio] || {};
  return bloco.status || null;
}

function cenario(opcoes) {
  const d = novaCaixa(opcoes);
  const f = fluxoAte(d);
  return { d, err: f.err, falhaPreparo: f.falha };
}

const AVISO_SKILL = 'aviso: o projeto tem skill de verificação (.claude/skills/verificar-loja) e o --json veio sem "prova_app"';

// 1. Sem skill no projeto: verificar ok sem prova não avisa.
{
  const { d, falhaPreparo } = cenario({ skills: [] });
  const v = verificar(d, {});
  checar('1 sem skill no projeto, sem prova_app: não avisa e grava ok',
    !falhaPreparo && v.rc === 0 && !v.err.includes('prova_app') && statusGravado(d, 'verificar') === 'ok',
    `preparo=${falhaPreparo} rc=${v.rc} stderr=${v.err.trim()} status=${statusGravado(d, 'verificar')}`);
}

// 2. Skill no projeto e sem prova_app: avisa com o nome da skill e grava ok.
{
  const { d, falhaPreparo } = cenario({ skills: ['verificar-loja'] });
  const v = verificar(d, {});
  checar('2 skill sem prova_app: avisa com o nome da skill e grava ok',
    !falhaPreparo && v.rc === 0 && v.err.includes(AVISO_SKILL) && statusGravado(d, 'verificar') === 'ok',
    `preparo=${falhaPreparo} rc=${v.rc} stderr=${v.err.trim()} status=${statusGravado(d, 'verificar')}`);
}

// 3. prova_app completo: não avisa.
{
  const { d, falhaPreparo } = cenario({ skills: ['verificar-loja'] });
  const v = verificar(d, { prova_app: PROVA_COMPLETA });
  checar('3 prova_app completo: não avisa e grava ok',
    !falhaPreparo && v.rc === 0 && !v.err.includes('prova_app') && statusGravado(d, 'verificar') === 'ok',
    `preparo=${falhaPreparo} rc=${v.rc} stderr=${v.err.trim()} status=${statusGravado(d, 'verificar')}`);
}

// 4. nao_se_aplica com motivo: não avisa.
{
  const { d, falhaPreparo } = cenario({ skills: ['verificar-loja'] });
  const v = verificar(d, { prova_app: { nao_se_aplica: 'só muda documentação' } });
  checar('4 nao_se_aplica com motivo: não avisa',
    !falhaPreparo && v.rc === 0 && !v.err.includes('prova_app') && statusGravado(d, 'verificar') === 'ok',
    `preparo=${falhaPreparo} rc=${v.rc} stderr=${v.err.trim()}`);
}

// 5. nao_se_aplica vazio: avisa, porque o motivo não está escrito.
{
  const { d, falhaPreparo } = cenario({ skills: ['verificar-loja'] });
  const v = verificar(d, { prova_app: { nao_se_aplica: '' } });
  checar('5 nao_se_aplica vazio: avisa prova_app incompleto e grava ok',
    !falhaPreparo && v.rc === 0 && v.err.includes('aviso: prova_app incompleto') && statusGravado(d, 'verificar') === 'ok',
    `preparo=${falhaPreparo} rc=${v.rc} stderr=${v.err.trim()}`);
}

// 6. Evidência que não existe: avisa.
{
  const { d, falhaPreparo } = cenario({ skills: ['verificar-loja'] });
  const v = verificar(d, { prova_app: { ...PROVA_COMPLETA, evidencia: 'evidencia/nao-existe.png' } });
  checar('6 evidencia que não existe: avisa e grava ok',
    !falhaPreparo && v.rc === 0 && v.err.includes('"evidencia" não aponta para arquivo ou pasta que existe') && statusGravado(d, 'verificar') === 'ok',
    `preparo=${falhaPreparo} rc=${v.rc} stderr=${v.err.trim()}`);
}

// 7. Skill que não é a detectada: avisa.
{
  const { d, falhaPreparo } = cenario({ skills: ['verificar-loja'] });
  const v = verificar(d, { prova_app: { ...PROVA_COMPLETA, skill: 'verificar-outra' } });
  checar('7 skill que não é a detectada: avisa e grava ok',
    !falhaPreparo && v.rc === 0 && v.err.includes('"skill" não é uma das detectadas') && statusGravado(d, 'verificar') === 'ok',
    `preparo=${falhaPreparo} rc=${v.rc} stderr=${v.err.trim()}`);
}

// 8. status reprovado: não avisa.
{
  const { d, falhaPreparo } = cenario({ skills: ['verificar-loja'] });
  const v = verificar(d, {}, 'reprovado');
  checar('8 status reprovado: não avisa',
    !falhaPreparo && v.rc === 0 && !v.err.includes('aviso: o projeto tem skill') && statusGravado(d, 'verificar') === 'reprovado',
    `preparo=${falhaPreparo} rc=${v.rc} stderr=${v.err.trim()} status=${statusGravado(d, 'verificar')}`);
}

// 9. Outros estágios (design aprovado, plano, executar, revisar) com skill e sem prova: não avisam.
{
  const { d, err, falhaPreparo } = cenario({ skills: ['verificar-loja'] });
  checar('9 design, plano, executar e revisar com skill: não avisam',
    !falhaPreparo && !err.includes('prova_app'),
    `preparo=${falhaPreparo} stderr=${err.trim()}`);
}

// 10. Sem a lib ao lado (instalação antiga): marcar grava ok sem aviso.
{
  const { d, falhaPreparo } = cenario({ comLib: false, skills: ['verificar-loja'] });
  const v = verificar(d, {});
  checar('10 sem scripts/lib/aviso-prova-app.cjs: grava ok sem aviso',
    !falhaPreparo && v.rc === 0 && !v.err.includes('prova_app') && statusGravado(d, 'verificar') === 'ok',
    `preparo=${falhaPreparo} rc=${v.rc} stderr=${v.err.trim()}`);
}

// 11. Chamada direta da lib: prova_app em lista conta como não-objeto; caminho completo da skill é aceito.
{
  const { avisoProvaApp } = require(path.join(SRC, LIB));
  const d = novaCaixa({ skills: ['verificar-loja'] });
  const comLista = avisoProvaApp({ raiz: d, extra: { prova_app: [] } });
  checar('11a lib: prova_app lista conta como ausente',
    typeof comLista === 'string' && comLista.startsWith('o projeto tem skill de verificação (.claude/skills/verificar-loja)'),
    `retorno=${JSON.stringify(comLista)}`);
  const caminho = avisoProvaApp({ raiz: d, extra: { prova_app: { ...PROVA_COMPLETA, skill: '.claude/skills/verificar-loja' } } });
  checar('11b lib: caminho completo da skill detectada é aceito',
    caminho === null,
    `retorno=${JSON.stringify(caminho)}`);
}

// 12. Lib que lança: a falha vira linha de aviso, e o marcar grava ok do mesmo jeito.
{
  const { d, falhaPreparo } = cenario({ skills: ['verificar-loja'] });
  fs.writeFileSync(path.join(d, LIB), "exports.avisoProvaApp = () => { throw new Error('quebrou aqui'); };\n");
  const v = verificar(d, {});
  checar('12 lib que lança: avisa a falha e grava ok',
    !falhaPreparo && v.rc === 0 && v.err.includes('aviso: conferência de prova_app falhou: quebrou aqui') && statusGravado(d, 'verificar') === 'ok',
    `preparo=${falhaPreparo} rc=${v.rc} stderr=${v.err.trim()} status=${statusGravado(d, 'verificar')}`);
}

// 13. Com --raiz, a skill e a evidência são procuradas na árvore do código, não na do estado.
{
  const codigo = novaCaixa({ skills: ['verificar-loja'] });
  const semProva = cenario({ skills: [] });
  const a = verificar(semProva.d, {}, 'ok', ['--raiz', codigo]);
  checar('13a skill só na árvore de --raiz: avisa e grava ok',
    !semProva.falhaPreparo && a.rc === 0 && a.err.includes(AVISO_SKILL) && statusGravado(semProva.d, 'verificar') === 'ok',
    `preparo=${semProva.falhaPreparo} rc=${a.rc} stderr=${a.err.trim()} status=${statusGravado(semProva.d, 'verificar')}`);

  const comProva = cenario({ skills: ['verificar-loja'] });
  fs.rmSync(path.join(comProva.d, 'evidencia'), { recursive: true, force: true });
  const b = verificar(comProva.d, { prova_app: PROVA_COMPLETA }, 'ok', ['--raiz', codigo]);
  checar('13b evidência só na árvore de --raiz: não avisa e grava ok',
    !comProva.falhaPreparo && b.rc === 0 && !b.err.includes('prova_app') && statusGravado(comProva.d, 'verificar') === 'ok',
    `preparo=${comProva.falhaPreparo} rc=${b.rc} stderr=${b.err.trim()} status=${statusGravado(comProva.d, 'verificar')}`);
}

for (const d of caixas) fs.rmSync(d, { recursive: true, force: true });

console.log(`${total} casos, ${falhas.length} falhas`);
process.exitCode = falhas.length === 0 ? 0 : 1;
