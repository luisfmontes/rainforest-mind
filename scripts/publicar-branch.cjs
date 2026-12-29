#!/usr/bin/env node
/**
 * Publicação conferida do `fechar`. Design
 * docs/rainforest/design/2026-10-13-fechar-push-merge.md, D1 a D6.
 *
 * Por que existe: o passo 5 do `fechar` publicava em prosa, e a sessão declarava
 * "pushado" e "mergeado" pelo texto do CLI. Este script faz as conferências que
 * a prosa pulava: conflito com a base antes do push (merge-tree, fail-closed),
 * HEAD igual ao @{u} depois do push, reaproveitamento de PR aberto e, onde a chave
 * `fechar-mergear` autoriza, espera do CI e confirmação do merge pelo `state` do
 * PR, nunca pela linha de sucesso do `gh`. Nunca roda `gh pr create` nem
 * `gh pr merge` por dentro: isso escaparia do gate-fechar-issue.
 *
 * Uso:
 *   node scripts/publicar-branch.cjs publicar [--base <ref>]
 *   node scripts/publicar-branch.cjs esperar-ci --pr <n>
 *   node scripts/publicar-branch.cjs confirmar-merge --pr <n>
 *
 * Saídas:
 *   0   ok
 *   1   uso (subcomando desconhecido, flag desconhecida, --pr não inteiro positivo)
 *   3   conflito com a base (publicar): nada foi empurrado, arquivos listados
 *   4   push divergiu (recusado, ou HEAD != @{u} depois do push)
 *   5   CI não verde (esperar-ci)
 *   6   merge não confirmado: state fechado sem merge, ou prazo esgotado (confirmar-merge)
 *   7   CI verde mas `fechar-mergear` desligada: merge não autorizado (esperar-ci)
 *   8   repositório sem CI de PR: nenhum workflow do checkout alcança o PR e o PR
 *       não tem check; a evidência é o `verificar` (esperar-ci, #576, #591). A linha diz se o merge está autorizado
 *   9   o GitHub não iniciou o job (cobrança, falta de máquina): nem verde nem
 *       vermelho, e nunca autoriza merge sozinho; rode o workflow aqui (esperar-ci)
 *   69  ambiente: git/gh ausente ou sem auth, falha de rede, remoto não GitHub onde
 *       o subcomando precisa dele, ou saída inesperada do gh. No esperar-ci, também
 *       a espera interrompida sem check vermelho, e a releitura dos checks que falha
 *       (stderr começa por `nao-verificavel:`) (#587)
 *
 * `RFM_MERGE_PRAZO_S` (padrão 60) limita a espera do state em confirmar-merge.
 * `RFM_CI_PRAZO_REGISTRO_S` (padrão 300) e `RFM_CI_SONDA_S` (padrão 10) limitam a
 * espera do registro do run de PR no esperar-ci, antes do --watch (#616).
 */
'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { caminhoExecutavel, executar } = require('../hooks/lib/resolver-executavel.cjs');
const { resolverConfig } = require('../hooks/lib/config.cjs');

const USO = 'uso: node scripts/publicar-branch.cjs publicar [--base <ref>] | esperar-ci --pr <n> | confirmar-merge --pr <n>';
const SUBCOMANDOS = { publicar: ['--base'], 'esperar-ci': ['--pr'], 'confirmar-merge': ['--pr'] };

function git(args) {
  return spawnSync(caminhoExecutavel('git'), args, { encoding: 'utf8', windowsHide: true });
}

function erro(msg, detalhe) {
  process.stderr.write(`${msg}\n`);
  if (detalhe && detalhe.trim()) process.stderr.write(`${detalhe.trim()}\n`);
}

function lerArgs(argv) {
  const [sub, ...resto] = argv;
  if (!Object.prototype.hasOwnProperty.call(SUBCOMANDOS, sub)) return null;
  const permitidas = SUBCOMANDOS[sub];
  const o = {};
  for (let i = 0; i < resto.length; i++) {
    const flag = resto[i];
    const valor = resto[i + 1];
    if (!permitidas.includes(flag) || valor === undefined || valor.startsWith('-')) return null;
    o[flag.slice(2)] = valor;
    i++;
  }
  if (o.pr !== undefined && !/^[1-9]\d*$/.test(o.pr)) return null;
  if (sub !== 'publicar' && o.pr === undefined) return null;
  return { sub, o };
}

