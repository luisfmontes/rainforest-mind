// Resolver que honra a ordem do PATH — incidente 2026-09-03:
// Node no Windows não honra a ordem do PATH quando resolve executáveis;
// gh.cmd (sandbox) é vencido por gh.exe (sistema). Resolver manual.
// Node 18.20+ recusa .cmd/.bat sem shell (CVE-2024-27980 EINVAL); executar() ajusta.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// Cache separados para cada resolvedor (nome + '\0' + PATH)
const cacheResolverExecutavel = new Map();
const cacheCaminhoExecutavel = new Map();

function ehArquivo(caminho) {
  try {
    return fs.statSync(caminho).isFile();
  } catch {
    return false;
  }
}

function lerPath(env = process.env) {
  // Encontra a chave PATH case-insensitive
  const chave = Object.keys(env).find(k => k.toUpperCase() === 'PATH');
  const PATH = env[chave] || '';
  const separador = process.platform === 'win32' ? ';' : ':';

  // Entrada entre aspas ("C:\Program Files\Git\cmd") vale para o libuv, que tira as aspas.
  const semAspas = (d) => (d.length > 1 && d.startsWith('"') && d.endsWith('"') ? d.slice(1, -1) : d);
  const dirs = PATH.split(separador).map(semAspas).filter(d => d && path.isAbsolute(d));

  return { PATH, dirs };
}

function resolverExecutavel(nome, env = process.env) {
  const { PATH, dirs } = lerPath(env);
  const separador = process.platform === 'win32' ? ';' : ':';
  const extensoes = process.platform === 'win32' ? ['.cmd', '.bat', '.exe', ''] : [''];

  // Memoização: chave = nome + '\0' + PATH
  const chave = nome + '\0' + PATH;
  if (cacheResolverExecutavel.has(chave)) {
    return cacheResolverExecutavel.get(chave);
  }

  for (const dir of dirs) {
    for (const ext of extensoes) {
      const caminhoCompleto = path.join(dir, nome + ext);
      if (ehArquivo(caminhoCompleto)) {
        cacheResolverExecutavel.set(chave, caminhoCompleto);
        return caminhoCompleto;
      }
    }
  }

  return null;
}

function caminhoExecutavel(nome, env = process.env) {
  const { PATH, dirs } = lerPath(env);
  const extensoes = process.platform === 'win32' ? ['.com', '.exe'] : [''];

  // Memoização: chave = nome + '\0' + PATH
  const chave = nome + '\0' + PATH;
  if (cacheCaminhoExecutavel.has(chave)) {
    return cacheCaminhoExecutavel.get(chave);
  }

  for (const dir of dirs) {
    for (const ext of extensoes) {
      const caminhoCompleto = path.join(dir, nome + ext);
      if (ehArquivo(caminhoCompleto)) {
        cacheCaminhoExecutavel.set(chave, caminhoCompleto);
        return caminhoCompleto;
      }
    }
  }

  // Não achou: devolve caminho absoluto inexistente
  const caminhoInexistente = path.join(__dirname, 'ausente-do-PATH', nome);
  return caminhoInexistente;
}

