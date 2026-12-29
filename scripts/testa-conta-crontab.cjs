#!/usr/bin/env node
'use strict';
// rainforest-gate: dados-de-exemplo — credenciais FALSAS (falso-*), e-mails exemplo.invalid; nenhum valor real.
// Bateria do vigia de conta pelo crontab (scripts/conta.cjs, plano 2026-12-28-rainforest-linux, tarefa 4).
// Uso: node scripts/testa-conta-crontab.cjs
//
// O crontab é um script falso (RFM_CONTA_CRONTAB) que guarda o texto num arquivo da caixa; o crontab real
// nunca roda, em sistema nenhum. Cada caso tem a própria caixa em mkdtemp, com pastas e reservas falsas.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const CONTA = path.join(__dirname, 'conta.cjs');
const MARCA = '# rainforest-vigia-de-conta';
const RAIZ = fs.mkdtempSync(path.join(os.tmpdir(), 'conta-crontab-'));
process.on('exit', () => fs.rmSync(RAIZ, { recursive: true, force: true }));

const FALSO = path.join(RAIZ, 'crontab-falso.cjs');
fs.writeFileSync(FALSO, `
const fs = require('fs');
const arq = process.env.RFM_FALSO_CRONTAB;
const op = process.argv[2];
fs.appendFileSync(arq + '.chamadas', op + '\\n');
if (op === '-l') {
  if (process.env.RFM_FALSO_ERRO) { process.stderr.write(process.env.RFM_FALSO_ERRO + '\\n'); process.exit(1); }
  if (!fs.existsSync(arq)) { process.stderr.write('no crontab for fulano\\n'); process.exit(1); }
  process.stdout.write(fs.readFileSync(arq));
} else if (op === '-') {
  if (process.env.RFM_FALSO_RECUSA) { process.stderr.write('errors in crontab file\\n'); process.exit(1); }
  fs.writeFileSync(arq, fs.readFileSync(0));
} else process.exit(9);
`);

let ok = 0;
let falhou = 0;
function caso(nome, fn) {
  try { fn(); ok += 1; console.log(`ok   ${nome}`); } catch (e) { falhou += 1; console.log(`FALHA ${nome}: ${e.message}`); }
}
function igual(veio, esperado, oque) {
  if (veio !== esperado) throw new Error(`${oque}: esperava ${JSON.stringify(esperado)}, veio ${JSON.stringify(veio)}`);
}
function verdade(v, oque) { if (!v) throw new Error(oque); }

let n = 0;
/** Caixa com as duas reservas; `inicial` é o crontab que já existe (null = nenhum). */
function caixa(inicial) {
  const d = path.join(RAIZ, `c${n += 1}`);
  const escrever = (rel, obj) => {
    const arq = path.join(d, rel);
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, JSON.stringify(obj));
  };
  const VIDA = 4102444800000;
  const cred = (t) => ({ claudeAiOauth: { accessToken: t, refreshToken: `${t}-refresh`, expiresAt: VIDA, refreshTokenExpiresAt: VIDA, scopes: ['user:inference'], subscriptionType: 'max', rateLimitTier: 'default_claude_max_20x' } });
  const conta = (nome, fim) => ({ oauthAccount: { accountUuid: `00000000-0000-0000-0000-00000000000${fim}`, emailAddress: `${nome}@exemplo.invalid`, organizationUuid: '00000000-0000-0000-0000-000000000000', displayName: `Conta Falsa ${nome}` }, projects: {} });
  escrever('trabalho/.claude/.credentials.json', cred('falso-team-pasta'));
  escrever('trabalho/.claude.json', conta('team', 'a'));
  escrever('pessoal/.claude-personal/.credentials.json', cred('falso-pessoal-pasta'));
  escrever('pessoal/.claude-personal/.claude.json', conta('pessoal', 'b'));
  escrever('dados/contas/reserva-team.json', cred('falso-team-reserva'));
  escrever('dados/contas/reserva-pessoal.json', cred('falso-pessoal-reserva'));
  escrever('dados/contas/estado.json', { automatico: false });
  const crontab = path.join(d, 'crontab.txt');
  if (inicial !== null) fs.writeFileSync(crontab, inicial);
  const env = { ...process.env };
  delete env.RFM_CONTA_SCHTASKS;
  delete env.RFM_ROOT;
  Object.assign(env, {
    RFM_TEST: '1',
    RFM_CONTA_PASTA_TRABALHO: path.join(d, 'trabalho', '.claude'),
    RFM_CONTA_PASTA_PESSOAL: path.join(d, 'pessoal', '.claude-personal'),
    RFM_CONTA_CLAUDE_JSON: path.join(d, 'trabalho', '.claude.json'),
    RFM_CONTA_DADOS: path.join(d, 'dados'),
    RFM_CONTA_API: 'http://127.0.0.1:9',
    RFM_CONTA_CRONTAB: FALSO,
    RFM_FALSO_CRONTAB: crontab,
  });
  return {
    cli: (args, mais = {}) => {
      const r = spawnSync(process.execPath, [CONTA, ...args], { env: { ...env, ...mais }, encoding: 'utf8' });
      return { codigo: r.status, saida: r.stdout + r.stderr, stdout: r.stdout };
    },
    ler: () => (fs.existsSync(crontab) ? fs.readFileSync(crontab) : null),
    chamadas: () => (fs.existsSync(crontab + '.chamadas') ? fs.readFileSync(crontab + '.chamadas', 'utf8').trim().split('\n') : []),
  };
}
const doVigia = (texto) => String(texto).split('\n').filter((l) => l.endsWith(MARCA));
// Byte que não é UTF-8 válido, comentário, linha em branco e linha sem quebra no fim.
const ALHEIAS = Buffer.concat([Buffer.from('# do servi\u00e7o\nMAILTO=""\n\n*/5 * * * * /opt/x/sobe.sh "a b" \\% '), Buffer.from([0xe7]), Buffer.from('\n@reboot /opt/y')]);

