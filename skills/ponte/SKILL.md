---
name: ponte
description: >-
  Gera a ponte para outro agente (CLAUDE.md, AGENTS.md, GEMINI.md) a partir das
  regras do rainforest-mind. Ou conduz a entrevista que captura contexto de um
  repositório antes de gerar a ponte — varredura de fatos, depois responde 4
  perguntas, depois grava bloco em docs/rainforest/projeto.md.
argument-hint: '[caminho do repo — vazio para o repo atual]'
---

# Ponte e entrevista

A ponte leva as regras para um repositório que outra pessoa usa com Claude Code
(sem o plugin), Codex ou Gemini CLI. Usa o mesmo SKILL.md que o hook de abertura
injeta — **nunca escreva esses arquivos à mão**.

Há duas jornadas aqui: a clássica (gerar a ponte), e a que captura contexto
antes (a entrevista).

## Jornada clássica: gerar a ponte

**Entrada:** configuração do `/setup` (quais agentes esta máquina usa).

**Saída:** arquivo gerado no repositório alvo (CLAUDE.md, AGENTS.md ou GEMINI.md),
com um bloco derivado que contém as regras. Se o arquivo já existe, substitui só
o bloco; texto antes e depois sobrevive. Sem arquivo, o bloco entra no fim.

```bash
# Ensaio: mostra e não grava
node scripts/ponte.cjs --alvo <dir>

# Aplica: grava no alvo
node scripts/ponte.cjs --alvo <dir> --aplicar

# Escolhe agente pontualmente (sobrescreve o setup)
node scripts/ponte.cjs --alvo <dir> --agente codex --aplicar
```

O bloco gerado contém um **hash curto do SKILL.md** (16 caracteres), que permite
detectar se alguém editou à mão depois. Use `node scripts/conferir-ponte.cjs`
para verificar.

Se a raiz do alvo tem `GLOSSARIO.md`, o bloco ganha a linha que manda ler o glossário.
Se o arquivo surgir ou sumir depois da geração, o `conferir-ponte` recusa e pede para
regerar, porque essa linha é a única diferença.

**Quem escolhe o agente é o `/setup`, não esta skill.** As chaves `ponte-claude`,
`ponte-codex` e `ponte-gemini` (todas desligadas por padrão) dizem o que esta
máquina usa. Sem nenhuma ligada, o comando recusa — gerar arquivo em repositório
de terceiro sem intenção declarada não é um bom padrão.

## Jornada com entrevista: capturar contexto antes

**O que diferencia:** a varredura roda **antes** de qualquer pergunta. Você não
inventou o contexto — descobriu no repositório real.

### Passo 1: varredura pura (fatos do repositório)

```bash
# Detecta stack (Node, Python, Go, ou desconhecida), scripts de test/build,
# workflows (.github/workflows/*.yml), e layout de 1º nível.
# JSON no stdout. Nada gravado.
node scripts/ponte.cjs --entrevistar --varredura --alvo <dir>
```

**Saída:** JSON com `stack`, `scripts`, `workflows`, `layout`. Use para entender
antes de perguntar — você vai perguntar sobre o que o repositório realmente é,
não sobre o que acha que é.

### Passo 2: responda 4 perguntas (arquivo JSON)

Crie um arquivo JSON com 4 chaves — as 4 perguntas da entrevista:

```json
{
  "pronto": "O que significa 'pronto' neste repositório?",
  "nao_toca": "O que não deve ser tocado aqui?",
  "convencao": "Que convenção não está escrita?",
  "revisao": "Qual é a política de revisão?"
}
```

Cada chave é uma resposta breve em prosa — o que o bloco `projeto.md` vai guardar.

### Passo 3: gera o bloco (ensaio ou aplicação)

```bash
# Ensaio: markdown no stdout, nada criado
node scripts/ponte.cjs --entrevistar --gravar \
    --respostas <arquivo.json> \
    --alvo <dir>

# Aplica: grava atomicamente em docs/rainforest/projeto.md
node scripts/ponte.cjs --entrevistar --gravar \
    --respostas <arquivo.json> \
    --alvo <dir> \
    --aplicar
```

**O que ele faz:**
1. Roda a varredura automaticamente (stack, scripts, workflows, layout).
2. Lê as 4 respostas do JSON.
3. Combina fatos + respostas num markdown estruturado.
4. Com `--aplicar`, grava em `docs/rainforest/projeto.md` do alvo, atomicamente.

**O arquivo gerado:**
- Título: "Bloco do projeto".
- Seção "Fatos da varredura": stack, scripts de test/build, workflows, layout.
- Seção "Entrevista": as 4 perguntas + respostas.

Se o arquivo já existe, o conteúdo é substituído (não duplica). Rodar a entrevista
duas vezes grava a segunda resposta, não acumula.

## A ponte não desaparece sem entrevista

O comportamento clássico segue funcionando:

```bash
# Sem --entrevistar, gera a ponte a partir das regras do SKILL.md
# (como antes)
node scripts/ponte.cjs --alvo <dir> --aplicar
```

Entrevista é **opcional** — use-a quando quiser capturar o contexto de um
repositório novo, antes de gerar a ponte. Repositório que já tem `docs/rainforest/projeto.md`
aparece no bloco gerado também (marca que há projeto aqui).

## Ensaio sempre

Antes de usar `--aplicar`, rode sem ele:

```bash
node scripts/ponte.cjs --alvo <dir>
```

O stdout mostra o que seria criado/modificado — tamanho do arquivo, quantos bytes,
qual ação (criar, substituir bloco, ou acrescentar no fim). Leia tudo antes de
aplicar.

## Execução dos exemplos acima

