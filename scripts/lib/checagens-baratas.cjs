'use strict';
// Checagens baratas do CI, rodadas pelo `marcar --estagio verificar --status ok`
// (docs/rainforest/design/2026-12-04-verificar-baratas.md, D1 e D2). São as três
// que o CI roda antes das baterias (.github/workflows/baterias.yml e
// scripts/varrer-baterias.sh): elas custam segundos, e o PR que as falha sobe
// para o CI só para cair em 20 a 27 minutos.
//
// Só roda no repositório que tem esse CI: sem `.github/workflows/baterias.yml`
// na raiz, devolve null sem rodar nada. Cada script só roda se existir em
// `<raiz>/scripts/`. Quem chama decide o que fazer com a recusa.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { caminhoExecutavel } = require(path.join(__dirname, '..', '..', 'hooks', 'lib', 'resolver-executavel.cjs'));

const LINHAS_DE_SAIDA = 20;

function mergeBase(raiz) {
  // git pelo caminho absoluto (Issue #392, testa-git-por-nome). Sem git no PATH, sem base: o
  // conferir-caixas roda só com --raiz, como o varrer-baterias.sh sem origin/main.
  let git;
  try { git = caminhoExecutavel('git'); } catch (_) { return null; }
  const m = spawnSync(git, ['merge-base', 'HEAD', 'origin/main'], { cwd: raiz, encoding: 'utf8', windowsHide: true });
  if (m.status !== 0) return null;
  const base = (m.stdout || '').trim();
  return base || null;
}

function rodarChecagensBaratas({ raiz }) {
  if (!fs.existsSync(path.join(raiz, '.github', 'workflows', 'baterias.yml'))) return null;
  const base = mergeBase(raiz);
  const checagens = [
    { nome: 'conferir-versao', args: [] },
    { nome: 'conferir-glossario', args: ['--exigir', '--caminhos'] },
    { nome: 'conferir-caixas', args: ['--raiz', raiz].concat(base ? ['--base', base] : []) },
  ];
  for (const c of checagens) {
    const script = path.join(raiz, 'scripts', `${c.nome}.cjs`);
    if (!fs.existsSync(script)) continue;
    const r = spawnSync(process.execPath, [script, ...c.args], { cwd: raiz, encoding: 'utf8', windowsHide: true, timeout: 120000 });
    if (r.status !== 0) {
      const saida = `${r.stdout || ''}${r.stderr || ''}`.replace(/\s+$/, '').split('\n').slice(-LINHAS_DE_SAIDA).join('\n');
      return `RECUSADO: checagem barata do CI falhou: node scripts/${c.nome}.cjs ${c.args.join(' ')}\n${saida}`;
    }
  }
  return null;
}

module.exports = { rodarChecagensBaratas };