// Rodada 19 (lote 3): quando `exe` resolve para `.cmd`/`.bat`, `shell:true` é
// obrigatório (Node recusa .cmd/.bat sem shell — CVE-2024-27980), mas
// `spawnSync(arquivo.cmd, args, {shell:true})` NÃO escapa os elementos do
// array contra os metacaracteres do `cmd.exe` no Windows — um argumento como
// `"5 & echo INJETADO > pwned.txt"` executa como comando de shell, não como
// texto literal. Postura escolhida: RECUSAR (não escapar) — mais
// conservadora, e todo chamador já trata `status !== 0` como "não consegui
// executar" e bloqueia. Reproduzido em caixa de areia antes do conserto:
// `gh.cmd` de mentira + esse argumento criava o arquivo no disco.
const METACARACTERES_CMD = /[&|<>^"%()!\n\r]/;

function executar(nome, args, opts = {}) {
  const exe = resolverExecutavel(nome);
  if (!exe) {
    return {
      status: 127,
      stdout: '',
      stderr: `${nome} not found`,
      error: new Error(`${nome} not found`)
    };
  }

  const ehCmd = /\.(cmd|bat)$/i.test(exe);

  if (ehCmd) {
    for (const arg of args) {
      if (typeof arg === 'string' && METACARACTERES_CMD.test(arg)) {
        return {
          status: 1,
          stdout: '',
          stderr: `executar: argumento recusado — contém metacaractere de cmd.exe (${JSON.stringify(arg)}). ` +
            `${nome} resolve para .cmd/.bat e exige shell:true, que não escapa argumentos no Windows.`,
          error: new Error('executar: argumento com metacaractere de cmd.exe recusado')
        };
      }
    }
  }

  return spawnSync(exe, args, {
    ...opts,
    shell: ehCmd ? true : (opts.shell !== undefined ? opts.shell : false),
    encoding: 'utf-8'
  });
}

// Git de hook roda ANTES da aprovação do comando, no repositório para onde o comando aponta, e a config
// desse repositório não pode rodar programa nele. O que roda programa, medido em 2026-12-22:
//   - `core.fsmonitor`: diff, status e check-ignore;
//   - `filter.<nome>.clean`/`process`: diff e status que comparam o arquivo do disco, e hash-object;
//   - hook `post-index-change`: diff e status que regravam o índice;
//   - busca de objeto que falta em clone parcial (`core.sshCommand` ou o transporte do remote): todo
//     comando que lê objeto, inclusive rev-list e merge-base, que só andam pelo histórico;
//   - `diff.external`, `diff.<nome>.command` e `textconv`: diff com conteúdo;
//   - config de um submódulo: o status e o diff entram nele, daí o `--ignore-submodules=dirty`. Com
//     `diff.submodule=diff`, o diff com conteúdo roda outro git lá dentro, daí o `--submodule=short`;
//   - `branch.sort`/`tag.sort=signature` com `gpg.program`: listar com `branch` ou `tag`. A config soma
//     com o `-c`, então ele não desliga: para listar ref, use `for-each-ref`, que não lê essas chaves.
const COMPARA_O_DISCO = new Set(['diff', 'status', 'hash-object']);

const SEM_PROGRAMA = ['core.fsmonitor=false', 'core.hooksPath=/dev/null', 'log.showSignature=false'].flatMap((par) => ['-c', par]);

function rodarGitDeHook(dir, args, env, opcoes) {
  return spawnSync(caminhoExecutavel('git'), [...SEM_PROGRAMA, '-C', dir, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
    maxBuffer: 256 * 1024 * 1024,
    ...opcoes,
    env,
  });
}

// O nome do filtro é do dono da config e aceita `=`, que o `-c` cortaria: por isso vai por variável.
// null quando a config não pôde ser lida, ou quando ela tem byte fora do UTF-8: o nome lido seria outro.
function ambienteSemFiltros(dir, env, opcoes, falhou) {
  const r = rodarGitDeHook(dir, ['config', '-z', '--name-only', '--get-regexp', '^filter[.]'], env, { ...opcoes, encoding: 'buffer' });
  if (r.status === 1) return env; // nenhum filtro
  if (r.status !== 0) return falhou('config', r);
  const texto = r.stdout.toString('utf8');
  if (!Buffer.from(texto, 'utf8').equals(r.stdout)) return falhou('config', r, 'filtro com nome fora do UTF-8');
  const nomes = new Set();
  for (const chave of texto.split('\0')) {
    const m = /^filter[.]([^]*)[.][^.]+$/.exec(chave);
    if (m) nomes.add(m[1]);
  }
  const novo = { ...env };
  let n = Number.parseInt(env.GIT_CONFIG_COUNT, 10) || 0;
  for (const nome of nomes) {
    for (const [campo, valor] of [['clean', ''], ['smudge', ''], ['process', ''], ['required', 'false']]) {
      novo[`GIT_CONFIG_KEY_${n}`] = `filter.${nome}.${campo}`;
      novo[`GIT_CONFIG_VALUE_${n}`] = valor;
      n += 1;
    }
  }
  novo.GIT_CONFIG_COUNT = String(n);
  return novo;
}

/**
 * Roda o git em `dir` sem deixar a config de lá rodar programa. Devolve a saída, ou null se falhar.
 * Com o filtro desligado, arquivo filtrado (LFS) com data mexida aparece como modificado.
 * `opcoes.aoFalhar` recebe o motivo do null: `etapa` é `config` (leitura dos filtros) ou o subcomando.
 */
function gitDeHook(dir, args, { aoFalhar, ...opcoes } = {}) {
  const falhou = (etapa, r, motivo = null) => {
    if (aoFalhar) aoFalhar({ etapa, status: r.status, sinal: r.signal, erro: r.error ? r.error.code : motivo });
    return null;
  };
  let env = { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' };
  let i = 0;
  while (args[i] === '-c') i += 2;
  const sub = args[i];
  const extras = [];
  if (sub === 'diff') extras.push('--no-ext-diff', '--no-textconv', '--submodule=short');
  if ((sub === 'diff' || sub === 'status') && !args.some((a) => a.startsWith('--ignore-submodules'))) {
    extras.push('--ignore-submodules=dirty');
  }
  if (COMPARA_O_DISCO.has(sub)) {
    env = ambienteSemFiltros(dir, env, opcoes, falhou);
    if (env === null) return null;
  }
  const r = rodarGitDeHook(dir, [...args.slice(0, i + 1), ...extras, ...args.slice(i + 1)], env, opcoes);
  return r.status === 0 ? r.stdout : falhou(sub, r);
}

module.exports = { lerPath, resolverExecutavel, caminhoExecutavel, executar, gitDeHook };