function toplevel() {
  const r = git(['rev-parse', '--show-toplevel']);
  return r.status === 0 ? r.stdout.trim() : null;
}

// Lê a URL CRUA do remote, sem expandir insteadOf. `git remote get-url` expande
// insteadOf, e nesta bateria o remoto GitHub é reescrito para um bare local: a
// checagem de "é GitHub?" tem de ver a URL que o repositório declara.
function urlOrigem() {
  const r = git(['config', '--get', 'remote.origin.url']);
  return r.status === 0 ? r.stdout.trim() : null;
}

function exigirGithub() {
  const url = urlOrigem();
  if (url === null) {
    erro('sem remoto origin: este subcomando precisa de um remoto GitHub');
    return 69;
  }
  if (!/github\.com/.test(url)) {
    erro(`remoto não é GitHub (${url}): este subcomando precisa de gh`);
    return 69;
  }
  return 0;
}

function basePadrao() {
  const r = git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  const nome = r.status === 0 ? r.stdout.trim() : '';
  return nome.startsWith('origin/') ? nome.slice('origin/'.length) : 'main';
}

function publicar(argBase) {
  const br = git(['symbolic-ref', '--short', 'HEAD']);
  if (br.status !== 0) {
    erro('HEAD destacado: não há branch para publicar', br.stderr);
    return 69;
  }
  const nome = br.stdout.trim();
  const base = argBase || basePadrao();

  const f = git(['fetch', 'origin', base]);
  if (f.status !== 0) {
    erro(`git fetch origin ${base} falhou: nada foi empurrado`, f.stderr);
    return 69;
  }

  // Fail-closed: só "sem conflito" com exit 0. Exit 1 é conflito; qualquer outro
  // exit é falha do comando, e falha do comando não vira "passou".
  const mt = git(['merge-tree', '--write-tree', '--name-only', 'HEAD', `origin/${base}`]);
  if (mt.status === 1) {
    // Exit 1 também sai de ref que não existe ("not something we can merge"):
    // conflito de verdade imprime o OID da árvore na 1ª linha e ao menos um arquivo.
    const linhas = mt.stdout.split(/\r?\n/);
    const arquivos = [];
    for (const linha of linhas.slice(1)) {
      if (linha.trim() === '') break;
      arquivos.push(linha);
    }
    if (!/^[0-9a-f]{40,64}$/.test((linhas[0] || '').trim()) || arquivos.length === 0) {
      erro(`git merge-tree saiu 1 sem árvore de conflito (origin/${base} não resolve?): nada foi empurrado`, mt.stderr);
      return 69;
    }
    process.stdout.write(`CONFLITO com origin/${base}: a branch ${nome} NAO foi empurrada.\n`);
    for (const a of arquivos) process.stdout.write(`conflito em: ${a}\n`);
    process.stdout.write('Resolva (merge ou rebase de origin/' + base + ') e rode publicar de novo.\n');
    return 3;
  }
  if (mt.status !== 0) {
    erro(`git merge-tree falhou (base origin/${base}): nada foi empurrado`, mt.stderr);
    return 69;
  }

  const p = git(['push', '-u', 'origin', nome]);
  if (p.status !== 0) {
    erro(`push de ${nome} recusado`, p.stderr);
    return 4;
  }

  const h = git(['rev-parse', 'HEAD']);
  const u = git(['rev-parse', '@{u}']);
  if (h.status !== 0 || u.status !== 0 || h.stdout.trim() !== u.stdout.trim()) {
    erro(`HEAD != @{u} depois do push de ${nome}`, `${h.stdout}${u.stdout}${h.stderr}${u.stderr}`);
    return 4;
  }
  process.stdout.write(`publicado: ${nome} em ${h.stdout.trim()}\n`);

  const url = urlOrigem() || '';
  if (!/github\.com/.test(url)) {
    process.stdout.write('PR aberto: n/a (remoto não é GitHub)\n');
    return 0;
  }

  const pr = executar('gh', ['pr', 'list', '--head', nome, '--state', 'open', '--json', 'number', '--jq', '.[0].number']);
  if (pr.status !== 0) {
    erro('gh pr list falhou (gh ausente ou sem auth?): o push já foi feito, o PR não foi conferido', pr.stderr);
    return 69;
  }
  const valor = (pr.stdout || '').trim();
  if (valor === '' || valor === 'null') {
    process.stdout.write('PR aberto: nenhum\n');
    return 0;
  }
  if (/^[1-9]\d*$/.test(valor)) {
    process.stdout.write(`PR aberto: ${valor}\n`);
    return 0;
  }
  erro(`saída inesperada de gh pr list: ${JSON.stringify(valor)}`);
  return 69;
}