caso('agendar preserva as linhas que ja estavam', () => {
  const c = caixa(ALHEIAS);
  const r = c.cli(['agendar']);
  igual(r.codigo, 0, `exit de agendar (${r.saida.trim()})`);
  const depois = c.ler();
  verdade(depois.subarray(0, ALHEIAS.length).equals(ALHEIAS), 'as linhas alheias mudaram');
  const resto = depois.subarray(ALHEIAS.length).toString('utf8');
  verdade(/^\n\* \* \* \* \* "[^\n]+" "[^\n]*conta\.cjs" vigiar >\/dev\/null 2>&1 # rainforest-vigia-de-conta\n$/.test(resto), `linha do vigia: ${JSON.stringify(resto)}`);
});

caso('agendar de novo nao duplica', () => {
  const c = caixa(ALHEIAS);
  c.cli(['agendar']);
  const uma = c.ler();
  igual(c.cli(['agendar']).codigo, 0, 'exit da segunda vez');
  verdade(c.ler().equals(uma), 'o crontab mudou na segunda vez');
  igual(doVigia(uma).length, 1, 'linhas do vigia');
});

caso('agendar sem crontab nenhum cria so a linha do vigia', () => {
  const c = caixa(null);
  igual(c.cli(['agendar']).codigo, 0, 'exit');
  const linhas = c.ler().toString('utf8').split('\n');
  igual(linhas.length, 2, 'uma linha e a quebra no fim');
  igual(doVigia(c.ler()).length, 1, 'linhas do vigia');
});

caso('desagendar tira so a linha do vigia', () => {
  const c = caixa(Buffer.concat([ALHEIAS, Buffer.from('\n')]));
  c.cli(['agendar']);
  const r = c.cli(['desagendar']);
  igual(r.codigo, 0, `exit de desagendar (${r.saida.trim()})`);
  verdade(c.ler().equals(Buffer.concat([ALHEIAS, Buffer.from('\n')])), 'o crontab não voltou ao que era');
});

caso('desagendar sem vigia sai 1 e nao grava', () => {
  const c = caixa(ALHEIAS);
  const r = c.cli(['desagendar']);
  igual(r.codigo, 1, 'exit');
  verdade(r.saida.includes('crontab não removeu o vigia'), `mensagem: ${r.saida.trim()}`);
  igual(c.chamadas().join(','), '-l', 'chamadas ao crontab');
});

caso('crontab -l que falha por outro motivo nao grava nada', () => {
  for (const comando of ['agendar', 'desagendar']) {
    const c = caixa(ALHEIAS);
    const r = c.cli([comando], { RFM_FALSO_ERRO: 'you (fulano) are not allowed to use this program' });
    igual(r.codigo, 1, `exit de ${comando}`);
    verdade(r.saida.includes('not allowed to use this program'), `${comando} não disse o motivo: ${r.saida.trim()}`);
    igual(c.chamadas().join(','), '-l', `chamadas de ${comando}`);
    verdade(c.ler().equals(ALHEIAS), `${comando} mexeu no crontab`);
  }
});

caso('crontab que recusa a gravacao sai 1 com o motivo', () => {
  const r = caixa(ALHEIAS).cli(['agendar'], { RFM_FALSO_RECUSA: '1' });
  igual(r.codigo, 1, 'exit');
  verdade(r.saida.includes('errors in crontab file') && r.saida.includes('crontab não agendou o vigia'), `mensagem: ${r.saida.trim()}`);
});

caso('agendar --imprimir mostra a linha e nao chama o crontab', () => {
  const c = caixa(ALHEIAS);
  const r = c.cli(['agendar', '--imprimir']);
  igual(r.codigo, 0, 'exit');
  igual(doVigia(r.stdout).length, 1, 'linha do vigia na saída');
  igual(c.chamadas().length, 0, 'chamadas ao crontab');
});

caso('RFM_ROOT vai na linha, com o % escapado', () => {
  const dados = path.join(RAIZ, '100% meus "dados"');
  const linha = caixa(null).cli(['agendar', '--imprimir'], { RFM_ROOT: dados }).stdout;
  const citado = dados.replace(/[\\"]/g, '\\$&').replace('%', '\\%');
  verdade(linha.startsWith(`* * * * * RFM_ROOT="${citado}" "`), `linha: ${linha.trim()}`);
  verdade(!/RFM_ROOT/.test(caixa(null).cli(['agendar', '--imprimir']).stdout), 'sem a variável, a linha não a cita');
});

caso('RFM_CONTA_SCHTASKS manda no ramo mesmo com o crontab falso presente', () => {
  const c = caixa(ALHEIAS);
  const r = c.cli(['agendar', '--imprimir'], { RFM_CONTA_SCHTASKS: FALSO });
  verdade(r.stdout.includes('/Create'), `saída: ${r.stdout.trim()}`);
});

console.log(`\n== placar: ${ok} ok, ${falhou} falha(s) ==`);
process.exit(falhou ? 1 : 0);
