#!/usr/bin/env node
// Bateria da #793, itens 1 e 3 (design 2026-12-18-abertura-fora-git).
// D1: com o cwd fora de repo git, a regra 11 vira uma linha e a elaboração inteira dela sai do mod.
// D4/D5: o aviso de revisão vencida só sai no repositório do próprio plugin.
// #793 item 2 (design 2026-12-18-formato-claude-md): o núcleo da regra 1 diz que o formato do CLAUDE.md vence.
// 2026-12-21-orquestrador-despacha: o núcleo da regra 10 conta chamadas.
// Roda a função pura de hooks/lib/contexto-sessao.cjs e o hook real hooks/foco-session-start.cjs.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { caminhoExecutavel } = require('./lib/resolver-executavel.cjs');

const RAIZ = path.resolve(__dirname, '..');
const lib = require(path.join(RAIZ, 'hooks', 'lib', 'contexto-sessao.cjs'));
const SKILL = fs.readFileSync(path.join(RAIZ, 'skills', 'rainforest-mind', 'SKILL.md'), 'utf8');

let ok = 0;
let falhas = 0;
function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log(`ok   ${nome}`); }
  else { falhas++; console.log(`FALHA ${nome}${detalhe ? ` — ${detalhe}` : ''}`); }
}

const base = { skillText: SKILL, focoText: '', foco: false, root: '/raiz', caminhoSkill: '/raiz/skills/rainforest-mind/SKILL.md' };
const ONZE_INTEIRA = '**11. Worktree: isolado';

// Função pura: núcleo
const fora = lib.montarContexto({ ...base, foraDeGit: true });
checa('fora de git: núcleo da 11 vira a linha da D1',
  fora.includes(lib.LINHA_REGRA_11_FORA_DE_GIT) && !fora.includes(ONZE_INTEIRA));
checa('fora de git: regra 10 fica', fora.includes('**10. Agentes baratos'));

// Função pura: destino mod
const elaboracoes = [{ n: 12, texto: '# R12 marca' }, { n: 11, texto: '# R11 marca' }];
const foraMod = lib.montarContexto({ ...base, foraDeGit: true, destino: 'mod', tetosMod: {}, elaboracoes });
checa('fora de git no mod: elaboração da 11 sai',
  !foraMod.includes('R11 marca') && foraMod.includes('R12 marca') && /Elaboração inteira das regras 12\n/.test(foraMod),
  (foraMod.match(/Elaboração inteira das regras [^\n]*/) || ['(sem cabeçalho)'])[0]);

// Função pura: dentro de git, nada muda
checa('dentro de git: igual a sem o parâmetro',
  lib.montarContexto({ ...base, foraDeGit: false }) === lib.montarContexto(base)
  && lib.montarContexto(base).includes(ONZE_INTEIRA));

// avisoDeRevisao
const DIA = 86400000;
const agora = Date.parse('2026-12-18T12:00:00Z');
const skillCom = (diasAtras) => `Última revisão: ${new Date(agora - diasAtras * DIA).toISOString().slice(0, 10)}. Revisar.`;
checa('revisão vencida no repo do plugin avisa', lib.avisoDeRevisao(skillCom(200), agora, true).includes('não é revisada há'));
checa('revisão vencida fora do repo do plugin cala', lib.avisoDeRevisao(skillCom(200), agora, false) === '');
checa('revisão em dia não avisa', lib.avisoDeRevisao(skillCom(10), agora, true) === '');

// ehRepoDoPlugin e hook real
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rfm-fora-git-'));
try {
  const comPlugin = path.join(tmp, 'com-plugin');
  fs.mkdirSync(path.join(comPlugin, '.claude-plugin'), { recursive: true });
  fs.mkdirSync(path.join(comPlugin, 'a', 'b'), { recursive: true });
  fs.writeFileSync(path.join(comPlugin, '.claude-plugin', 'plugin.json'), '{"name":"rainforest-mind"}');
  const outro = path.join(tmp, 'outro');
  fs.mkdirSync(path.join(outro, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(outro, '.claude-plugin', 'plugin.json'), '{"name":"outro"}');
  const vazio = path.join(tmp, 'vazio');
  fs.mkdirSync(vazio);

  checa('manifesto rainforest-mind é o repo do plugin', lib.ehRepoDoPlugin(comPlugin) === true);
  checa('subpasta do repo do plugin também é', lib.ehRepoDoPlugin(path.join(comPlugin, 'a', 'b')) === true);
  checa('manifesto de outro plugin não é', lib.ehRepoDoPlugin(outro) === false);
  checa('pasta sem manifesto não é', lib.ehRepoDoPlugin(vazio) === false);

  // Hook real, com raiz de dados e config do harness em caixa de areia.
  const raizDados = path.join(tmp, 'raiz');
  const cfg = path.join(tmp, 'cfg');
  fs.mkdirSync(raizDados);
  fs.mkdirSync(cfg);
  fs.writeFileSync(path.join(cfg, 'settings.json'), '{}');
  function abertura(projeto) {
    const env = { ...process.env, CLAUDE_PROJECT_DIR: projeto, RFM_ROOT: raizDados, CLAUDE_CONFIG_DIR: cfg, RFM_SETTINGS_PATH: path.join(cfg, 'settings.json') };
    delete env.WHATSAPP_API_BASE_URL;
    const r = spawnSync(process.execPath, [path.join(RAIZ, 'hooks', 'foco-session-start.cjs')], { env, input: '', encoding: 'utf8', windowsHide: true, timeout: 60000 });
    try { return JSON.parse(r.stdout).hookSpecificOutput.additionalContext; } catch { return `SEM_CONTEXTO status=${r.status} stderr=${r.stderr}`; }
  }

  const git = spawnSync(caminhoExecutavel('git'), ['-C', vazio, 'rev-parse', '--git-dir'], { encoding: 'utf8', windowsHide: true });
  if (git.status === 0) {
    console.log(`(pulado: hook fora de git traz a linha da D1, porque ${vazio} está dentro de um repo git)`);
  } else {
    const t = abertura(vazio);
    checa('hook fora de git traz a linha da D1',
      t.includes(lib.LINHA_REGRA_11_FORA_DE_GIT) && !t.includes(ONZE_INTEIRA) && t.includes('**10.'), t.slice(0, 200));
  }
  const dentro = abertura(RAIZ);
  checa('hook dentro de git traz a 11 inteira', dentro.includes(ONZE_INTEIRA), dentro.slice(0, 200));
  const regra1 = (dentro.split('**1. Responder tudo')[1] || '').split('**2.')[0];
  checa('hook traz a precedência do CLAUDE.md no núcleo da regra 1', regra1.includes('vence o desta e o da 16'), regra1.slice(0, 300) || '(regra 1 ausente)');
  const regra10 = (dentro.split('**10. Agentes baratos')[1] || '').split('**11.')[0];
  checa('hook traz as 8+ chamadas no núcleo da regra 10', regra10.includes('**8+ chamadas**') && regra10.includes('**3.000+ tokens**'), regra10.slice(0, 300) || '(regra 10 ausente)');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