Os comandos abaixo exemplificam a jornada de entrevista. Cada linha é executável:

```shell-node-ponte-exemplos
# Varredura pura
node scripts/ponte.cjs --entrevistar --varredura --alvo /tmp/repo-exemplo

# Entrevista completa (ensaio + aplicação)
# (criar /tmp/respostas.json com as 4 chaves antes)
node scripts/ponte.cjs --entrevistar --gravar --respostas /tmp/respostas.json --alvo /tmp/repo-exemplo
node scripts/ponte.cjs --entrevistar --gravar --respostas /tmp/respostas.json --alvo /tmp/repo-exemplo --aplicar
```

Quando a bateria `bash scripts/testa-ponte-entrevista.sh` executa o bloco acima,
substitui `/tmp/repo-exemplo` por um fixture real com package.json e a chave JSON
por um arquivo de respostas real, e verifica que cada linha completa com exit 0.

## Ao ser chamada por /rainforest-mind:ponte

Escolha a jornada com entrevista (varredura + 4 perguntas)
ou rode diretamente a clássica (só a ponte).

Gera a **ponte** para outro agente — `CLAUDE.md` (Claude Code sem o plugin),
`AGENTS.md` (Codex) ou `GEMINI.md` (Gemini CLI) —, a partir do mesmo
`skills/rainforest-mind/SKILL.md` que o hook de abertura injeta no Claude Code.

```
node scripts/ponte.cjs --alvo <dir>                      # ensaio: mostra e não grava
node scripts/ponte.cjs --alvo <dir> --aplicar
node scripts/ponte.cjs --alvo <dir> --agente claude|codex|gemini|todos --aplicar
```

**Quem escolhe o agente é o `/setup`, não esta skill.** As chaves
`ponte-claude`, `ponte-codex` e `ponte-gemini` (todas desligadas por padrão) dizem
o que esta máquina usa, e é isso que vale quando ninguém passa `--agente`. Sem
nenhuma ligada, o comando **recusa** e ensina a ligar — gerar arquivo em
repositório de terceiro não é coisa que se faça por omissão. `--agente` continua
existindo como escolha pontual.

A divisão é essa, e ela tem razão: **qual agente você usa é configuração** (mora
no `/setup`); **qual repositório recebe o arquivo não é** — é alvo explícito, com
ensaio, porque o arquivo gerado vai ser commitado no repo de outra pessoa.

**Três alvos, e o terceiro não é redundante.** `ponte-claude` gera `CLAUDE.md`
para quem usa **Claude Code sem o plugin instalado** — que não tem regra nenhuma.
É o caminho de quem vai receber o convite antes de instalar, e o único caminho num
repo compartilhado onde não dá para exigir plugin. O texto do gerado muda com o
alvo: no `CLAUDE.md` a falta das travas se explica pelo **plugin ausente** (e
instalar resolve); no `AGENTS.md`/`GEMINI.md`, pelo **host não ter `PreToolUse`**.

Alvo = o argumento recebido quando vier, senão o repositório da sessão. **Rode o ensaio
primeiro e mostre ao usuario o tamanho e a ação de cada arquivo** (criar,
substituir o bloco, ou acrescentar no fim) antes de aplicar — o alvo costuma ser
repositório de outra pessoa.

**Nunca escreva esses arquivos à mão, nem edite o bloco gerado.** Eles são
derivados: mudança de regra vai no SKILL.md e a ponte se regera. Um `AGENTS.md`
editado à mão vira uma segunda versão das regras, e ela diverge em silêncio.

Três coisas que o script já garante, e que você não precisa checar de novo:

- **não apaga o que é de outra pessoa** — sem marcador, o bloco entra no fim;
  com marcador, só o bloco é substituído; texto antes e depois sobrevive;
- **não chumba caminho de home** no arquivo gerado (ele vai ser commitado no repo
  de terceiro), e ensina a descobrir a pasta de dados com `ideias.cjs conferir`;
- **recusa** gerar se não achar as regras no SKILL.md, em vez de escrever meia
  ponte — meia regra parece regra completa.

Ao terminar, diga em uma linha o que a ponte **não** leva: os dois gates de git
usam o `PreToolUse` do Claude Code e viram texto nesses hosts. O que continua
mecânico é o que tem exit code por comando de shell — `estado.cjs exigir`,
`conferir-entrega.cjs`, `conferir-publicacao.cjs` —, e o arquivo gerado já traz a
tabela.

Bateria: `bash scripts/testa-ponte.sh` (inclui mutação: SKILL.md sabotado tem que
fazer o script recusar).

## Catraca de hash — arquivo derivado permanece derivado

O bloco gerado contém um **hash do SKILL.md no momento da geração**, permitindo
detectar se o arquivo foi editado à mão ou se ficou para trás. Rode `bash scripts/testa-conferir-ponte.sh`
para testar os quatro cenários:

1. Bloco bate com SKILL.md atual → verde, exit 0
2. Bloco tem hash e hash bate, mas conteúdo diverge → vermelho (editado à mão)
3. Bloco tem hash que não bate SKILL.md atual → vermelho (SKILL.md mudou)
4. Bloco legado sem hash e com divergência → vermelho (ambíguo, precisa regerar)

Use `node scripts/conferir-ponte.cjs <arquivo>` para verificar se um
`CLAUDE.md`, `AGENTS.md` ou `GEMINI.md` está em sincronia com o `SKILL.md`
do repositório (ou do plugin, se não existir SKILL.md local).

Se a raiz do alvo tem `GLOSSARIO.md`, o bloco ganha a linha que manda ler o glossário.
Se o arquivo surgir ou sumir depois da geração, o `conferir-ponte` recusa e pede para
regerar, porque essa linha é a única diferença.