// Lê a chave com `resolverConfig().valores`, NÃO com `ligado()`: `ligado()` devolve
// true em erro, e aqui o lado seguro é o merge NÃO autorizado. Erro = false.
function mergeAutorizado() {
  try {
    return resolverConfig({ projeto: toplevel() || undefined }).valores['fechar-mergear'] === true;
  } catch {
    return false;
  }
}

// #591 (D5): um workflow alcança o PR se o texto cita `pull_request` (inclui
// `pull_request_target`) ou tem gatilho `push` que pode disparar na branch do PR.
// Leitura textual conservadora: na dúvida o workflow conta, e o caso cai no 5.
// `push` só deixa de contar com filtro `branches:` de nomes fixos DENTRO do bloco
// `push:` — `branches:` de `workflow_run`, de um `with:` ou de comentário não filtra
// o push. `branches-ignore` dispara em toda branch não listada, e glob no valor de
// `branches:` (`["**"]`, `fluxo/?`, `[a-z]`) também: os dois contam como PR, nunca
// viram 8. Forma de fluxo (`on: push`, `on: [push]`, `push: {...}`) também conta.
function alcancaPr(texto) {
  if (/\bpull_request/.test(texto)) return true;
  if (!/\bpush\b/.test(texto)) return false;
  return !pushSoEmNomesFixos(texto);
}

