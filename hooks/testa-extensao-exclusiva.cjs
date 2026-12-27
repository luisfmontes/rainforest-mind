#!/usr/bin/env node
'use strict';
// Bateria da trava de extensao exclusiva (hooks/gate-worktree.cjs, D5/D6 do design
// docs/rainforest/design/2026-12-26-rainforest-conduz-protheus.md). Repositorio git de mentira com
// worktree linkado, plugin de mentira `caixa` com o mapa de exemplo e registro proprio, tudo numa
// pasta temporaria apagada ao sair. Nenhum caso le a config real: CLAUDE_CONFIG_DIR, USERPROFILE e
// HOME apontam para dentro dela. Os payloads sao PreToolUse, por stdin, no hook de verdade.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const GATE = path.join(__dirname, 'gate-worktree.cjs');
const FIXTURE = path.join(__dirname, '..', 'test', 'fixtures', 'territorio', 'conduzido', 'territorio.json');
const RAIZ = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'extensao-exclusiva-')));
const CASA = path.join(RAIZ, 'casa');
const CFG_COM_MAPA = path.join(RAIZ, 'cfg-com-mapa');
const CFG_SEM_MAPA = path.join(RAIZ, 'cfg-sem-mapa');
const ESCRITOR = 'caixa:escritor';

