#!/usr/bin/env node
'use strict';
// Bateria de scripts/conferir-skill-de-app.cjs (plano 2026-12-21, tarefa 1).
// Uso: node scripts/testa-conferir-skill-de-app.cjs
//
// Cada caso monta uma skill numa pasta de mkdtemp, roda a linha de comando de
// verdade e compara a saída inteira: as recusas saem exatas, com arquivo, linha
// e motivo. Nenhum caso lê o fonte da lib. Os textos de fixture que mencionam
// pkill, taskkill e Stop-Process são dado gravado em arquivo; esta bateria nunca
// executa esses comandos.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const CLI = path.resolve(__dirname, 'conferir-skill-de-app.cjs');
const NOME = 'verificar-loja';

const SKILL_PADRAO = [
  '---',
  'name: verificar-loja',
  'description: Sobe a loja e confere a tela de pedido no navegador.',
  '---',
  '',
  '# Verificar loja',
  '',
  '## Subir',
  'Rode o app na pasta da loja e espere a porta responder.',
  '',
  '## Conferir',
  'Abra a tela de pedido e confira o total.',
  '',
  '## Dirigir',
  'Clique em Novo pedido e preencha o campo cliente.',
  '',
  '## Prova',
  'Compare o total com o valor esperado.',
  '',
  '## Limpar',
  'Desligue o que você subiu, pelo PID anotado em `.run/<pid>`.',
  '',
  '## Ajudantes',
  'Veja `funcionalidades/README.md` para as telas.',
  '',
].join('\n');

const INDICE_PADRAO = ['# Funcionalidades', '', '- [Pedido](pedido.md)', ''].join('\n');

const PEDIDO_PADRAO = [
  '# Pedido',
  '',
  '## Partes',
  'Tela e botão salvar.',
  '',
  '## Como chegar',
  'Menu Vendas, depois Pedidos.',
  '',
  '## Como dirigir',
  'Preencha o cliente e clique em salvar.',
  '',
  '## Armadilhas',
  'O total some se o cliente estiver vazio.',
  '',
].join('\n');

const raizes = [];
let oks = 0;
let falhas = 0;

function registrar(nome, erros) {
  if (erros.length === 0) {
    oks++;
    console.log(`ok  ${nome}`);
  } else {
    falhas++;
    console.log(`NOK ${nome}: ${erros.join(' | ')}`);
  }
}

function nova() {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-de-app-'));
  raizes.push(r);
  return r;
}

function escrever(base, rel, txt) {
  const p = path.join(base, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, txt);
}

function ler(base, rel) {
  return fs.readFileSync(path.join(base, rel), 'utf8');
}

// Número da linha (1-based) da n-ésima ocorrência do trecho no texto.
function linhaDe(txt, trecho, n = 1) {
  let achadas = 0;
  const linhas = txt.split(/\r?\n/);
  for (let i = 0; i < linhas.length; i++) {
    if (linhas[i].includes(trecho)) {
      achadas++;
      if (achadas === n) return i + 1;
    }
  }
  throw new Error(`trecho não achado na fixture: ${trecho}`);
}

function montarPadrao(raiz) {
  const pasta = path.join(raiz, '.claude', 'skills', NOME);
  escrever(pasta, 'SKILL.md', SKILL_PADRAO);
  escrever(pasta, 'funcionalidades/README.md', INDICE_PADRAO);
  escrever(pasta, 'funcionalidades/pedido.md', PEDIDO_PADRAO);
  return pasta;
}

function rodar(args) {
  // O teto de tempo faz a leitura que não termina virar falha (status null), e não bateria parada.
  return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
}

function linhasDe(texto) {
  return texto.split(/\r?\n/).filter((l) => l !== '');
}

/**
 * Caso de conferir. `mudar` altera a skill padrão; `esperar(pasta)` devolve o
 * que a saída tem de ser, já com as linhas calculadas sobre a fixture alterada.
 */
