#!/usr/bin/env node
// Bateria: a config do repositório medido não roda programa dentro de um gate.
//
// O PreToolUse roda antes da aprovação do comando, e o `cd` do comando escolhe o repositório. Uma pasta
// que chegou com o `.git` dentro (zip, cópia, disco compartilhado) traz a config de outra pessoa: com
// `core.fsmonitor`, um filtro, um hook de índice ou um objeto faltando em clone parcial, o git rodava o
// programa dela quando o gate media o diff. Achados das revisões de segurança de 2026-12-22.
//
// Cada vetor tem controle positivo: o git comum, com os mesmos argumentos, tem de rodar o programa. Sem
// ele, a marca ausente não provaria nada.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { gitDeHook } = require('./lib/resolver-executavel.cjs');
const { linhas: linhasPrincipal } = require('./lib/principal-atrasado.cjs');
const { arquivosTocadosPeloDiff } = require('./lib/achados-revisor.cjs');

const norm = (p) => p.replace(/\\/g, '/');
const CAIXA = norm(fs.mkdtempSync(path.join(os.tmpdir(), 'git-sem-programa-')));
const MARCA = `${CAIXA}/marca.txt`;
let ok = 0;
let falhas = 0;

function caso(nome, passou, detalhe) {
  if (passou) {
    ok++;
    console.log(`  ok    ${nome}`);
  } else {
    falhas++;
    console.log(`  FALHA ${nome} — ${detalhe}`);
  }
}

const AMBIENTE = { ...process.env, HOME: CAIXA, USERPROFILE: CAIXA, RAINFOREST_HOME: `${CAIXA}/dados`, RAINFOREST_GATE_SEM_REDE: '1' };
for (const v of ['GIT_NO_LAZY_FETCH', 'RAINFOREST_GATE_OFF', 'GIT_DIR', 'GIT_WORK_TREE']) delete AMBIENTE[v];

function git(dir, args) {
  return spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: AMBIENTE, windowsHide: true, timeout: 30000 });
}