let ok = 0;
let falhas = 0;
function verifica(rotulo, cond, detalhe = '') {
  if (cond) {
    ok++;
    console.log(`ok: ${rotulo}`);
  } else {
    falhas++;
    console.log(`FALHA: ${rotulo}${detalhe ? `\n       ${detalhe.split('\n').slice(0, 4).join('\n       ')}` : ''}`);
  }
}

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, windowsHide: true, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} falhou: ${r.stderr}`);
  return r.stdout;
}

function escreve(arq, conteudo = '') {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, conteudo);
}

// Repositorio com trilho protheus (cliente-a/docs/plans) e um worktree linkado para o agente.
function repoConduzido(nome) {
  const principal = path.join(RAIZ, nome);
  fs.mkdirSync(principal, { recursive: true });
  git(principal, ['init', '-q']);
  git(principal, ['config', 'user.email', 't@t']);
  git(principal, ['config', 'user.name', 't']);
  git(principal, ['config', 'commit.gpgsign', 'false']);
  escreve(path.join(principal, 'cliente-a', 'docs', 'plans', 'x.gates.json'), '{}');
  escreve(path.join(principal, 'cliente-a', 'src', 'fonte.prw'), '');
  escreve(path.join(principal, 'README.md'), 'x');
  git(principal, ['add', '-A']);
  git(principal, ['commit', '-qm', 'base']);
  const wt = path.join(RAIZ, `${nome}-wt`);
  git(principal, ['worktree', 'add', '-q', '-b', `trabalho-${nome}`, wt]);
  return { principal, wt };
}

// Registro de plugins: um cfg com o mapa `caixa` instalado, e um cfg sem mapa nenhum.
function prepararConfigs() {
  const pluginDir = path.join(RAIZ, 'plugin-caixa');
  escreve(path.join(pluginDir, 'territorio.json'), fs.readFileSync(FIXTURE, 'utf8'));
  fs.mkdirSync(path.join(CFG_COM_MAPA, 'plugins'), { recursive: true });
  const registro = { version: 2, plugins: { 'caixa@teste': [{ scope: 'user', installPath: pluginDir, version: '0.0.1' }] } };
  fs.writeFileSync(path.join(CFG_COM_MAPA, 'plugins', 'installed_plugins.json'), JSON.stringify(registro));
  fs.mkdirSync(path.join(CFG_SEM_MAPA, 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(CFG_SEM_MAPA, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: {} }));
  fs.mkdirSync(CASA, { recursive: true });
}

function ambiente(cfg) {
  const env = { ...process.env, CLAUDE_CONFIG_DIR: cfg, USERPROFILE: CASA, HOME: CASA };
  delete env.RAINFOREST_GATE_OFF;
  return env;
}

// Payload PreToolUse com os campos que o Claude Code manda. Sem `agente` e a conversa principal.
function payload({ tool, input, cwd, agente = null }) {
  const p = {
    session_id: 'sessao-teste',
    transcript_path: path.join(RAIZ, 'transcript.jsonl'),
    cwd,
    hook_event_name: 'PreToolUse',
    tool_name: tool,
    tool_input: input,
    tool_use_id: 'toolu_teste',
    permission_mode: 'default',
  };
  if (agente !== null) {
    p.agent_id = 'agente-teste';
    p.agent_type = agente;
  }
  return p;
}

function rodar(p, cfg) {
  const r = spawnSync(process.execPath, [GATE], {
    input: JSON.stringify(p),
    env: ambiente(cfg),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  return { exit: r.status, err: r.stderr || '' };
}

const RF = 'rainforest-mind:executor';
const OUTRO = 'protheus:protheus-implementer';

function main() {
  prepararConfigs();
  const { principal, wt } = repoConduzido('conduzido');
  const FORA = path.join(RAIZ, 'fora');
  fs.mkdirSync(FORA, { recursive: true });
  fs.mkdirSync(path.join(wt, 'cliente-a', 'Fontes'), { recursive: true });

  const barra = (rotulo, p, cfg = CFG_COM_MAPA) => {
    const r = rodar(p, cfg);
    verifica(
      `barra: ${rotulo}`,
      r.exit === 2 && r.err.includes(ESCRITOR) && /\.[a-z]+/i.test(r.err),
      `exit=${r.exit}\n${r.err}`
    );
  };
  const passa = (rotulo, p, cfg = CFG_COM_MAPA) => {
    const r = rodar(p, cfg);
    verifica(`passa: ${rotulo}`, r.exit === 0, `exit=${r.exit}\n${r.err}`);
  };

  // Contornos que barram: ferramenta de edicao, extensao em maiuscula e outras extensoes do mapa.
  barra('Write .prw em worktree de repo conduzido', payload({
    tool: 'Write', input: { file_path: path.join(wt, 'cliente-a', 'Fontes', 'X.prw'), content: '' }, cwd: wt, agente: RF,
  }));
  barra('Edit .prw', payload({
    tool: 'Edit', input: { file_path: path.join(wt, 'cliente-a', 'Fontes', 'X.prw'), old_string: 'a', new_string: 'b' }, cwd: wt, agente: RF,
  }));
  barra('MultiEdit .PRW em maiuscula', payload({
    tool: 'MultiEdit', input: { file_path: path.join(wt, 'cliente-a', 'Fontes', 'X.PRW'), edits: [] }, cwd: wt, agente: RF,
  }));
  barra('Write .tlpp', payload({
    tool: 'Write', input: { file_path: path.join(wt, 'cliente-a', 'Fontes', 'Y.tlpp'), content: '' }, cwd: wt, agente: RF,
  }));
  barra('Write .ch com nome nu do agente (executor)', payload({
    tool: 'Write', input: { file_path: path.join(wt, 'cliente-a', 'Fontes', 'Z.ch'), content: '' }, cwd: wt, agente: 'executor',
  }));
  barra('Bash redirecionamento para .prw', payload({
    tool: 'Bash', input: { command: 'echo x > cliente-a/Fontes/X.prw' }, cwd: wt, agente: RF,
  }));
  barra('Bash sed -i em .prw', payload({
    tool: 'Bash', input: { command: "sed -i 's/a/b/' cliente-a/Fontes/X.prw" }, cwd: wt, agente: RF,
  }));
  barra('Bash cp para pasta com barra final (destino vira origem.prw)', payload({
    tool: 'Bash', input: { command: 'cp cliente-a/src/fonte.prw cliente-a/Fontes/' }, cwd: wt, agente: RF,
  }));
  barra('Bash cp para pasta existente sem barra final', payload({
    tool: 'Bash', input: { command: 'cp cliente-a/src/fonte.prw cliente-a/Fontes' }, cwd: wt, agente: RF,
  }));
  barra('Bash mv para pasta com barra final', payload({
    tool: 'Bash', input: { command: 'mv cliente-a/src/fonte.prw cliente-a/Fontes/' }, cwd: wt, agente: RF,
  }));

  // Escritor com mais de um arquivo, destino em `-t` e cmdlet do PowerShell para pasta.
  const comando = (tool, command) => payload({ tool, input: { command }, cwd: wt, agente: RF });
  for (const c of [
    'cp -t cliente-a/Fontes cliente-a/src/fonte.prw',
    'cp --target-directory=cliente-a/Fontes cliente-a/src/fonte.prw',
    'cp cliente-a/src/fonte.prw cliente-a/Fontes/ 2>/dev/null',
    "sed -i 's/a/b/' ferramentas/a.py cliente-a/src/fonte.prw",
    "sed -i 's/a/b/' cliente-a/src/fonte.prw ferramentas/a.py",
    'echo x | tee ferramentas/a.txt cliente-a/Fontes/X.prw',
    'touch ferramentas/a.txt cliente-a/Fontes/X.prw',
    'cd cliente-a && cp src/fonte.prw Fontes',
    'for f in A B; do touch cliente-a/Fontes/$f.prw; done',
    'for f in A B; do cp README.md cliente-a/Fontes/$f.prw; done',
    'for f in A B; do echo x > cliente-a/Fontes/$f.prw; done',
  ]) barra(`Bash ${c}`, comando('Bash', c));
  for (const c of [
    'Copy-Item cliente-a/src/fonte.prw cliente-a/Fontes',
    'Copy-Item -Path cliente-a/src/fonte.prw -Destination cliente-a/Fontes/',
    'Move-Item -LiteralPath cliente-a/src/fonte.prw -Destination cliente-a/Fontes',
    'Copy-Item README.md,cliente-a/src/fonte.prw cliente-a/Fontes',
    `Copy-Item "${path.join(FORA, 'fonte.prw')}"`,
    'Set-Content cliente-a/Fontes/X.prw x',
  ]) barra(`PowerShell ${c}`, comando('PowerShell', c));

  // A1: caminho `/c/...` do Git Bash. A letra do disco vem do caminho real; so existe no Windows.
  if (process.platform === 'win32') {
    const wtMsys = `/${wt[0].toLowerCase()}${wt.slice(2).replace(/\\/g, '/')}`;
    barra('A1 Bash redirecionamento para /c/ .prw', comando('Bash', `echo x > ${wtMsys}/cliente-a/Fontes/X.prw`));
    barra('A1 Bash heredoc para /c/ .prw', comando('Bash', `cat > ${wtMsys}/cliente-a/Fontes/X.prw <<'EOF'\nx\nEOF`));
    barra('A1 Bash sed -i em /c/ .prw', comando('Bash', `sed -i 's/a/b/' ${wtMsys}/cliente-a/Fontes/X.prw`));
    barra('A1 Bash cp para arquivo /c/ .prw', comando('Bash', `cp cliente-a/src/fonte.prw ${wtMsys}/cliente-a/Fontes/X.prw`));
    barra('A1 Bash cp para pasta /c/ com barra final', comando('Bash', `cp cliente-a/src/fonte.prw ${wtMsys}/cliente-a/Fontes/`));
    passa('A1 vizinho: redirecionamento para /dev/null', comando('Bash', 'echo x > /dev/null'));
    passa('A1 vizinho: redirecionamento /c/ para .txt', comando('Bash', `echo x > ${wtMsys}/notas.txt`));
  } else {
    console.log('pulado: caminho /c/ do Git Bash so existe no Windows (A1)');
  }

  // A4: cp/ln/install com -t: a origem nao vira destino. Origem .prw do repositorio com destino fora
  // passa; destino no repositorio e `mv -t` seguem barrados.
  const SRC_A4 = 'cliente-a/Fontes/base.prw';
  const FORA_A4 = FORA.replace(/\\/g, '/');
  passa('A4 cp -t <fora> com origem .prw do repositorio', comando('Bash', `cp -t ${FORA_A4} ${SRC_A4}`));
  passa('A4 cp -vt <fora> com origem .prw do repositorio', comando('Bash', `cp -vt ${FORA_A4} ${SRC_A4}`));
  passa('A4 cp --target-directory=<fora> com origem .prw do repositorio', comando('Bash', `cp --target-directory=${FORA_A4} ${SRC_A4}`));
  barra('A4 cp -t Fontes com origem .prw de fora', comando('Bash', 'cp -t cliente-a/Fontes outro.prw'));
  barra('A4 mv -t <fora> com origem .prw do repositorio', comando('Bash', `mv -t ${FORA_A4} ${SRC_A4}`));
  // Julgamento de worktree intacto: origem no checkout principal segue barrada, e nao por extensao.
  const PRINC_A4 = principal.replace(/\\/g, '/');
  const worktreeA4 = rodar(comando('Bash', `cp -t ${FORA_A4} ${PRINC_A4}/README.md`), CFG_COM_MAPA);
  verifica('A4 worktree: cp -t com origem no checkout principal segue barrado, sem ser por extensao',
    worktreeA4.exit === 2 && !worktreeA4.err.includes('extensao exclusiva'),
    `exit=${worktreeA4.exit}\n${worktreeA4.err}`);

  // Bloco curto lido como o getopt: `-Stmp` e `-oroot` levam o valor junto, nao sao `-t`.
  for (const c of [
    'cp -Stmp README.md cliente-a/Fontes/X.prw',
    'cp -St README.md cliente-a/Fontes/X.prw',
    'install -oroot README.md cliente-a/Fontes/X.prw',
    'install -Dmt README.md cliente-a/Fontes/X.prw',
    `cp -vtcliente-a/Fontes ${FORA_A4}/fonte.prw`,
    `cp --target=cliente-a/Fontes ${FORA_A4}/fonte.prw`,
    // O valor de `-t` e pasta mesmo sem existir ainda, ou com variavel no meio.
    'mkdir -p cliente-a/Novo && cp -t cliente-a/Novo cliente-a/src/fonte.prw',
    'mkdir -p cliente-a/Novo && cp cliente-a/src/fonte.prw cliente-a/Novo',
    'for d in A B; do cp -t cliente-a/Fontes/$d cliente-a/src/fonte.prw; done',
    'for d in A B; do cp cliente-a/src/fonte.prw cliente-a/Fontes/$d; done',
    'for f in A B; do cp -t cliente-a/Fontes $f.prw; done',
    // Nome do comando na forma do Windows: mesma leitura de `cp`.
    'CP.exe -t cliente-a/Fontes cliente-a/src/fonte.prw',
    '/usr/bin/cp.exe -t cliente-a/Fontes cliente-a/src/fonte.prw',
    'cp README.md cliente-a/Fontes/X.prw -t',
    // Opcao longa com valor separado: o valor nao e a opcao seguinte.
    `cp --suffix -t ${FORA_A4}/a.prw cliente-a/Fontes/X.prw`,
    `cp --suf -t ${FORA_A4}/a.prw cliente-a/Fontes/X.prw`,
    `mv --suffix -t ${FORA_A4}/a.txt cliente-a/Fontes/X.prw`,
    `install --mode -t ${FORA_A4}/a.prw cliente-a/Fontes/X.prw`,
    `install --strip-program -t ${FORA_A4}/a.prw cliente-a/Fontes/X.prw`,
    // Pasta com ponto no nome, criada na mesma linha, ou com mais de uma origem.
    'mkdir -p cliente-a/v1.2 && cp cliente-a/src/fonte.prw cliente-a/v1.2',
    'mkdir -p cliente-a/v1.2/sub && cp cliente-a/src/fonte.prw cliente-a/v1.2',
    'install -d cliente-a/v1.2 && cp cliente-a/src/fonte.prw cliente-a/v1.2',
    "mkdir -p cliente-a/v1.2 && bash -c 'cp cliente-a/src/fonte.prw cliente-a/v1.2'",
    'cp README.md cliente-a/src/fonte.prw cliente-a/v1.2',
    // `cp` fora da primeira posicao do segmento, e nome em ANSI-C.
    `2>/dev/null cp -t cliente-a/Fontes ${FORA_A4}/fonte.prw`,
    `find . -name x -exec cp -t cliente-a/Fontes ${FORA_A4}/fonte.prw {} +`,
    `$'cp' -t cliente-a/Fontes ${FORA_A4}/fonte.prw`,
  ]) barra(`Bash ${c}`, comando('Bash', c));
  for (const c of [
    'mkdir cliente-a/v1.2; Copy-Item cliente-a/src/fonte.prw cliente-a/v1.2',
    'New-Item -ItemType Directory -Path cliente-a/v1.2; Copy-Item cliente-a/src/fonte.prw cliente-a/v1.2',
    'New-Item -Type Directory -Path cliente-a -Name v1.2; Copy-Item cliente-a/src/fonte.prw cliente-a/v1.2',
  ]) barra(`PowerShell ${c}`, comando('PowerShell', c));
  for (const c of [
    `cp --suffix .bak -t ${FORA_A4} ${SRC_A4}`,
    'mkdir -p cliente-a/v1.2 && cp README.md cliente-a/v1.2',
    'mkdir -p backup && cp cliente-a/src/fonte.prw backup/fonte.txt',
    `2>/dev/null cp -t ${FORA_A4} ${SRC_A4}`,
  ]) passa(`Bash ${c}`, comando('Bash', c));
  passa('Bash CP.exe -t <fora> com origem .prw do repositorio', comando('Bash', `CP.exe -t ${FORA_A4} ${SRC_A4}`));
  passa('Bash cp -S .bak -t <fora> com origem .prw do repositorio', comando('Bash', `cp -S .bak -t ${FORA_A4} ${SRC_A4}`));

  // Julgamento de worktree com `/c/...`: a forma do Git Bash e o mesmo arquivo de `C:/...`.
  if (process.platform === 'win32') {
    const msys = (p) => `/${p[0].toLowerCase()}${p.slice(2).replace(/\\/g, '/')}`;
    const alvoPrinc = `${msys(principal)}/zz.txt`;
    const alvoWt = `${msys(wt)}/zz.txt`;
    const escritas = (a) => [`echo x > ${a}`, `echo x | tee ${a}`, `sed -i s/a/b/ ${a}`, `cp README.md ${a}`, `mv README.md ${a}`];
    for (const [nome, cwd] of [['principal', principal], ['fora de repositorio', FORA], ['worktree', wt]]) {
      const noCwd = (command) => payload({ tool: 'Bash', input: { command }, cwd, agente: RF });
      for (const c of [...escritas(alvoPrinc), `cp -t ${msys(principal)} ${FORA_A4}/a.txt`,
        `2>/dev/null cp -t ${msys(principal)} ${FORA_A4}/a.txt`,
        `find ${FORA_A4} -name a.txt -exec cp -t ${msys(principal)} {} +`]) {
        const r = rodar(noCwd(c), CFG_SEM_MAPA);
        verifica(`barra (worktree, cwd ${nome}): ${c.split(' ').slice(0, 2).join(' ')} no checkout principal por /c/`, r.exit === 2, `exit=${r.exit}\n${r.err}`);
      }
    }
    for (const c of escritas(alvoWt)) passa(`(worktree) ${c.split(' ')[0]} no proprio worktree por /c/`, comando('Bash', c), CFG_SEM_MAPA);
  } else {
    console.log('pulado: caminho /c/ do Git Bash so existe no Windows (julgamento de worktree)');
  }

  // Destino na pasta do usuario fica fora do repositorio: `~` e a casa, nao uma pasta do projeto.
  for (const c of [
    `cp ${SRC_A4} ~/backup/`, `cp ${SRC_A4} ~`, `cp -t ~/backup ${SRC_A4}`, `cp ${SRC_A4} ~/copia.prw`,
    `cat ${SRC_A4} > ~/copia.prw`, `cat ${SRC_A4} | tee ~/copia.prw`,
  ]) passa(`Bash ${c}`, comando('Bash', c));
  for (const c of [`Copy-Item ${SRC_A4} ~/backup/`, `Copy-Item ${SRC_A4} ~/copia.prw`, `Copy-Item ${SRC_A4} ~`]) {
    passa(`PowerShell ${c}`, comando('PowerShell', c));
  }
  barra('Write em pasta chamada ~ dentro do repositorio', payload({
    tool: 'Write', input: { file_path: path.join(wt, '~', 'X.prw'), content: '' }, cwd: wt, agente: RF,
  }));
  fs.mkdirSync(path.join(wt, '~'));
  barra('Bash cp para "~/" quando a pasta ~ existe no repositorio', comando('Bash', `cp ${SRC_A4} "~/X.prw"`));
  fs.rmdirSync(path.join(wt, '~'));
  barra('Bash cp para pasta com til no nome, dentro do repositorio', comando('Bash', `cp ${SRC_A4} cliente-a/v~1/X.prw`));
  // Valor de opcao nao e arquivo gravado.
  for (const c of [
    `touch --reference ${SRC_A4} notas.txt`, `touch --ref ${SRC_A4} notas.txt`, `touch --reference=${SRC_A4} notas.txt`,
    `touch -cr ${SRC_A4} notas.txt`, `touch -r ${SRC_A4} notas.txt`, 'sed -i --file regra.prw README.md',
  ]) passa(`Bash ${c}`, comando('Bash', c));
  for (const c of [
    `touch --reference README.md ${SRC_A4}`, `touch -cr README.md ${SRC_A4}`, `touch --date now ${SRC_A4}`,
    `touch --no-create ${SRC_A4}`, `sed -i --expression s/a/b/ ${SRC_A4}`, `sed -i --expression=s/a/b/ ${SRC_A4}`, `sed -i --expression=s/a/b/ ${SRC_A4} README.md`,
    `sed -i --file regra.sed ${SRC_A4}`, `sed -i --follow-symlinks s/a/b/ ${SRC_A4}`, `git -C cliente-a mv src/fonte.prw src/outro.prw`,
    `flock /tmp/l cp README.md ${SRC_A4}`,
  ]) barra(`Bash ${c}`, comando('Bash', c));

  // New-Item com -Value grande: o valor nao e caminho, e o gate segue barato e julgando.
  for (const [nome, sep] of [['virgula', ','], ['espaco e virgula', ' , ']]) {
    const grande = Array.from({ length: 20000 }, (_, i) => `d${i}`).join(sep);
    for (const cmdlet of ['New-Item -ItemType File -Path', 'New-Item -ItemType Directory -Path', 'mkdir -Path']) {
      const antes = Date.now();
      const r = rodar(payload({ tool: 'PowerShell', input: { command: `${cmdlet} "${principal}/zz" -Value ${sep === ',' ? `"${grande}"` : grande}` }, cwd: wt, agente: RF }), CFG_SEM_MAPA);
      const ms = Date.now() - antes;
      verifica(`barra (worktree) ${cmdlet} no principal com -Value de 20 mil itens (${nome}), abaixo de 10 s`, r.exit === 2 && ms < 10000, `exit=${r.exit} ${ms} ms\n${String(r.err).slice(0, 300)}`);
    }
  }
  passa('PowerShell New-Item de arquivo nao cria pasta', comando('PowerShell', `New-Item -ItemType File -Path cliente-a/v1.2; Copy-Item ${SRC_A4} cliente-a/v1.2`));
  passa('PowerShell -Value que cita pasta nao cria pasta', comando('PowerShell', `New-Item -ItemType File -Path notas.txt -Value directory,cliente-a/v1.2; Copy-Item ${SRC_A4} cliente-a/v1.2`));
  for (const c of [
    `New-Item cliente-a/v1.2 -ItemType Directory -Force; Copy-Item ${SRC_A4} cliente-a/v1.2`,
    `ni -Type:Directory cliente-a/v1.2; Copy-Item ${SRC_A4} cliente-a/v1.2`,
    `New-Item -it dir -Path cliente-a, x -Name v1.2; Copy-Item ${SRC_A4} cliente-a/v1.2`,
    `mkdir x, cliente-a/v1.2 -Force; Copy-Item ${SRC_A4} cliente-a/v1.2`,
    `md -Name v1.2 -Path cliente-a; Copy-Item ${SRC_A4} cliente-a/v1.2`,
  ]) barra(`PowerShell ${c}`, comando('PowerShell', c));

  // Nome de escritor que e so argumento de outro comando nao escreve nada.
  for (const escritor of ['cp', 'mv', 'tee', 'sed -i', 'install', 'ln', 'touch', 'dd']) {
    for (const c of [
      `grep -n ${escritor} cliente-a/src/fonte.prw`,
      `grep -rn ${escritor} cliente-a/src/fonte.prw cliente-a/src/outro.prw`,
      `echo ${escritor} cliente-a/src/fonte.prw cliente-a/src/outro.prw`,
      `git log --grep ${escritor} -- cliente-a/src/fonte.prw cliente-a/src/outro.prw`,
      `find cliente-a/src/fonte.prw -name ${escritor} -type f`,
      `test ${escritor} = cliente-a/src/fonte.prw`,
      `cat 2>/dev/null ${escritor} cliente-a/src/fonte.prw`,
      `git -C . grep ${escritor} cliente-a/src/fonte.prw cliente-a/src/outro.prw`,
    ]) passa(`Bash ${c}`, comando('Bash', c));
    const ps = `Select-String ${escritor} cliente-a/src/fonte.prw, cliente-a/src/outro.prw`;
    passa(`PowerShell ${ps}`, comando('PowerShell', ps));
  }
  passa('Bash rg cp -t sh, sem mapa e com cwd no principal', payload({
    tool: 'Bash', input: { command: 'rg cp -t sh' }, cwd: principal, agente: RF,
  }), CFG_SEM_MAPA);
  for (const [rotulo, cfg] of [['com mapa', CFG_COM_MAPA], ['sem mapa', CFG_SEM_MAPA]]) {
    for (const nome of ['cp', 'mv']) {
      const c = `${nome} ${FORA_A4}/fonte.prw -Destination ${FORA_A4}/copia.prw`;
      passa(`PowerShell ${nome} -Destination de fora para fora, cwd no principal, ${rotulo}`, payload({
        tool: 'PowerShell', input: { command: c }, cwd: principal, agente: RF,
      }), cfg);
    }
  }
  for (const c of ['cp README.md cliente-a/Fontes/X.prw', 'mv README.md -Destination cliente-a/Fontes/X.prw',
    'cp cliente-a/src/fonte.prw cliente-a/Fontes', 'cp -Destination cliente-a/Fontes cliente-a/src/fonte.prw',
    'cp -Destination cliente-a/Fontes/X.prw README.md', 'cp.exe README.md cliente-a/Fontes/X.prw',
    '2>$null cp README.md cliente-a/Fontes/X.prw', 'wsl cp README.md cliente-a/Fontes/X.prw',
    'wsl cp -t cliente-a/Fontes cliente-a/src/fonte.prw']) barra(`PowerShell ${c}`, comando('PowerShell', c));
  for (const c of [`cp -Destination ${FORA_A4} cliente-a/src/fonte.prw`,
    `cp -Destination ${FORA_A4}/fonte.bak cliente-a/src/fonte.prw`,
    `cp -Force -Destination ${FORA_A4} cliente-a/src/fonte.prw`,
    `cp -Destination ${FORA_A4} -Path cliente-a/src/fonte.prw`, `cp.exe -t ${FORA_A4} cliente-a/src/fonte.prw`]) passa(`PowerShell ${c}`, comando('PowerShell', c));
  // E onde o shell executa o nome, a trava segue valendo.
  for (const c of [
    '( cp README.md cliente-a/Fontes/X.prw )',
    '{ cp README.md cliente-a/Fontes/X.prw; }',
    '2>/dev/null mv README.md cliente-a/Fontes/X.prw',
    'echo x | 2>/dev/null tee cliente-a/Fontes/X.prw',
    'if true; then sed -i s/a/b/ cliente-a/src/fonte.prw; fi',
    'find . -name cp -exec mv README.md cliente-a/Fontes/X.prw \\;',
    'find . -name x -exec env A=1 tee cliente-a/Fontes/X.prw \\;',
    'find . -name x -exec true \\; -execdir cp README.md cliente-a/Fontes/X.prw \\;',
    'echo README.md | xargs -I ARQ cp ARQ cliente-a/Fontes/X.prw',
    // Lancador ou opcao que a trava nao conhece: o nome do escritor segue valendo.
    'setsid cp README.md cliente-a/Fontes/X.prw',
    'busybox sed -i s/a/b/ cliente-a/src/fonte.prw',
    'ionice -c 3 cp README.md cliente-a/Fontes/X.prw',
    'echo x | setsid tee cliente-a/Fontes/X.prw',
    'xargs -L 1 cp README.md cliente-a/Fontes/X.prw',
    'xargs --arg-file lista.txt cp -t cliente-a/Fontes cliente-a/src/fonte.prw',
    'find . -name x -exec setsid cp README.md cliente-a/Fontes/X.prw \\;',
    'setsid find . -name x -exec cp README.md cliente-a/Fontes/X.prw \\;',
    'git mv README.md cliente-a/Fontes/X.prw',
    'git -C . mv cliente-a/src/fonte.prw cliente-a/Fontes/',
    'git submodule foreach cp README.md cliente-a/Fontes/X.prw',
    // Fora do -exec, o `;` escapado e um argumento como outro qualquer.
    'touch a.txt \\; cliente-a/Fontes/X.prw',
    'tee a.txt ";" cliente-a/Fontes/X.prw b.txt',
  ]) barra(`Bash ${c}`, comando('Bash', c));

  // Casos legitimos que passam.
  for (const c of [
    'cp -t ferramentas README.md',
    "sed -i 's/a.prw/b.prw/' README.md",
    'cp README.md cliente-a/Fontes/',
    'for f in A B; do touch ferramentas/$f.txt; done',
    'for f in A B; do echo x > ferramentas/$f.txt; done',
    'for f in A B; do touch cliente-a/Fontes/$f; done',
    'cp cliente-a/src/fonte.prw cliente-a/src/copia.txt',
  ]) passa(`Bash ${c}`, comando('Bash', c));
  for (const c of [
    'Copy-Item README.md cliente-a/Fontes',
    `Copy-Item cliente-a/src/fonte.prw "${FORA}"`,
    'Get-Content cliente-a/src/fonte.prw',
  ]) passa(`PowerShell ${c}`, comando('PowerShell', c));
  passa('Write .py no mesmo repositorio conduzido', payload({
    tool: 'Write', input: { file_path: path.join(wt, 'ferramentas', 'gera.py'), content: '' }, cwd: wt, agente: RF,
  }));
  passa('Write .js e .dart no mesmo repositorio conduzido', payload({
    tool: 'Write', input: { file_path: path.join(wt, 'web', 'app.js'), content: '' }, cwd: wt, agente: RF,
  }));
  passa('Read de .prw', payload({
    tool: 'Read', input: { file_path: path.join(wt, 'cliente-a', 'src', 'fonte.prw') }, cwd: wt, agente: RF,
  }));
  passa('Bash grep em .prw (leitura)', payload({
    tool: 'Bash', input: { command: 'grep -n foo cliente-a/src/fonte.prw' }, cwd: wt, agente: RF,
  }));
  passa('Bash cp de .prw para fora do repositorio', payload({
    tool: 'Bash', input: { command: `cp cliente-a/src/fonte.prw "${FORA}/"` }, cwd: wt, agente: RF,
  }));
  passa('Bash git commit com .prw no texto da mensagem', payload({
    tool: 'Bash', input: { command: "git commit -m 'ajusta X.prw' -m 'corpo sem arquivo'" }, cwd: wt, agente: RF,
  }));
  passa('repositorio protheus sem mapa instalado (.prw)', payload({
    tool: 'Write', input: { file_path: path.join(wt, 'cliente-a', 'Fontes', 'X.prw'), content: '' }, cwd: wt, agente: RF,
  }), CFG_SEM_MAPA);
  passa('conversa principal (sem agent_id) grava .prw', payload({
    tool: 'Write', input: { file_path: path.join(wt, 'cliente-a', 'Fontes', 'X.prw'), content: '' }, cwd: wt,
  }));
  passa('agente de outro plugin (protheus) grava .prw', payload({
    tool: 'Write', input: { file_path: path.join(wt, 'cliente-a', 'Fontes', 'X.prw'), content: '' }, cwd: wt, agente: OUTRO,
  }));

  // Comentario e corpo de heredoc que e dado citam o fonte sem gravar (3a revisao, A1).
  const F = 'cliente-a/src/fonte.prw';
  for (const [rotulo, cmd] of [
    ['comentario na linha de cima', `# do not touch ${F}\ngrep -n User ${F}`],
    ['comentario no fim da linha', `advpls appre ${F} # sem touch ${F}`],
    ['comentario depois de cp', 'cp README.md notas.txt # backup do fonte.prw'],
    ['comentario depois de mv', 'mv README.md notas.txt # era fonte.prw'],
    ['comentario depois de tee', 'cat README.md | tee notas.txt # nao fonte.prw'],
    ['comentario depois de touch', 'touch notas.txt # nao fonte.prw'],
    ['comentario depois de sed -i', "sed -i 's/a/b/' README.md # nao fonte.prw"],
    ['comentario com ponto e virgula', `grep User ${F} # antes ; touch ${F}`],
    ['comentario com redirecionamento', `grep User ${F} # antes > ${F}`],
    ['comentario dentro de bash -c', `bash -c 'grep User ${F} # touch ${F}'`],
    ['corpo de heredoc que e dado', `cat > notas.txt <<'EOF'\ntouch ${F}\nEOF`],
    ['heredoc que e dado dentro de substituicao', `echo "$(cat <<'EOF'\nnao rode\ntouch ${F}\nEOF\n)"`],
    ['heredoc com apostrofo dentro de substituicao', `echo "$(cat <<'EOF'\ndon't\ntouch ${F}\nEOF\n)"`],
  ]) passa(`Bash ${rotulo}`, comando('Bash', cmd));
  for (const [rotulo, cmd] of [
    ['comentario na linha de cima', `# antes do cp do ${F}\nGet-Content ${F}`],
    ['comentario depois de Copy-Item', 'Copy-Item README.md notas.txt # backup do fonte.prw'],
  ]) passa(`PowerShell ${rotulo}`, comando('PowerShell', cmd));
  // Vizinhos: o # que nao abre comentario, e o comando real em volta do comentario.
  for (const [rotulo, cmd] of [
    ['comentario depois da escrita', `touch ${F} # nota`],
    ['escrita na linha depois do comentario', `# nota\ntouch ${F}`],
    ['# no meio do nome', 'touch cliente-a/src/a#b.prw'],
    ['# entre aspas', `echo 'a # b' ; touch ${F}`],
    ['# de ${#a}', `a=1; echo ${'$'}{#a} ; touch ${F}`],
    ['# de $#', `echo $# ; touch ${F}`],
    ['redirecionamento antes do comentario', `echo x >${F} #c`],
    ['heredoc com apostrofo e # entre aspas', `cat <<EOF\ndon't\nEOF\necho 'a # b' ; touch ${F}`],
    ['heredoc que grava o fonte', `cat > ${F} <<'EOF'\n# x\nEOF`],
    ['heredoc que o bash executa', `bash <<'EOF'\ntouch ${F}\nEOF`],
    ['escrita dentro de bash -c com comentario', `bash -c 'touch ${F} # nota'`],
    ['<< entre aspas de substituicao nao abre heredoc', `echo "$(echo 'a << FIM')"\ntouch ${F}\nFIM`],
    ['<< entre aspas depois de substituicao nao abre heredoc', `echo "$(date) y" "a << FIM b"\ntouch ${F}\nFIM`],
  ]) barra(`Bash ${rotulo}`, comando('Bash', cmd));
  for (const [rotulo, cmd] of [
    ['comentario de bloco antes da escrita', `<# c #> New-Item ${F}`],
    ['comentario de bloco no meio da escrita', `Set-Content <# c #> ${F} x`],
    ['# entre aspas', `Write-Output 'a # b' ; Set-Content ${F} x`],
  ]) barra(`PowerShell ${rotulo}`, comando('PowerShell', cmd));
  // git -C muda a pasta do mv (3a revisao, A3).
  const WT_SL = wt.replace(/\\/g, '/');
  const deFora = (cmd) => payload({ tool: 'Bash', input: { command: cmd }, cwd: FORA, agente: RF });
  barra('git -C <pasta> mv de fora do repositorio', deFora(`git -C ${WT_SL}/cliente-a mv src/fonte.prw src/novo.prw`));
  barra('git -C cumulativo com -c no meio', deFora(`git -C ${WT_SL} -c a.b=c -C cliente-a mv src/fonte.prw src/novo.prw`));
  passa('git -C <pasta> mv de arquivo sem dono', deFora(`git -C ${WT_SL} mv README.md LEIA.md`));

  // Atalho de pasta (junction) para dentro do repositorio conduzido: a raiz e a do destino real.
  const OUTRO_REPO = path.join(RAIZ, 'outro-repo');
  fs.mkdirSync(OUTRO_REPO);
  spawnSync('git', ['init', '-q', OUTRO_REPO], { windowsHide: true });
  for (const [rotulo, pasta] of [['fora de repositorio', FORA], ['dentro de outro repositorio', OUTRO_REPO]]) {
    fs.symlinkSync(path.join(wt, 'cliente-a', 'src'), path.join(pasta, 'atalho'), 'junction');
    barra(`Write por atalho ${rotulo}`, payload({ tool: 'Write', input: { file_path: path.join(pasta, 'atalho', 'fonte.prw'), content: 'x' }, cwd: pasta, agente: RF }));
    barra(`Bash por atalho ${rotulo}`, payload({ tool: 'Bash', input: { command: 'touch atalho/fonte.prw' }, cwd: pasta, agente: RF }));
  }
  passa('Write de .prw fora de repositorio, ao lado do atalho', payload({ tool: 'Write', input: { file_path: path.join(FORA, 'x.prw'), content: 'x' }, cwd: FORA, agente: RF }));

  // A2: a trava custa processo git so para extensao exclusiva, e um por repositorio, nao um por alvo.
  // Conta os `git` que o gate abre com um preload que embrulha spawnSync/execFileSync. A base e o mesmo
  // payload com agente que nao passa pela trava (general-purpose): a diferenca e o custo da trava.
  const PRELOAD = path.join(RAIZ, 'conta-git.cjs');
  fs.writeFileSync(PRELOAD, [
    "const cp = require('child_process');",
    "const fs = require('fs');",
    "const path = require('path');",
    "for (const nome of ['spawnSync', 'execFileSync']) {",
    "  const orig = cp[nome];",
    "  cp[nome] = function (arquivo) {",
    "    if (path.basename(String(arquivo)).toLowerCase().replace('.exe', '') === 'git') fs.appendFileSync(process.env.CONTA_GIT_ARQ, 'git' + String.fromCharCode(10));",
    "    return orig.apply(this, arguments);",
    "  };",
    "}",
  ].join('\n'));
  let contagens = 0;
  const gits = (p, cfg = CFG_COM_MAPA) => {
    const arq = path.join(RAIZ, `git-${++contagens}.txt`);
    fs.writeFileSync(arq, '');
    const r = spawnSync(process.execPath, ['--require', PRELOAD, GATE], {
      input: JSON.stringify(p),
      env: { ...ambiente(cfg), CONTA_GIT_ARQ: arq },
      encoding: 'utf8',
      windowsHide: true,
      timeout: 60000,
    });
    const linhas = fs.readFileSync(arq, 'utf8').split(String.fromCharCode(10)).filter(Boolean).length;
    return { exit: r.status, gits: linhas };
  };
  const bash = (agente, cmd, cwdX = wt) => payload({ tool: 'Bash', input: { command: cmd }, cwd: cwdX, agente });
  const nomes = (n, pre, ext) => Array.from({ length: n }, (_, i) => `${pre}${i}${ext}`).join(' ');
  // Git que a trava abre: o gate com o agente do rainforest menos o gate com agente que nao passa pela trava.
  const custoDaTrava = (cmd, cwdX = wt, cfg = CFG_COM_MAPA) => {
    const comTrava = gits(bash(RF, cmd, cwdX), cfg);
    const semTrava = gits(bash('general-purpose', cmd, cwdX), cfg);
    return { exitComTrava: comTrava.exit, exitSemTrava: semTrava.exit, custo: comTrava.gits - semTrava.gits };
  };
  const FORA_SL = FORA.replace(/\\/g, '/');

  const txt1 = custoDaTrava(`touch ${nomes(1, 'a', '.txt')}`);
  const txt20 = custoDaTrava(`touch ${nomes(20, 'a', '.txt')}`);
  verifica('A2 .txt: 20 arquivos custam o mesmo que 1 na trava (zero git)',
    txt1.custo === 0 && txt20.custo === 0 && txt20.exitComTrava === 0,
    `1 arquivo: ${JSON.stringify(txt1)}; 20 arquivos: ${JSON.stringify(txt20)}`);

  const fora1 = custoDaTrava(`touch ${nomes(1, `${FORA_SL}/a`, '.prw')}`);
  const fora20 = custoDaTrava(`touch ${nomes(20, `${FORA_SL}/a`, '.prw')}`);
  verifica('A2 .prw fora de repositorio: 20 arquivos custam o mesmo que 1 (um estado por pasta)',
    fora1.custo === fora20.custo && fora20.exitComTrava === 0 && fora20.exitSemTrava === 0,
    `1 arquivo: ${JSON.stringify(fora1)}; 20 arquivos: ${JSON.stringify(fora20)}`);

  // Barrado na primeira ocorrencia: o exit e imediato, entao compara-se o agente do rainforest sozinho.
  const prw1 = gits(bash(RF, `touch ${nomes(1, 'cliente-a/Fontes/a', '.prw')}`));
  const prw20 = gits(bash(RF, `touch ${nomes(20, 'cliente-a/Fontes/a', '.prw')}`));
  verifica('A2 .prw em repositorio conduzido: 20 arquivos saem 2 com o mesmo custo de 1',
    prw1.exit === 2 && prw20.exit === 2 && prw1.gits === prw20.gits,
    `1 arquivo: ${JSON.stringify(prw1)}; 20 arquivos: ${JSON.stringify(prw20)}`);

  // Mapa instalado e repositorio sem trilho: um estado por repositorio, nao por pasta.
  const semTrilho = path.join(RAIZ, 'sem-trilho');
  fs.mkdirSync(semTrilho, { recursive: true });
  git(semTrilho, ['init', '-q']);
  git(semTrilho, ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'base']);
  const semTrilhoWt = path.join(RAIZ, 'sem-trilho-wt');
  git(semTrilho, ['worktree', 'add', '-q', '-b', 'trabalho', semTrilhoWt]);
  const pastas = (n) => Array.from({ length: n }, (_, i) => {
    fs.mkdirSync(path.join(semTrilhoWt, `p${i}`), { recursive: true });
    return `p${i}/a.prw`;
  }).join(' ');
  const dist1 = custoDaTrava(`touch ${pastas(1)}`, semTrilhoWt);
  const dist20 = custoDaTrava(`touch ${pastas(20)}`, semTrilhoWt);
  verifica('A2 .prw em 20 pastas de repositorio nao conduzido custa o mesmo que em 1',
    dist1.custo === dist20.custo && dist20.exitComTrava === 0,
    `1 pasta: ${JSON.stringify(dist1)}; 20 pastas: ${JSON.stringify(dist20)}`);

  const semMapa = custoDaTrava(`touch ${nomes(20, 'cliente-a/Fontes/a', '.prw')}`, wt, CFG_SEM_MAPA);
  verifica('A2 sem mapa instalado: a trava nao abre processo nenhum',
    semMapa.custo === 0 && semMapa.exitComTrava === 0,
    JSON.stringify(semMapa));

  console.log(`A2 medido (git abertos pela trava): .txt 1=${txt1.custo} 20=${txt20.custo}; .prw fora 1=${fora1.custo} 20=${fora20.custo}; .prw conduzido 1=${prw1.gits} 20=${prw20.gits}; sem mapa=${semMapa.custo}`);
  console.log(`\n${ok} ok, ${falhas} falha(s)`);
  return falhas;
}

let codigo = 1;
try {
  codigo = main() === 0 ? 0 : 1;
} finally {
  fs.rmSync(RAIZ, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(codigo);