function casoConferir(nome, mudar, esperar) {
  const raiz = nova();
  const pasta = montarPadrao(raiz);
  if (mudar) mudar(pasta);
  const esp = esperar(pasta);
  const r = rodar(['conferir', '--pasta', pasta]);
  const erros = [];
  if (r.status !== esp.exit) erros.push(`exit ${r.status}, esperado ${esp.exit}`);
  if (esp.erro) {
    const obtido = linhasDe(r.stderr);
    if (JSON.stringify(obtido) !== JSON.stringify(esp.erro)) {
      erros.push(`stderr ${JSON.stringify(obtido)} != ${JSON.stringify(esp.erro)}`);
    }
  } else if (linhasDe(r.stderr).length !== 0) {
    erros.push(`stderr deveria estar vazio: ${JSON.stringify(r.stderr)}`);
  }
  if (esp.exit === 0 && !r.stdout.startsWith('ok: ')) {
    erros.push(`stdout sem "ok: ": ${JSON.stringify(r.stdout)}`);
  }
  registrar(nome, erros);
}

const OK = () => ({ exit: 0 });

// Sobrescreve o SKILL.md com a transformação pedida, sem mexer no resto.
function trocarSkill(fn) {
  return (p) => escrever(p, 'SKILL.md', fn(ler(p, 'SKILL.md')));
}

function anexarSkill(trecho) {
  return trocarSkill((t) => t + trecho);
}