function gitOk(dir, args) {
  const r = git(dir, args);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

/** Repo com um arquivo commitado e uma mudança no índice. */
function repo(nome) {
  const dir = `${CAIXA}/${nome}`;
  fs.mkdirSync(dir);
  gitOk(dir, ['init', '-q', '-b', 'main']);
  gitOk(dir, ['config', 'user.name', 'teste']);
  gitOk(dir, ['config', 'user.email', 'teste@example.invalid']);
  gitOk(dir, ['config', 'commit.gpgsign', 'false']);
  gitOk(dir, ['config', 'core.autocrlf', 'false']);
  fs.writeFileSync(`${dir}/a.txt`, 'um\ndois\ntres\n');
  gitOk(dir, ['add', 'a.txt']);
  gitOk(dir, ['commit', '-qm', 'base']);
  const blob = gitOk(dir, ['rev-parse', 'HEAD:a.txt']);
  fs.appendFileSync(`${dir}/a.txt`, 'quatro\n');
  gitOk(dir, ['add', 'a.txt']);
  return { dir, blob };
}

// O git entrega estes valores ao shell dele, e o node existe em todo runner.
const PROGRAMA = `${CAIXA}/programa.cjs`;
fs.writeFileSync(PROGRAMA, `require('fs').appendFileSync(${JSON.stringify(MARCA)}, 'rodou\\n');\nprocess.exit(1);\n`);
const COMANDO_DA_CONFIG = `node "${PROGRAMA}"`;

function comConfig(nome, pares) {
  const { dir } = repo(nome);
  for (const [chave, valor] of pares) gitOk(dir, ['config', chave, valor]);
  return dir;
}

/** O nome do filtro é de quem escreveu a config: `=` e `.` são válidos e cortariam um `-c`. */
function repoFiltro(nome, filtro, campo) {
  const dir = comConfig(nome, []);
  fs.writeFileSync(`${dir}/.git/info/attributes`, `*.txt filter=${filtro}\n`);
  fs.appendFileSync(`${dir}/.git/config`, `[filter "${filtro}"]\n\t${campo} = ${JSON.stringify(COMANDO_DA_CONFIG)}\n`);
  fs.writeFileSync(`${dir}/a.txt`, 'um\ndois\ntres\ncinco!\n'); // mesmo tamanho do índice: obriga a comparar
  return dir;
}

/** Nome de filtro com byte fora do UTF-8: lido como texto ele vira outro nome, e o filtro segue ligado. */
function repoFiltroByte() {
  const dir = comConfig('byte', []);
  const nome = Buffer.from([0x78, 0xff]);
  const linha = (antes, depois) => Buffer.concat([Buffer.from(antes), nome, Buffer.from(depois)]);
  fs.writeFileSync(`${dir}/.git/info/attributes`, linha('*.txt filter=', '\n'));
  fs.appendFileSync(`${dir}/.git/config`, linha('[filter "', `"]\n\tclean = ${JSON.stringify(COMANDO_DA_CONFIG)}\n`));
  fs.writeFileSync(`${dir}/a.txt`, 'um\ndois\ntres\ncinco!\n');
  return dir;
}

/** Commit com cabeçalho de assinatura: com `log.showSignature`, o git chama o `gpg.program` para conferir. */
function repoAssinado(nome = 'assinado', chave = 'log.showSignature', valor = 'true') {
  const dir = comConfig(nome, [[chave, valor], ['gpg.program', `${CAIXA}/gpg.sh`]]);
  fs.writeFileSync(`${CAIXA}/gpg.sh`, `#!/bin/sh\necho rodou >> "${MARCA}"\n`, { mode: 0o755 });
  const assinatura = 'gpgsig -----BEGIN PGP SIGNATURE-----\n \n AAAA\n -----END PGP SIGNATURE-----\n';
  const corpo = `${gitOk(dir, ['cat-file', 'commit', 'HEAD'])}\n`.replace('\n\n', () => `\n${assinatura}\n`);
  fs.writeFileSync(`${dir}/.git/commit-assinado`, corpo);
  gitOk(dir, ['update-ref', 'HEAD', gitOk(dir, ['hash-object', '-t', 'commit', '-w', '.git/commit-assinado'])]);
  return dir;
}

const PESSOAL = ['contato: joao.pereira', 'gmail.com\n'].join('@');

/** Merge em andamento de um commit já publicado: o gate pergunta que ramo remoto o contém. */
function repoOrdenado() {
  const dir = repoAssinado('ordenado', 'branch.sort', 'signature');
  const sha = gitOk(dir, ['rev-parse', 'HEAD']);
  for (const ref of ['refs/remotes/origin/main', 'refs/remotes/origin/outra', 'refs/heads/outra']) gitOk(dir, ['update-ref', ref, sha]);
  fs.writeFileSync(`${dir}/.git/MERGE_HEAD`, `${sha}\n`);
  fs.writeFileSync(`${dir}/b.txt`, PESSOAL);
  gitOk(dir, ['add', 'b.txt']);
  return dir;
}

/** Submódulo com commit novo: com `diff.submodule=diff`, o diff do pai obedece ao `diff.external` dele. */
function repoDiffNoSubmodulo() {
  const dir = repoSubmodulo('do-diff');
  gitOk(`${dir}/sub`, ['config', '--unset', 'filter.dela.clean']);
  gitOk(`${dir}/sub`, ['config', 'user.name', 'teste']);
  gitOk(`${dir}/sub`, ['config', 'user.email', 'teste@example.invalid']);
  gitOk(`${dir}/sub`, ['commit', '-qam', 'novo']);
  gitOk(`${dir}/sub`, ['config', 'diff.external', COMANDO_DA_CONFIG]);
  gitOk(dir, ['config', 'diff.submodule', 'diff']);
  return dir;
}

/** Clone parcial em que `origin/main` aponta para um commit que falta: contar ou comparar o histórico o busca. */
function repoHistoricoParcial() {
  const { dir } = repo('historico');
  gitOk(dir, ['checkout', '-q', '-b', 'outra']);
  gitOk(dir, ['commit', '-qm', 'publicado']);
  const falta = gitOk(dir, ['rev-parse', 'HEAD']);
  gitOk(dir, ['checkout', '-q', 'main']);
  gitOk(dir, ['branch', '-qD', 'outra']);
  gitOk(dir, ['update-ref', 'refs/remotes/origin/main', falta]);
  tornarParcial(dir, falta);
  return dir;
}

function repoHookDeIndice() {
  const dir = comConfig('hook', []);
  fs.mkdirSync(`${dir}/.git/hooks`, { recursive: true });
  fs.writeFileSync(`${dir}/.git/hooks/post-index-change`, `#!/bin/sh\necho rodou >> "${MARCA}"\n`, { mode: 0o755 });
  return dir;
}

function repoSubmodulo(sufixo = 'do-submodulo') {
  const { dir: origem } = repo(`origem-${sufixo}`);
  const { dir } = repo(`com-${sufixo}`);
  gitOk(dir, ['-c', 'protocol.file.allow=always', '-c', 'core.autocrlf=false', 'submodule', '--quiet', 'add', origem, 'sub']);
  gitOk(dir, ['commit', '-qm', 'submodulo']);
  // Filtro, e não fsmonitor: o `-c core.fsmonitor=false` de fora chega ao git do submódulo.
  fs.writeFileSync(`${dir}/.git/modules/sub/info/attributes`, '*.txt filter=dela\n');
  gitOk(`${dir}/sub`, ['config', 'filter.dela.clean', COMANDO_DA_CONFIG]);
  fs.writeFileSync(`${dir}/sub/a.txt`, 'UM\ndois\ntres\n');
  return dir;
}

/** Clone parcial com um objeto faltando; a busca dele roda o `core.sshCommand`. */
function tornarParcial(dir, blob) {
  fs.rmSync(`${dir}/.git/objects/${blob.slice(0, 2)}/${blob.slice(2)}`, { force: true });
  const config = [
    ['core.repositoryformatversion', '1'],
    ['extensions.partialClone', 'origin'],
    ['remote.origin.url', 'ssh://exemplo.invalid/x'],
    ['remote.origin.promisor', 'true'],
    ['core.sshCommand', COMANDO_DA_CONFIG],
  ];
  for (const [chave, valor] of config) gitOk(dir, ['config', chave, valor]);
}

function repoParcial() {
  const { dir, blob } = repo('parcial');
  tornarParcial(dir, blob);
  return dir;
}

const rodou = () => fs.existsSync(MARCA);

/** Apaga a marca e muda a data dos arquivos: com a data igual à do índice, o git nem compara. */
function preparar(dir) {
  fs.rmSync(MARCA, { force: true });
  const antes = new Date(Date.now() - 1000 * (3600 + Math.floor(Math.random() * 1e6)));
  for (const f of ['a.txt', 'sub/a.txt']) if (fs.existsSync(`${dir}/${f}`)) fs.utimesSync(`${dir}/${f}`, antes, antes);
}

function gate(arquivo, dir, payload) {
  preparar(dir);
  return spawnSync(process.execPath, [path.join(__dirname, arquivo)], {
    input: JSON.stringify({ session_id: 's', hook_event_name: 'PreToolUse', cwd: dir, ...payload }),
    encoding: 'utf8',
    env: AMBIENTE,
    cwd: dir,
    windowsHide: true,
    timeout: 60000,
  });
}

const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });

/**
 * Chamadas de git fora do gitDeHook num fonte: quantas são e quais podem ler o repositório.
 * A forma que não dá para ler no texto (caminho ou lista em variável, embrulho exportado ou com
 * apelido) conta como recusada. Fica de fora a linha de shell montada em variável.
 */
function chamadasDiretas(texto) {
  const fonte = texto.replace(/^\s*(\/\/|\*|\/\*(?!.*\*\/)).*$/gm, '').replace(/["`]/g, "'");
  const SEM_LEITURA = /^('--version'|'rev-parse'(, ?'--(show-toplevel|git-dir|absolute-git-dir|git-common-dir|path-format=absolute|abbrev-ref)')+(, ?'HEAD')?|'symbolic-ref', ?'--short', ?'refs\/remotes\/origin\/HEAD'|'worktree', ?'list', ?'--porcelain')$/;
  const recusadas = [];
  let total = 0;
  const julgar = (trecho, inicio) => {
    total += 1;
    const lista = trecho.match(/^\s*,\s*\[([^\]]*)\]\s*[,)]/);
    const args = lista && lista[1].replace(/\s+/g, ' ').trim().replace(/^(?:'-[cC]', ?[^,]+, ?)*/, '').replace(/,$/, '');
    if (!args || !SEM_LEITURA.test(args)) recusadas.push(args || (inicio + trecho).slice(0, 80).replace(/\s+/g, ' '));
  };
  // O embrulho `git(dir, args)` não diz o comando: valem os argumentos de quem o chama.
  const embrulhos = [];
  const semEmbrulho = fonte.replace(
    /function (\w+)\((?:[^)]*, ?)?(\w+)\)(\s*\{[^}]*)caminhoExecutavel\('git'\), ?\[(?:'-C', ?\w+, ?)?\.\.\.(\w+)\]/g,
    (tudo, nome, ultimo, meio, usado) => (ultimo === usado ? (embrulhos.push(nome), meio) : tudo),
  );
  for (const m of semEmbrulho.matchAll(/caminhoExecutavel\('git'\)/g)) julgar(semEmbrulho.slice(m.index + m[0].length), m[0]);
  for (const nome of embrulhos) {
    for (const m of semEmbrulho.matchAll(new RegExp(`(?<![\\w.])${nome}\\(([^,\\[\\]]*)`, 'g'))) julgar(semEmbrulho.slice(m.index + m[0].length), m[0]);
    // Exportado ou com apelido, o embrulho é chamado onde esta varredura não o reconhece.
    for (const m of semEmbrulho.matchAll(new RegExp(`(?:[=(,{:[?]\\s*|\\bexports\\.|\\breturn )${nome}\\s*(?=[;,)}\\]:=]|\\n)`, 'g'))) {
      total += 1;
      recusadas.push(`embrulho ${nome} sai do arquivo ou ganha apelido: ${m[0].trim()}`);
    }
  }
  for (const m of semEmbrulho.matchAll(/\b(?:spawn|exec|executar|resolverExecutavel)\w*\(\s*'git\b[^)]*/g)) {
    total += 1;
    recusadas.push(m[0].slice(0, 80));
  }
  return { total, recusadas };
}

try {
  const fsm = comConfig('fsmonitor', [['core.fsmonitor', COMANDO_DA_CONFIG]]);
  const clean = repoFiltro('clean', 'dela', 'clean');
  const processo = repoFiltro('processo', 'dela', 'process');
  const igual = repoFiltro('igual', 'a=b.c', 'clean');
  const byte = repoFiltroByte();
  const assinado = repoAssinado();
  const hook = repoHookDeIndice();
  const parcial = repoParcial();
  const { dir: naoConferido, blob } = repo('nao-conferido');
  gitOk(naoConferido, ['reset', '-q', '--hard']);
  gitOk(naoConferido, ['update-index', '--assume-unchanged', 'a.txt']);
  tornarParcial(naoConferido, blob);
  const submodulo = repoSubmodulo();
  const textconv = comConfig('textconv', [['diff.dela.textconv', COMANDO_DA_CONFIG]]);
  fs.writeFileSync(`${textconv}/.git/info/attributes`, '*.txt diff=dela\n');
  const pai = repoSubmodulo('do-pai');
  gitOk(pai, ['config', 'core.fsmonitor', COMANDO_DA_CONFIG]);
  const ordenado = repoOrdenado();
  const diffNoSubmodulo = repoDiffNoSubmodulo();
  // Arquivo renomeado: procurar a origem lê o objeto que falta.
  const { dir: renomeado, blob: blobRenomeado } = repo('renomeado');
  gitOk(renomeado, ['mv', 'a.txt', 'b.txt']);
  tornarParcial(renomeado, blobRenomeado);
  const historico = repoHistoricoParcial();
  const comTrilho = repoFiltro('com-trilho', 'dela', 'clean');
  fs.mkdirSync(`${comTrilho}/docs/rainforest/estado`, { recursive: true });
  const externo = comConfig('externo', [['diff.external', COMANDO_DA_CONFIG]]);

  console.log('== gitDeHook: o git comum roda o programa da config, e ele nao ==');
  const STATUS = ['status', '--porcelain', '-uall'];
  const NOMES = ['diff', '--name-only'];
  const vetores = [
    ['fsmonitor', fsm, [['diff', '--cached', '--numstat'], STATUS, ['check-ignore', 'a.txt']]],
    ['filtro clean', clean, [NOMES, ['diff', '--name-only', 'HEAD'], STATUS, ['hash-object', '--', 'a.txt'],
      ['-c', 'core.quotepath=false', ...STATUS]]],
    ['filtro process', processo, [NOMES, STATUS]],
    ['filtro de nome com = e ponto', igual, [NOMES, STATUS]],
    ['filtro de nome fora do UTF-8', byte, [NOMES, STATUS]],
    ['assinatura no log', assinado, [['log', '-1', '--format=%s'], ['log', '-g', '-1', '--format=%gs'], ['show', '-s', '--format=%s', 'HEAD']]],
    ['hook de indice', hook, [NOMES, STATUS]],
    ['fetch tardio', parcial, [['diff', '--cached', '--numstat']]],
    ['fetch tardio de arquivo assume-unchanged', naoConferido, [['grep', '-n', '-F', '-e', 'dois', '--']]],
    ['fetch tardio de commit', historico, [['rev-list', '--count', 'HEAD..origin/main'], ['merge-base', 'HEAD', 'origin/main']]],
    ['filtro no submodulo', submodulo, [NOMES, STATUS]],
    ['fsmonitor do repositorio pai', `${pai}/sub`, [['rev-parse', '--show-superproject-working-tree']]],
    ['textconv', textconv, [['diff', '-U0', 'HEAD']]],
    ['diff externo', externo, [['diff', '-U0', 'HEAD']]],
    ['diff externo do submodulo', diffNoSubmodulo, [['diff', '-U0', 'HEAD']]],
  ];
  process.env.HOME = CAIXA;
  process.env.USERPROFILE = CAIXA;
  for (const [vetor, dir, comandos] of vetores) {
    for (const args of comandos) {
      preparar(dir);
      git(dir, args);
      const comum = rodou();
      preparar(dir);
      gitDeHook(dir, args);
      caso(`${vetor}: git ${args.join(' ')}`, comum && !rodou(), `git comum rodou=${comum}; gitDeHook rodou=${rodou()}`);
    }
  }
  const nomes = gitDeHook(clean, NOMES);
  caso('a saida segue valendo com o filtro desligado', nomes === 'a.txt\n', JSON.stringify(nomes));

  preparar(ordenado);
  git(ordenado, ['branch', '-r', '--contains', 'HEAD', '--list', 'origin/*']);
  caso('controle: branch.sort=signature roda o programa no git branch', rodou(), 'a marca nao apareceu');
  preparar(ordenado);
  linhasPrincipal({ cwd: ordenado });
  caso('principal-atrasado: branch.sort nao roda o programa', !rodou(), 'rodou');
  preparar(historico);
  linhasPrincipal({ cwd: historico });
  caso('principal-atrasado: fetch tardio nao roda o programa', !rodou(), 'rodou');
  preparar(historico);
  arquivosTocadosPeloDiff(historico);
  caso('achados-revisor: fetch tardio nao roda o programa', !rodou(), 'rodou');

  // Fora do gitDeHook só fica o comando que não lê objeto, índice nem árvore. Quem precisar de outro
  // usa o gitDeHook, ou entra nas EXCECOES com o motivo.
  console.log('== nenhum hook chama o git direto para ler o repositorio ==');
  const EXCECOES = {
    'resolver-executavel.cjs': 'e o proprio gitDeHook',
    'gate-verificador-staged.cjs': 'existe para rodar os verificadores do repositorio',
  };
  const diretas = [];
  let chamadas = 0;
  for (const pasta of [__dirname, path.join(__dirname, 'lib')]) {
    for (const nome of fs.readdirSync(pasta).filter((n) => n.endsWith('.cjs') && !n.startsWith('testa-') && !EXCECOES[n])) {
      const r = chamadasDiretas(fs.readFileSync(path.join(pasta, nome), 'utf8'));
      chamadas += r.total;
      diretas.push(...r.recusadas.map((c) => `${nome}: ${c}`));
    }
  }
  caso(`${chamadas} chamadas diretas, todas sem leitura`, chamadas > 20 && diretas.length === 0, diretas.join(' | '));
  const G = "caminhoExecutavel('git')";
  const formas = [
    ['lista literal', `execFileSync(${G}, ['status'])`],
    ['aspas duplas e -C', 'execFileSync(caminhoExecutavel("git"), ["-C", dir, "log", "-1"])'],
    ['caminho em variavel', `const g = ${G};\nspawnSync(g, ['merge-base', 'HEAD', 'x'])`],
    ['lista em variavel', `execFileSync(${G}, lista)`],
    ['lista montada', `execFileSync(${G}, ['rev-parse', ...resto])`],
    ['lista que continua', `execFileSync(${G}, ['rev-parse'].concat(resto))`],
    ['git pelo nome', "execFileSync('git', ['status'])"],
    ['linha de shell', 'execSync(`git status`)'],
    ['executar pelo nome', "executar('git', ['status'])"],
    ['embrulho com leitura', `function roda(dir, cmd) { return execFileSync(${G}, ['-C', dir, ...cmd]); }\nroda(d, ['status']);`],
    ['embrulho com lista em variavel', `function roda(dir, cmd) { return execFileSync(${G}, ['-C', dir, ...cmd]); }\nroda(d, lista);`],
    ['embrulho exportado', `function git(dir, args) { return execFileSync(${G}, ['-C', dir, ...args]); }\nmodule.exports = { git };`],
    ['embrulho com apelido', `function git(dir, args) { return execFileSync(${G}, ['-C', dir, ...args]); }\nconst gitEm = git;\ngitEm(d, ['status']);`],
    ['resolverExecutavel em variavel', "const g = resolverExecutavel('git');\nspawnSync(g, ['status'])"],
    ['comentario na mesma linha', `/* mede */ execFileSync(${G}, ['status']);`],
    ['rev-parse de revisao', `execFileSync(${G}, ['rev-parse', 'HEAD~1'])`],
    ['worktree add', `execFileSync(${G}, ['worktree', 'add', 'x'])`],
  ];
  for (const [rotulo, fonte] of formas) caso(`acusa ${rotulo}`, chamadasDiretas(fonte).recusadas.length > 0, 'passou');
  const aceita = chamadasDiretas(`function roda(dir, cmd) { return execFileSync(${G}, ['-C', dir, ...cmd]); }\nroda(d, ['rev-parse', '--show-toplevel']);\nexecFileSync(${G}, ['worktree', 'list', '--porcelain']);`);
  caso('aceita rev-parse por embrulho e worktree list', aceita.total === 2 && aceita.recusadas.length === 0, JSON.stringify(aceita));

  console.log('== gate: a config do repositorio medido nao roda programa ==');
  const commit = bash("git commit -m 'Ajusta o arquivo de teste'");
  const commitTudo = bash("git commit -am 'Ajusta o arquivo de teste'");
  const casos = [
    ['gate-mensagem-commit.cjs', 'fsmonitor', fsm, commit, 0],
    ['gate-mensagem-commit.cjs', 'fetch tardio', parcial, commit, 0],
    ['gate-publicacao-destino.cjs', 'fsmonitor', fsm, commit, 0],
    ['gate-publicacao-destino.cjs', 'fetch tardio', renomeado, commit, 0],
    ['gate-publicacao-destino.cjs', 'branch.sort', ordenado, commit, 2],
    ['gate-publicacao-destino.cjs', 'filtro clean', clean, commitTudo, 0],
    ['gate-publicacao-destino.cjs', 'hook de indice', hook, commitTudo, 0],
    ['gate-staging-total.cjs', 'fsmonitor', fsm, bash('git add -A'), 2],
    ['gate-staging-total.cjs', 'filtro clean', clean, bash('git add -A'), 2],
    ['gate-worktree.cjs', 'fsmonitor do repositorio pai', `${pai}/sub`,
      { tool_name: 'Write', tool_input: { file_path: `${pai}/sub/b.txt`, content: 'x' }, agent_id: 'a' }, 2],
    ['aviso-fluxo-shell.cjs', 'filtro clean', comTrilho, { ...bash('ls'), hook_event_name: 'PostToolUse' }, 0],
  ];
  for (const [arquivo, vetor, dir, payload, saida] of casos) {
    const r = gate(arquivo, dir, payload);
    caso(`${arquivo}: ${vetor} nao roda o programa`, !rodou() && r.status === saida,
      `rodou=${rodou()}; exit ${r.status}, esperado ${saida}; ${r.stderr}`);
  }

  console.log('== publicacao-destino: o que o git nao entrega nao passa como limpo ==');
  const alvos = [['nome comum', 'b.txt'], ['nome com acento', 'gestão.txt']];
  for (const [rotulo, arquivo] of alvos) {
    const { dir } = repo(`leitura-${arquivo === 'b.txt' ? 1 : 2}`);
    fs.writeFileSync(`${dir}/${arquivo}`, PESSOAL);
    gitOk(dir, ['add', arquivo]);
    const lido = gate('gate-publicacao-destino.cjs', dir, commit);
    caso(`${rotulo}: conteudo lido e barrado`, lido.status === 2 && !/nao foi conferido/.test(lido.stderr), `exit ${lido.status}; ${lido.stderr}`);
    tornarParcial(dir, gitOk(dir, ['rev-parse', `:${arquivo}`]));
    const cego = gate('gate-publicacao-destino.cjs', dir, commit);
    caso(`${rotulo}: objeto faltando barra e nao busca`, cego.status === 2 && !rodou() && /nao foi conferido/.test(cego.stderr),
      `rodou=${rodou()}; exit ${cego.status}; ${cego.stderr}`);
  }
  const filtrado = repoFiltro('filtrado', 'dela', 'clean');
  fs.writeFileSync(`${filtrado}/a.txt`, PESSOAL);
  const comFiltro = gate('gate-publicacao-destino.cjs', filtrado, commitTudo);
  caso('arquivo filtrado barrado diz como sair', comFiltro.status === 2 && !rodou() && /rode `git status`/.test(comFiltro.stderr),
    `rodou=${rodou()}; exit ${comFiltro.status}; ${comFiltro.stderr}`);
  const sub = gate('gate-publicacao-destino.cjs', submodulo, commitTudo);
  caso('submodulo com conteudo mexido nao barra o commit', sub.status === 0 && !rodou(), `rodou=${rodou()}; exit ${sub.status}; ${sub.stderr}`);
} finally {
  fs.rmSync(CAIXA, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

console.log(`\n== resultado: ${ok} ok, ${falhas} falha(s) ==`);
process.exitCode = falhas === 0 ? 0 : 1;