// O push é filtrado só quando o gatilho é legível na forma exata: `on:` de topo
// em bloco, e todo filho direto dele que cita push é `push:` sozinho na linha com
// `branches:` de nomes fixos (sem glob no valor) e sem `branches-ignore` no próprio
// bloco; o `*` de `paths:` não é filtro de branch e não conta. Qualquer outra forma
// (`on: push`, `on: [push]`, `- push`, `push: {}`) dispara em toda branch ou não
// é legível, e um `push:` de `with:`/`env:` nem é filho de `on:`: false, conta.
// Comentário de fim de linha sai antes da leitura.
function pushSoEmNomesFixos(texto) {
  const linhas = texto.split(/\r?\n/).map((l) => l.replace(/\s#.*$/, ''));
  const recuo = (l) => l.match(/^\s*/)[0].length;
  const util = (l) => l.trim() && !/^\s*#/.test(l);
  const iOn = linhas.findIndex((l) => /^["']?on["']?\s*:\s*$/.test(l));
  if (iOn === -1) return false;
  const filhos = [];
  let recuoFilho = null;
  for (let i = iOn + 1; i < linhas.length && !(util(linhas[i]) && recuo(linhas[i]) === 0); i++) {
    if (!util(linhas[i])) continue;
    if (recuoFilho === null) recuoFilho = recuo(linhas[i]);
    if (recuo(linhas[i]) === recuoFilho) filhos.push(i);
  }
  const pushes = filhos.filter((i) => /\bpush\b/.test(linhas[i]));
  if (!pushes.length) return false;
  return pushes.every((i) => {
    if (!/^\s*["']?push["']?\s*:\s*$/.test(linhas[i])) return false;
    const bloco = [];
    for (const l of linhas.slice(i + 1)) {
      if (!util(l)) continue;
      if (recuo(l) <= recuo(linhas[i])) break;
      bloco.push(l);
    }
    const b = bloco.join('\n');
    if (!/\bbranches\s*:/.test(b) || /\bbranches-ignore\s*:/.test(b)) return false;
    // Glob de branch do GitHub: `*`, `?`, `+` e `[...]`, procurados só no valor de
    // `branches:`. O `[` que abre a lista em fluxo (`[main]`) não conta; os itens
    // em bloco vêm nas linhas seguintes, mais recuadas ou no mesmo recuo com `-`.
    const iB = bloco.findIndex((l) => /\bbranches\s*:/.test(l));
    const valor = [bloco[iB].replace(/^.*?\bbranches\s*:\s*\[?/, '')];
    for (const l of bloco.slice(iB + 1)) {
      if (recuo(l) < recuo(bloco[iB]) || (recuo(l) === recuo(bloco[iB]) && !/^\s*-/.test(l))) break;
      valor.push(l);
    }
    return !/[*?+[]/.test(valor.join('\n'));
  });
}

// Quantos workflows do checkout (`git ls-files`) alcançam PR. Devolve null quando
// não dá para ler (git falhou, arquivo listado ilegível): desconhecido não vira 8.
function workflowsDePr(raiz) {
  const ls = spawnSync(caminhoExecutavel('git'), ['ls-files', '.github/workflows'], {
    cwd: raiz,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (ls.status !== 0) return null;
  const arquivos = (ls.stdout || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => /\.ya?ml$/.test(l));
  let quantos = 0;
  try {
    for (const arq of arquivos) {
      if (alcancaPr(fs.readFileSync(path.join(raiz, arq), 'utf8'))) quantos++;
    }
  } catch {
    return null;
  }
  return quantos;
}

// #616 (D3): o GitHub leva minutos para registrar o run de um PR recém-criado. Com
// workflow de PR no checkout e a lista ainda vazia, sonda `gh pr checks` até vir
// check ou até o prazo. Devolve false no teto: quem chama segue para o --watch de
// hoje, que sai 5 com "no checks reported".
function esperarRegistro(pr) {
  const prazoEnv = Number(process.env.RFM_CI_PRAZO_REGISTRO_S);
  const prazoS = prazoEnv > 0 ? prazoEnv : 300;
  const sondaEnv = Number(process.env.RFM_CI_SONDA_S);
  const sondaS = sondaEnv > 0 ? sondaEnv : 10;
  const fim = Date.now() + prazoS * 1000;
  let avisado = false;

  for (;;) {
    const lida = executar('gh', ['pr', 'checks', String(pr), '--json', 'name,bucket']);
    let lista;
    try {
      lista = JSON.parse(lida.stdout);
    } catch {
      lista = null;
    }
    if (Array.isArray(lista) && lista.length > 0) return true;
    const resta = fim - Date.now();
    if (resta <= 0) return false;
    if (!avisado) {
      process.stdout.write(`aguardando o GitHub registrar o CI do PR ${pr} (até ${prazoS} s)\n`);
      avisado = true;
    }
    esperar(Math.min(sondaS * 1000, resta));
  }
}

// Job que o GitHub não chegou a iniciar sai como `fail` (cobrança) ou `cancel`
// (falta de máquina), igual a teste quebrado. Só vale como não iniciado com as duas
// provas: a estrutura (nenhum passo, nenhum runner) e o motivo dado pelo GitHub. A
// estrutura sozinha não basta: job cancelado na fila por push novo, ou recusado por
// expressão inválida no workflow, também não tem passo.
const MOTIVO_NAO_INICIADO = /^The job was not (started because|acquired by Runner)/;

function lerJson(args) {
  const r = executar('gh', args);
  if (r.status !== 0) return null;
  try {
    return JSON.parse(r.stdout);
  } catch {
    return null;
  }
}

// Devolve o motivo do GitHub, ou null: qualquer leitura que falha segue vermelha.
function motivoNaoIniciado(check) {
  const m = /^https:\/\/[^/]+\/([\w.-]+\/[\w.-]+)\/actions\/runs\/\d+\/job\/(\d+)$/.exec(check.link || '');
  if (!m) return null;
  const job = lerJson(['api', `repos/${m[1]}/actions/jobs/${m[2]}`]);
  if (!job || !Array.isArray(job.steps) || job.steps.length > 0 || job.runner_id !== 0) return null;
  const notas = lerJson(['api', `repos/${m[1]}/check-runs/${m[2]}/annotations`]);
  if (!Array.isArray(notas)) return null;
  const nota = notas.find((n) => MOTIVO_NAO_INICIADO.test((n && n.message) || ''));
  return nota ? nota.message : null;
}

// Decide o exit de quem não está verde: 9 só se TODOS não iniciaram; senão 5.
function sairNaoVerde(pr, naoVerdes, detalhe) {
  const motivos = naoVerdes.map(motivoNaoIniciado);
  if (motivos.every(Boolean)) {
    erro(`CI não iniciou no PR ${pr}: o GitHub não rodou nenhum passo destes jobs. Não é verde nem defeito do código`);
    naoVerdes.forEach((c, i) => erro(`  ${c.name} (workflow ${c.workflow || '?'}): ${motivos[i]}`));
    erro('rode aqui, no HEAD do PR, os comandos de cada workflow citado e cole a saída; sem ela verde, não mergeie. O que esta máquina não roda, reenvie com gh run rerun <run> --failed');
    return 9;
  }
  erro(`CI não verde no PR ${pr}${detalhe}: ${naoVerdes.map((c) => `${c.name} (${c.bucket})`).join(', ')}`);
  return 5;
}

function esperarCi(pr) {
  const sem = exigirGithub();
  if (sem !== 0) return sem;

  const auth = executar('gh', ['auth', 'status']);
  if (auth.status !== 0) {
    erro('gh ausente ou sem auth: não dá para acompanhar o CI', auth.stderr);
    return 69;
  }

  // Repositório sem CI de PR (#576, #591): "no checks reported" ali não é CI
  // vermelho, é CI ausente, e a evidência é o `verificar`. Só vale com os
  // workflows do checkout dizendo zero que alcançam PR E o PR sem check; leitura
  // que falha (null) segue o caminho de sempre, onde ausência de check é não verde.
  const workflows = workflowsDePr(toplevel());
  const semCiDePr = workflows === 0;
  if (semCiDePr) {
    const lidosSem = executar('gh', ['pr', 'checks', String(pr), '--json', 'name,bucket']);
    let semChecks = false;
    try {
      const lista = JSON.parse(lidosSem.stdout);
      semChecks = Array.isArray(lista) && lista.length === 0;
    } catch {
      semChecks = /no checks reported/i.test(`${lidosSem.stdout || ''}${lidosSem.stderr || ''}`);
    }
    if (semCiDePr && semChecks) {
      const quem = mergeAutorizado()
        ? `merge autorizado — rode gh pr merge ${pr} --squash`
        : 'fechar-mergear desligada — pare no PR aberto';
      process.stdout.write(`repositório sem CI de PR (nenhum workflow alcança PR, PR ${pr} sem check): a evidência é o verificar; ${quem}\n`);
      return 8;
    }
  }

  // Workflow de PR (ou leitura que falhou, null): espera o registro antes do --watch.
  // O retorno não muda o caminho: com false, o --watch de hoje decide (5 se nada registrou).
  if (workflows !== 0) esperarRegistro(pr);
  const checks = executar('gh', ['pr', 'checks', String(pr), '--watch', '--interval', '20'], { stdio: 'inherit' });
  if (checks.status !== 0) {
    // #587 (D4): o --watch saiu ≠ 0 e o stderr dele não chega aqui (stdio inherit).
    // A decisão é pelo estado relido, não pelo texto do erro: fail/cancel → 5;
    // leitura ilegível ou espera interrompida (pending/pass) → 69 nao-verificavel.
    const relido = executar('gh', ['pr', 'checks', String(pr), '--json', 'name,bucket,link,workflow']);
    let relidos;
    try {
      relidos = JSON.parse(relido.stdout);
      if (!Array.isArray(relidos)) throw new Error('nao e lista');
    } catch {
      // O gh real, com o PR sem check, sai 1 com stdout vazio e "no checks
      // reported" no stderr — não devolve `[]`. Isso é CI que não reportou: 5.
      if (/no checks reported/i.test(`${relido.stdout || ''}${relido.stderr || ''}`)) {
        erro(`CI não verde no PR ${pr} (gh pr checks saiu ${checks.status}; "no checks reported" conta como não verde)`);
        return 5;
      }
      erro(`nao-verificavel: CI do PR ${pr} não pôde ser lido (gh pr checks saiu ${checks.status}; releitura sem JSON)`, relido.stderr);
      return 69;
    }
    if (relidos.some((c) => c.bucket === 'fail' || c.bucket === 'cancel')) {
      return sairNaoVerde(pr, relidos.filter((c) => c.bucket !== 'pass' && c.bucket !== 'skipping'), ` (gh pr checks saiu ${checks.status})`);
    }
    if (relidos.length) {
      erro(`nao-verificavel: espera do CI do PR ${pr} interrompida (gh pr checks saiu ${checks.status}); nenhum check falhou, mas nem todos concluíram`);
      return 69;
    }
    erro(`CI não verde no PR ${pr} (gh pr checks saiu ${checks.status}; "no checks reported" conta como não verde)`);
    return 5;
  }

  // O exit 0 do `gh pr checks` não prova verde: o gh 2.96 sai 0 com um check
  // CANCELLED (bucket `cancel`, impresso como `fail`), e um shard que estourou o
  // timeout-minutes virou "CI verde: merge autorizado" no PR #537. Só `pass` e
  // `skipping` contam; qualquer outro bucket, ou leitura que falha, não é verde.
  const lidos = executar('gh', ['pr', 'checks', String(pr), '--json', 'name,bucket,link,workflow']);
  let naoVerdes;
  try {
    const lista = JSON.parse(lidos.stdout);
    if (!Array.isArray(lista) || lista.length === 0) throw new Error('lista vazia');
    naoVerdes = lista.filter((c) => c.bucket !== 'pass' && c.bucket !== 'skipping');
  } catch {
    erro(`CI não verde no PR ${pr}: não deu para ler os checks em JSON`, lidos.stderr);
    return 5;
  }
  if (naoVerdes.length) return sairNaoVerde(pr, naoVerdes, '');

  if (!mergeAutorizado()) {
    process.stdout.write('CI verde: merge não autorizado (fechar-mergear desligada) — pare no PR aberto\n');
    return 7;
  }
  process.stdout.write(`CI verde: merge autorizado — rode gh pr merge ${pr} --squash\n`);
  return 0;
}

function esperar(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function confirmarMerge(pr) {
  const sem = exigirGithub();
  if (sem !== 0) return sem;

  const prazoEnv = Number(process.env.RFM_MERGE_PRAZO_S);
  const prazoS = prazoEnv > 0 ? prazoEnv : 60;
  const fim = Date.now() + prazoS * 1000;
  let ultimo = null;

  for (;;) {
    const v = executar('gh', ['pr', 'view', pr, '--json', 'state']);
    if (v.status !== 0) {
      erro(`gh pr view ${pr} falhou`, v.stderr);
      return 69;
    }
    let estado;
    try {
      estado = JSON.parse(v.stdout).state;
    } catch {
      erro(`saída ilegível de gh pr view: ${JSON.stringify(v.stdout)}`);
      return 69;
    }
    ultimo = estado;
    if (estado === 'MERGED') {
      process.stdout.write(`merge confirmado: PR ${pr} MERGED\n`);
      return 0;
    }
    if (estado === 'CLOSED') {
      process.stdout.write(`PR ${pr} fechado sem merge\n`);
      return 6;
    }
    const resta = fim - Date.now();
    if (resta <= 0) {
      process.stdout.write(`state do PR ${pr} não virou MERGED em ${prazoS} s (último: ${ultimo})\n`);
      return 6;
    }
    esperar(Math.min(5000, resta));
  }
}

function main(argv) {
  const lido = lerArgs(argv);
  if (!lido) {
    process.stderr.write(`${USO}\n`);
    return 1;
  }
  if (toplevel() === null) {
    erro('não é repositório git');
    return 69;
  }
  if (lido.sub === 'publicar') return publicar(lido.o.base);
  if (lido.sub === 'esperar-ci') return esperarCi(lido.o.pr);
  return confirmarMerge(lido.o.pr);
}

process.exitCode = main(process.argv.slice(2));