// Substitui o corpo da seção "## Limpar" até "## Ajudantes".
function corpoLimpar(novo) {
  return trocarSkill((t) => t.replace(/## Limpar\n[\s\S]*?(?=## Ajudantes)/, `## Limpar\n${novo}`));
}

// ---------------------------------------------------------------- vizinhos legítimos

casoConferir('V01 skill completa passa', null, OK);

casoConferir(
  'V02 skill com CRLF e BOM passa',
  (p) => {
    for (const rel of ['SKILL.md', 'funcionalidades/README.md', 'funcionalidades/pedido.md']) {
      escrever(p, rel, '\uFEFF' + ler(p, rel).replace(/\r?\n/g, '\r\n'));
    }
  },
  OK,
);

casoConferir(
  'V03 name e description entre aspas passam',
  trocarSkill((t) => t.replace('name: verificar-loja', 'name: "verificar-loja"').replace(/description: (.*)/, "description: 'Sobe a loja.'")),
  OK,
);

casoConferir('V04 seção a mais é aceita', anexarSkill('\n## Extra\nQualquer coisa.\n'), OK);

casoConferir(
  'V05 seção com bloco de código não é vazia',
  corpoLimpar('```bash\necho parar\n```\n\n'),
  OK,
);

casoConferir(
  'V06 prosa que proíbe pkill não conta',
  anexarSkill('\nNunca use `pkill` nem `taskkill /IM` para encerrar o app.\n'),
  OK,
);

casoConferir(
  'V07 encerrar por PID ou por Id não conta',
  (p) => {
    escrever(p, 'scripts/parar.ps1', 'Stop-Process -Id 42\nGet-Process -Id 42 | Stop-Process\n');
    anexarSkill('\n```bash\ntaskkill /PID 42 /F\n```\n')(p);
  },
  OK,
);

casoConferir(
  'V08 comentário de script com pkill ou killall não conta',
  (p) => {
    escrever(p, 'scripts/limpar.sh', '# pkill -f servidor\n');
    escrever(p, 'scripts/limpa.cjs', '// killall node\n');
  },
  OK,
);

casoConferir(
  'V09 link com ./ e âncora é aceito',
  (p) => escrever(p, 'funcionalidades/README.md', '# Funcionalidades\n\n- [Pedido](./pedido.md#topo)\n'),
  OK,
);

casoConferir(
  'V10 link com :// e link que sai da pasta são ignorados',
  (p) => escrever(p, 'funcionalidades/README.md', INDICE_PADRAO + '- [Site](https://exemplo.com/x.md)\n- [Fora](../outro/y.md)\n'),
  OK,
);

casoConferir(
  'V11 subpasta em funcionalidades não é funcionalidade',
  (p) => escrever(p, 'funcionalidades/rascunho/x.md', 'rascunho sem seções\n'),
  OK,
);

casoConferir(
  'V12 "para definir" em prosa não é marcador',
  anexarSkill('\nUse a tela para definir o preço.\n'),
  OK,
);

casoConferir(
  'V13 link com título é aceito',
  (p) => escrever(p, 'funcionalidades/README.md', '# Funcionalidades\n\n- [Pedido](pedido.md "Tela de pedido")\n'),
  OK,
);

casoConferir(
  'V14 "<!--" entre crases não abre comentário',
  trocarSkill((t) => t.replace('Clique em Novo pedido', 'O aviso começa com `<!--`. Clique em Novo pedido') + '\nE termina com `-->`.\n'),
  OK,
);

casoConferir(
  'V15 cerca em lista fecha, e a prosa depois dela não é código',
  anexarSkill('\n1. Pare o app:\n\n    ```bash\n    echo parar\n    ```\n\n   Nunca use pkill.\n\n## Extra\nNunca use pkill.\n'),
  OK,
);

casoConferir(
  'V16 três crases abertas e fechadas na mesma linha não abrem bloco',
  anexarSkill('\n```npm start``` sobe o app.\nNunca use pkill.\n'),
  OK,
);

casoConferir(
  'V17 kill por PID, sinal 0 e job do shell não contam',
  (p) => {
    escrever(p, 'scripts/parar.sh', 'kill "$PID"\nkill -0 "$PID"\nkill -TERM $(cat .run/pid)\nkill %1\n');
    anexarSkill('\n```bash\nkill "$PID"\n```\n')(p);
  },
  OK,
);

casoConferir(
  'V18 kill como palavra em texto ou nome em código não conta',
  (p) => escrever(p, 'scripts/aviso.cjs', "console.log('kill the old one');\nkill = require('tree-kill');\n"),
  OK,
);

casoConferir(
  'V19 comentário de .cmd e de .bat não conta',
  (p) => {
    escrever(p, 'scripts/a.cmd', 'REM taskkill /F /IM node.exe\n@rem taskkill /F /IM node.exe\n');
    escrever(p, 'scripts/b.bat', ':: taskkill /F /IM node.exe\n');
  },
  OK,
);

casoConferir(
  'V20 "<!--" dentro de bloco de código não esconde as seções seguintes',
  corpoLimpar('```html\n<!-- cabeçalho\n```\n\n'),
  OK,
);

casoConferir(
  'V21 "<!--" num bloco e "-->" em outro não engolem o que há no meio',
  trocarSkill((t) => t.replace('## Conferir\n', '```html\n<!-- topo\n```\n\n## Conferir\n') + '\n```mermaid\na --> b\n```\n'),
  OK,
);

casoConferir(
  'V22 bloco aberto dentro de comentário não é código',
  trocarSkill((t) => t.replace('## Conferir\n', '<!--\n```bash\npkill -f node\n-->\n\n## Conferir\n')),
  OK,
);

casoConferir(
  'V23 link em comentário, em bloco ou entre crases não entra no índice',
  (p) => escrever(p, 'funcionalidades/README.md', INDICE_PADRAO + '\n<!-- - [Velha](velha.md) -->\n<!--\n- [Outra](outra.md)\n-->\n```md\n- [Exemplo](exemplo.md)\n```\n\nFormato: `[Nome](nome.md)`.\n'),
  OK,
);

casoConferir(
  'V24 aspa sem par seguida de muitas barras termina a tempo',
  (p) => escrever(p, 'scripts/abrir.cmd', `echo Can't open C:${'\\pasta'.repeat(40)}\n`),
  OK,
);

casoConferir(
  'V25 comando citado dentro de aviso que termina em barra não conta',
  (p) => escrever(p, 'scripts/aviso.ps1', `Write-Host "nunca use 'Stop-Process node' em C:\\app\\"\n`),
  OK,
);

// ---------------------------------------------------------------- frontmatter (item 1)

casoConferir(
  'F01 SKILL.md sem frontmatter é recusado',
  trocarSkill((t) => t.split('\n').slice(4).join('\n')),
  () => ({ exit: 1, erro: ['SKILL.md:1: frontmatter ausente'] }),
);

casoConferir(
  'F02 frontmatter sem fechamento é recusado',
  trocarSkill((t) => t.split('\n').filter((_, i) => i !== 3).join('\n')),
  () => ({ exit: 1, erro: ['SKILL.md:1: frontmatter ausente'] }),
);

casoConferir(
  'F03 name diferente do nome da pasta é recusado',
  trocarSkill((t) => t.replace('name: verificar-loja', 'name: outra')),
  (p) => ({ exit: 1, erro: [`SKILL.md:${linhaDe(ler(p, 'SKILL.md'), 'name: outra')}: name "outra" não é o nome da pasta "verificar-loja"`] }),
);

casoConferir(
  'F04 name ausente é recusado com name vazio na linha 1',
  trocarSkill((t) => t.replace('name: verificar-loja\n', '')),
  () => ({ exit: 1, erro: ['SKILL.md:1: name "" não é o nome da pasta "verificar-loja"'] }),
);

casoConferir(
  'F05 description vazia é recusada',
  trocarSkill((t) => t.replace(/description: .*/, 'description:')),
  (p) => ({ exit: 1, erro: [`SKILL.md:${linhaDe(ler(p, 'SKILL.md'), 'description:')}: description vazia`] }),
);

casoConferir(
  'F06 description com > sozinho é recusada como vazia',
  trocarSkill((t) => t.replace(/description: .*/, 'description: >\n  Sobe a loja.')),
  (p) => ({ exit: 1, erro: [`SKILL.md:${linhaDe(ler(p, 'SKILL.md'), 'description:')}: description vazia`] }),
);

for (const marca of ['>-', '|-', '|', '>+', '>2', '>- # resumo']) {
  casoConferir(
    `F06 description com ${marca} é recusada como vazia`,
    trocarSkill((t) => t.replace(/description: .*/, () => `description: ${marca}\n  Sobe a loja.`)),
    (p) => ({ exit: 1, erro: [`SKILL.md:${linhaDe(ler(p, 'SKILL.md'), 'description:')}: description vazia`] }),
  );
}

casoConferir(
  'F07 description ausente é recusada na linha 1',
  trocarSkill((t) => t.replace(/description: .*\n/, '')),
  () => ({ exit: 1, erro: ['SKILL.md:1: description vazia'] }),
);

// ---------------------------------------------------------------- seções (item 2)

casoConferir(
  'F08 seção obrigatória ausente é recusada',
  trocarSkill((t) => t.replace(/## Limpar\n[\s\S]*?(?=## Ajudantes)/, '')),
  () => ({ exit: 1, erro: ['SKILL.md:1: falta a seção "## Limpar"'] }),
);

casoConferir(
  'F09 seção repetida é recusada na segunda ocorrência',
  anexarSkill('\n## Prova\nOutra vez.\n'),
  (p) => ({ exit: 1, erro: [`SKILL.md:${linhaDe(ler(p, 'SKILL.md'), '## Prova', 2)}: seção "## Prova" repetida`] }),
);

casoConferir(
  'F10 seção com só comentário de uma linha é recusada como vazia',
  corpoLimpar('<!-- texto a ser escrito -->\n\n'),
  (p) => ({ exit: 1, erro: [`SKILL.md:${linhaDe(ler(p, 'SKILL.md'), '## Limpar')}: seção "## Limpar" vazia`] }),
);

casoConferir(
  'F11 seção com só comentário de várias linhas é recusada como vazia',
  corpoLimpar('<!--\ntexto a ser escrito\n-->\n\n'),
  (p) => ({ exit: 1, erro: [`SKILL.md:${linhaDe(ler(p, 'SKILL.md'), '## Limpar')}: seção "## Limpar" vazia`] }),
);

casoConferir(
  'F12 seção com só título ### é recusada como vazia',
  corpoLimpar('### Passo 1\n\n'),
  (p) => ({ exit: 1, erro: [`SKILL.md:${linhaDe(ler(p, 'SKILL.md'), '## Limpar')}: seção "## Limpar" vazia`] }),
);

casoConferir(
  'F13 ## Limpar só dentro de bloco de código não vale como seção',
  trocarSkill((t) => t.replace(/## Limpar\n[\s\S]*?(?=## Ajudantes)/, '```md\n## Limpar\nDesligue o app.\n```\n\n')),
  () => ({ exit: 1, erro: ['SKILL.md:1: falta a seção "## Limpar"'] }),
);

// ---------------------------------------------------------------- marcadores (item 6)

const MARCADORES = [
  ['TODO:', 'Passo pendente: TODO: confirmar a porta.', 'TODO:'],
  ['TBD', 'Passo TBD.', 'TBD'],
  ['FIXME', 'Passo FIXME.', 'FIXME'],
  ['a definir', 'Passo a definir.', 'a definir'],
  ['A DEFINIR em caixa alta', 'Passo A DEFINIR.', 'A DEFINIR'],
  ['<app>', 'Abra o <app> na porta.', '<app>'],
  ['<comando>', 'Rode <comando> antes.', '<comando>'],
  ['<funcionalidade>', 'Veja <funcionalidade> aqui.', '<funcionalidade>'],
  ['<preencher...>', 'Preencha <preencher o nome>.', '<preencher o nome>'],
];

for (const [rotulo, linha, achado] of MARCADORES) {
  casoConferir(
    `F14 marcador ${rotulo} é recusado`,
    anexarSkill(`\n${linha}\n`),
    (p) => ({ exit: 1, erro: [`SKILL.md:${linhaDe(ler(p, 'SKILL.md'), linha)}: marcador por preencher: "${achado}"`] }),
  );
}

casoConferir(
  'F15 marcador dentro de bloco de código também é recusado',
  anexarSkill('\n```\nTBD\n```\n'),
  (p) => ({ exit: 1, erro: [`SKILL.md:${linhaDe(ler(p, 'SKILL.md'), 'TBD')}: marcador por preencher: "TBD"`] }),
);

casoConferir(
  'F16 marcador em funcionalidade é recusado',
  (p) => escrever(p, 'funcionalidades/pedido.md', PEDIDO_PADRAO + 'Falta: TODO: ver o campo.\n'),
  (p) => ({ exit: 1, erro: [`funcionalidades/pedido.md:${linhaDe(ler(p, 'funcionalidades/pedido.md'), 'TODO:')}: marcador por preencher: "TODO:"`] }),
);

// ---------------------------------------------------------------- encerra por nome (item 7)

casoConferir(
  'F17 taskkill /IM em bloco de código do md é recusado',
  anexarSkill('\n```bash\ntaskkill /IM node.exe /F\n```\n'),
  (p) => ({ exit: 1, erro: [`SKILL.md:${linhaDe(ler(p, 'SKILL.md'), 'taskkill')}: encerra processo por nome: "taskkill /IM node.exe /F"`] }),
);

const CERCAS_RECUADAS = [
  ['em item de lista', '10. Pare o servidor:\n\n    ```bash\n    pkill -f node\n    ```\n', 'pkill -f node'],
  ['em sublista', '- Fim\n  - Pare:\n\n      ~~~\n      pkill -f node\n      ~~~\n', 'pkill -f node'],
  ['na linha do marcador de lista', '- ```bash\n  pkill -f node\n  ```\n', 'pkill -f node'],
  ['em citação', '> ```bash\n> pkill -f node\n> ```\n', '> pkill -f node'],
  ['depois de cerca mais recuada, que é conteúdo', '```bash\necho a\n    ```\npkill -f node\n```\n', 'pkill -f node'],
];
for (const [rotulo, trecho, achado] of CERCAS_RECUADAS) {
  casoConferir(
    `F17 pkill em bloco ${rotulo} é recusado`,
    anexarSkill(`\n${trecho}`),
    (p) => ({ exit: 1, erro: [`SKILL.md:${linhaDe(ler(p, 'SKILL.md'), 'pkill -f node')}: encerra processo por nome: "${achado}"`] }),
  );
}

// As formas que o gate-matar-por-nome barra: o que ele recusa na sessão não pode estar na skill.
const FORMAS_DO_GATE = [
  'taskkill -F -IM node.exe',
  'taskkill /F /FI "IMAGENAME eq node.exe"',
  'kill $(pgrep -f "next dev")',
  'pgrep -f node | xargs kill -9',
  'kill $(pidof node)',
  'Stop-Process node -Force',
  'Stop-Process -n node',
  'spps node',
  'Get-Process node | Stop-Process -Id 42',
  '*) pkill -f node ;;',
];
for (const forma of FORMAS_DO_GATE) {
  casoConferir(
    `F17 ${forma} em bloco de código é recusado`,
    (p) => anexarSkill(`\n\`\`\`bash\n${forma}\n\`\`\`\n`)(p),
    (p) => ({ exit: 1, erro: [`SKILL.md:${linhaDe(ler(p, 'SKILL.md'), forma)}: encerra processo por nome: "${forma}"`] }),
  );
}

const EM_SCRIPT = [
  ['taskkill /IM em .cmd', 'scripts/para.cmd', '@echo off\ntaskkill /F /IM node.exe\n', 2, 'taskkill /F /IM node.exe'],
  ['taskkill /IM em .bat', 'scripts/para.bat', 'taskkill /F /IM node.exe\n', 1, 'taskkill /F /IM node.exe'],
  ['string de .ps1 que termina em barra', 'scripts/para.ps1', '$cmd = \'Get-Process node | Stop-Process; cd C:\\app\\\'\n', 1, '$cmd = \'Get-Process node | Stop-Process; cd C:\\app\\\''],
  ['pkill em .bash', 'scripts/para.bash', 'pkill -f node\n', 1, 'pkill -f node'],
  ['kill de pgrep em texto de .cjs', 'scripts/para.cjs', "execSync('kill $(pgrep node)');\n", 1, "execSync('kill $(pgrep node)');"],
  ['kill de pgrep depois de aspa solta e CR sozinho', 'scripts/para.cjs', "/* don't */\rexecSync('kill $(pgrep node)');\n", 1, "/* don't */\rexecSync('kill $(pgrep node)');"],
  ['kill de pgrep depois de aspa solta e U+2028', 'scripts/para.cjs', "/* don't */\u2028execSync('kill $(pgrep node)');\n", 1, "/* don't */\u2028execSync('kill $(pgrep node)');"],
  ['taskkill partido em argumentos', 'scripts/para.mjs', "spawn('taskkill', ['/F', '/IM', 'node.exe']);\n", 1, "spawn('taskkill', ['/F', '/IM', 'node.exe']);"],
  ['comando continuado com barra', 'scripts/para.sh', 'pgrep -f node \\\n  | xargs kill\n', 1, 'pgrep -f node \\'],
  ['comando continuado com |', 'scripts/para.ps1', 'Get-Process node |\n  Stop-Process\n', 1, 'Get-Process node |'],
];
for (const [rotulo, rel, texto, linha, achado] of EM_SCRIPT) {
  casoConferir(
    `F17 ${rotulo} é recusado`,
    (p) => escrever(p, rel, texto),
    () => ({ exit: 1, erro: [`${rel}:${linha}: encerra processo por nome: "${achado}"`] }),
  );
}

casoConferir(
  'F18 taskkill //IM em script .js é recusado',
  (p) => escrever(p, 'scripts/fecha.js', 'execSync("taskkill //IM node.exe");\n'),
  () => ({ exit: 1, erro: ['scripts/fecha.js:1: encerra processo por nome: "execSync("taskkill //IM node.exe");"'] }),
);

casoConferir(
  'F19 pkill em script .sh é recusado',
  (p) => escrever(p, 'scripts/limpar.sh', 'pkill -f servidor\n'),
  () => ({ exit: 1, erro: ['scripts/limpar.sh:1: encerra processo por nome: "pkill -f servidor"'] }),
);

casoConferir(
  'F20 killall em script .cjs é recusado',
  (p) => escrever(p, 'scripts/limpa.cjs', 'killall node\n'),
  () => ({ exit: 1, erro: ['scripts/limpa.cjs:1: encerra processo por nome: "killall node"'] }),
);

casoConferir(
  'F21 pkill em subpasta de scripts é recusado',
  (p) => escrever(p, 'scripts/sub/limpar.py', 'pkill -f servidor\n'),
  () => ({ exit: 1, erro: ['scripts/sub/limpar.py:1: encerra processo por nome: "pkill -f servidor"'] }),
);

casoConferir(
  'F22 Stop-Process -Name em .ps1 é recusado',
  (p) => escrever(p, 'scripts/parar.ps1', 'Stop-Process -Name node\n'),
  () => ({ exit: 1, erro: ['scripts/parar.ps1:1: encerra processo por nome: "Stop-Process -Name node"'] }),
);

casoConferir(
  'F23 Stop-Process -ProcessName em .ps1 é recusado',
  (p) => escrever(p, 'scripts/parar.ps1', 'Stop-Process -ProcessName node\n'),
  () => ({ exit: 1, erro: ['scripts/parar.ps1:1: encerra processo por nome: "Stop-Process -ProcessName node"'] }),
);

casoConferir(
  'F24 Get-Process | Stop-Process sem -Id é recusado',
  (p) => escrever(p, 'scripts/parar.ps1', 'Get-Process node | Stop-Process\n'),
  () => ({ exit: 1, erro: ['scripts/parar.ps1:1: encerra processo por nome: "Get-Process node | Stop-Process"'] }),
);

// ---------------------------------------------------------------- funcionalidades (itens 3, 4 e 5)

casoConferir(
  'F25 funcionalidade fora do índice é recusada',
  (p) => escrever(p, 'funcionalidades/README.md', '# Funcionalidades\n'),
  () => ({ exit: 1, erro: ['funcionalidades/README.md:1: funcionalidade "pedido.md" fora do índice'] }),
);

casoConferir(
  'F26 índice que cita arquivo inexistente é recusado',
  (p) => escrever(p, 'funcionalidades/README.md', INDICE_PADRAO + '- [Venda](venda.md)\n'),
  (p) => ({ exit: 1, erro: [`funcionalidades/README.md:${linhaDe(ler(p, 'funcionalidades/README.md'), 'venda.md')}: o índice cita "venda.md", que não existe`] }),
);

casoConferir(
  'F27 link repetido no índice é recusado na segunda citação',
  (p) => escrever(p, 'funcionalidades/README.md', INDICE_PADRAO + '- [Pedido de novo](pedido.md)\n'),
  (p) => ({ exit: 1, erro: [`funcionalidades/README.md:${linhaDe(ler(p, 'funcionalidades/README.md'), 'pedido.md', 2)}: "pedido.md" repetido no índice`] }),
);

casoConferir(
  'F28 funcionalidade sem seção obrigatória é recusada',
  (p) => escrever(p, 'funcionalidades/pedido.md', PEDIDO_PADRAO.replace(/## Armadilhas[\s\S]*$/, '')),
  () => ({ exit: 1, erro: ['funcionalidades/pedido.md:1: falta a seção "## Armadilhas"'] }),
);

casoConferir(
  'F29 funcionalidade com seção vazia é recusada',
  (p) => escrever(p, 'funcionalidades/pedido.md', PEDIDO_PADRAO.replace('Tela e botão salvar.\n', '')),
  (p) => ({ exit: 1, erro: [`funcionalidades/pedido.md:${linhaDe(ler(p, 'funcionalidades/pedido.md'), '## Partes')}: seção "## Partes" vazia`] }),
);

casoConferir(
  'F30 funcionalidades/README.md ausente é recusado',
  (p) => fs.rmSync(path.join(p, 'funcionalidades', 'README.md')),
  () => ({ exit: 1, erro: ['funcionalidades/README.md:1: falta o índice funcionalidades/README.md'] }),
);

casoConferir(
  'F31 pasta sem funcionalidade é recusada',
  (p) => {
    fs.rmSync(path.join(p, 'funcionalidades', 'pedido.md'));
    escrever(p, 'funcionalidades/README.md', '# Funcionalidades\n');
  },
  () => ({ exit: 1, erro: ['funcionalidades/README.md:1: nenhuma funcionalidade mapeada'] }),
);

// ---------------------------------------------------------------- detectar

function casoDetectar(nome, preparar, esperarLinhas) {
  const raiz = nova();
  if (preparar) preparar(raiz);
  const r = rodar(['detectar', '--raiz', raiz]);
  const erros = [];
  if (r.status !== 0) erros.push(`exit ${r.status}, esperado 0`);
  const obtido = linhasDe(r.stdout);
  if (JSON.stringify(obtido) !== JSON.stringify(esperarLinhas)) {
    erros.push(`stdout ${JSON.stringify(obtido)} != ${JSON.stringify(esperarLinhas)}`);
  }
  registrar(nome, erros);
}

casoDetectar('D01 sem .claude/skills devolve "sem skill de verificação"', null, ['sem skill de verificação']);
casoDetectar('D02 uma skill é listada com caminho relativo', (r) => montarPadrao(r), ['skill: .claude/skills/verificar-loja']);
casoDetectar(
  'D03 duas skills saem em ordem alfabética',
  (r) => {
    montarPadrao(r);
    escrever(r, '.claude/skills/verificar-app/SKILL.md', 'x\n');
  },
  ['skill: .claude/skills/verificar-app', 'skill: .claude/skills/verificar-loja'],
);
casoDetectar(
  'D04 verificar sem hífen e nome não conta',
  (r) => escrever(r, '.claude/skills/verificar/SKILL.md', 'x\n'),
  ['sem skill de verificação'],
);
casoDetectar(
  'D05 verificar-<app> sem SKILL.md não conta',
  (r) => fs.mkdirSync(path.join(r, '.claude', 'skills', 'verificar-x'), { recursive: true }),
  ['sem skill de verificação'],
);

// ---------------------------------------------------------------- uso incorreto (exit 2)

function casoUso(nome, preparar, args, exigeUso) {
  const raiz = nova();
  montarPadrao(raiz);
  const pasta = path.join(raiz, '.claude', 'skills', NOME);
  const argv = typeof args === 'function' ? args({ raiz, pasta }) : args;
  if (preparar) preparar(raiz);
  const r = rodar(argv);
  const erros = [];
  if (r.status !== 2) erros.push(`exit ${r.status}, esperado 2`);
  if (exigeUso && !r.stderr.includes('uso:')) erros.push(`stderr sem "uso:": ${JSON.stringify(r.stderr)}`);
  registrar(nome, erros);
}

casoUso('U01 sem verbo imprime o uso', null, [], true);
casoUso('U02 verbo desconhecido imprime o uso', null, ['faz'], true);
casoUso('U03 conferir sem --pasta imprime o uso', null, ['conferir'], true);
casoUso('U04 flag desconhecida imprime o uso', null, ({ pasta }) => ['conferir', '--pasta', pasta, '--x', '1'], true);
casoUso('U05 flag repetida imprime o uso', null, ({ pasta }) => ['conferir', '--pasta', pasta, '--pasta', pasta], true);
casoUso('U06 flag sem valor imprime o uso', null, ['conferir', '--pasta'], true);
casoUso('U07 --raiz que não é pasta imprime o uso', null, ({ raiz }) => ['detectar', '--raiz', path.join(raiz, 'nao-existe')], true);
casoUso('U08 flag de outro verbo imprime o uso', null, ({ pasta }) => ['detectar', '--pasta', pasta], true);
casoUso('U09 pasta que não existe sai 2', null, ({ raiz }) => ['conferir', '--pasta', path.join(raiz, 'nao-existe')], false);
casoUso('U10 pasta sem SKILL.md sai 2', (r) => fs.mkdirSync(path.join(r, 'vazia'))
  , ({ raiz }) => ['conferir', '--pasta', path.join(raiz, 'vazia')], false);

// ---------------------------------------------------------------- o exemplo que a skill ensina

casoConferir(
  'F32 arquivo citado só em comentário está fora do índice',
  (p) => escrever(p, 'funcionalidades/README.md', '# Funcionalidades\n\n<!-- - [Pedido](pedido.md) -->\n'),
  () => ({ exit: 1, erro: ['funcionalidades/README.md:1: funcionalidade "pedido.md" fora do índice'] }),
);

casoConferir(
  'F33 arquivo citado só em bloco de código está fora do índice',
  (p) => escrever(p, 'funcionalidades/README.md', '# Funcionalidades\n\n```md\n- [Pedido](pedido.md)\n```\n'),
  () => ({ exit: 1, erro: ['funcionalidades/README.md:1: funcionalidade "pedido.md" fora do índice'] }),
);

// Cada arquivo do exemplo é a linha "<!-- arquivo: X -->" seguida de um bloco de quatro crases.
function extrairExemplo(texto) {
  const arquivos = {};
  for (const m of texto.matchAll(/<!-- arquivo: (\S+) -->\r?\n`{4}markdown\r?\n([\s\S]*?)\r?\n`{4}(?=\r?\n|$)/g)) arquivos[m[1]] = `${m[2]}\n`;
  return arquivos;
}

{
  const erros = [];
  const { SECOES_SKILL, SECOES_FUNCIONALIDADE } = require('./lib/skill-de-app.cjs');
  const exemplo = extrairExemplo(fs.readFileSync(path.resolve(__dirname, '..', 'skills', 'verificacao-por-app', 'references', 'exemplo.md'), 'utf8'));
  const nomes = Object.keys(exemplo);
  if (nomes.length !== 3) erros.push(`${nomes.length} arquivo(s) no exemplo, esperados 3`);
  const pasta = path.join(nova(), NOME);
  const secoes = (texto) => (texto || '').split(/\r?\n/).filter((l) => l.startsWith('## ')).map((l) => l.slice(3).trim());
  for (const rel of nomes) {
    escrever(pasta, rel, exemplo[rel]);
    if (rel.endsWith('README.md')) continue;
    const esperadas = rel === 'SKILL.md' ? SECOES_SKILL : SECOES_FUNCIONALIDADE;
    if (JSON.stringify(secoes(exemplo[rel])) !== JSON.stringify(esperadas)) erros.push(`${rel}: seções ${secoes(exemplo[rel]).join(', ')}`);
  }
  const r = rodar(['conferir', '--pasta', pasta]);
  if (r.status !== 0) erros.push(`exit ${r.status}: ${r.stderr.trim()}`);
  registrar('E01 o exemplo da skill passa no conferidor', erros);
}

try {
  console.log(`${oks} ok, ${falhas} falhas`);
} finally {
  for (const r of raizes) {
    try {
      fs.rmSync(r, { recursive: true, force: true });
    } catch (_) {
      /* pasta temporária: o SO limpa depois */
    }
  }
}

process.exitCode = falhas > 0 ? 1 : 0;
