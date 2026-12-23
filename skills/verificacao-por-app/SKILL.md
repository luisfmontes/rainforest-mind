---
name: verificacao-por-app
description: Use quando um projeto não tem um jeito escrito de subir o app, usá-lo como usuário e guardar a prova — cria a skill de verificação dele — ou quando essa skill já existe e pode ter ficado para trás do app.
argument-hint: '[criar | manter]'
---

# Verificação por app

Cada projeto ganha uma skill própria, `.claude/skills/verificar-<app>/`, que diz
como subir o app, conferir se ele está pronto, usá-lo como um usuário usaria,
guardar a prova e limpar o que abriu. Quem a lê é um agente no meio de uma
tarefa, que nunca viu o app. Escreva para ele.

- `criar` (padrão quando o projeto não tem a skill): as cinco etapas abaixo.
- `manter` (padrão quando já tem): `references/manter.md`.

Para saber qual dos dois:

```
node "$CLAUDE_PLUGIN_ROOT/scripts/conferir-skill-de-app.cjs" detectar --raiz <raiz do projeto>
```

Com `$CLAUDE_PLUGIN_ROOT` vazio, use o `scripts/` do próprio repositório, se ele
tiver esse arquivo.

A skill gerada entra no projeto por branch e PR do projeto, como qualquer
entrega (regra 11), e por uma sessão aberta naquele projeto: de outro repositório,
o `gate-repo-alheio` barra a escrita. Ela nunca muda o código do app.

## 1. Entreviste o repositório, não o usuário

Responda lendo o código. Só sobe para o usuário o que o repositório não diz.

| Pergunta | Onde olhar |
|---|---|
| O que o usuário toca? Tela, linha de comando, API, celular | rotas, menus, README. Vários: escolha o principal e anote os outros |
| Como sobe? | scripts do projeto, README, arquivo do Docker. Anote porta, variáveis, migração e carga inicial |
| Como se dirige? | o que já existe primeiro: teste de tela, script, rota chamável. Só depois, navegador, terminal ou HTTP |
| O que se observa? | print, saída, corpo da resposta, linha no banco, log |
| Duas instâncias convivem? | porta, banco, pasta de dados e trava de build configuráveis por variável ou argumento |

O app não sobe do jeito que está documentado? Conserte ou reporte isso antes de
gerar. Skill escrita sobre base quebrada ensina o passo errado.

## 2. Cinco limites que a skill gerada respeita

- **Nunca a base nem a porta de desenvolvimento.** Banco próprio, criado para a
  verificação e apagado no fim, e porta própria. Nenhum comando de reset, seed
  ou migração roda sem mostrar antes para qual banco aponta. O arquivo `.env` do
  projeto aponta para a base do dev: variável passada no comando tem de vencer a
  do arquivo, e isso se confere, não se supõe. Se duas instâncias não convivem,
  a skill diz isso e manda parar quando já houver uma no ar.
- **Nada sai da máquina.** E-mail, mensagem, webhook, cobrança e API de terceiro
  ficam desligados. Toda variável que o projeto cita e a verificação não define
  entra **vazia**, não ausente: ausente, a do `.env` volta a valer.
- **A árvore volta ao que era.** Servidor de desenvolvimento reescreve e cria
  arquivo do projeto ao subir. `git status` antes e depois diz quais, e `Limpar`
  desfaz.
- **Só o nome da variável, nunca o valor.** A skill é commitada. Senha de
  usuário de teste é sorteada ao subir e morre com o banco. Nenhum passo imprime
  o `.env` nem guarda senha na prova.
- **Encerra só o que abriu.** Pelo PID ou pelo nome do container que ela criou,
  nunca pelo nome do programa.

## 3. Gere a skill

Leia `references/exemplo.md`: ele traz uma skill inteira, com o índice e uma
funcionalidade. O formato é fixo, e o conferidor recusa o que sair dele.

`SKILL.md`, com `name: verificar-<app>` e uma `description` que diz o nome do
app, o que ele é e que a skill **sobe o app** (é por ela que a `/run` do Claude
Code a encontra):

- `## Subir`: o comando exato, partindo de base vazia, com migração e carga; o
  sinal de que está **pronto para uso**, e não só de que o processo respondeu.
  Servidor de desenvolvimento compila a rota no primeiro acesso: chame antes de
  anunciar "pronto" as que o login usa, senão a primeira jornada paga a demora.
- `## Conferir`: uma checagem só de leitura que diz se vale dirigir esta
  instância: processo no ar, porta nossa, versão certa, login válido. É o
  primeiro passo quando algo parece estranho.
- `## Dirigir`: os comandos e seletores reais deste projeto. Prefira nome
  acessível, `data-*` e caminho de rota a coordenada e ordem de tabulação. Diga
  também a **rota barata**: massa e limpeza vão por script ou API; a tela fica
  para a jornada que se quer provar. No login, navegador sem cookies espera a rede
  parar antes de enviar: a tela pode ainda estar buscando sessão ou token.
- `## Prova`: o que guardar e onde. A pasta é criada por `Subir` com um `.gitignore`
  dentro, só com `*`: ela se ignora sozinha, e o do projeto não muda. A prova mostra a ação e o estado que ela
  deixou, pelo caminho do usuário, e confere o efeito por fora da tela (linha no
  banco, arquivo gravado). "Modo de teste" ou "simulação" só vale depois de
  observar o que ele deixa de fazer.
- `## Limpar`: desfaz o que `Subir` criou. A prova fica.
- `## Ajudantes`: cada script da pasta com a linha que o chama. Sem script,
  escreva "Nenhum".

O índice é o `README.md` da pasta `funcionalidades/`, com um link por arquivo.
Comece com três a cinco, as que o usuário mais usa. Cada arquivo leva:

- `## Partes`: o que a funcionalidade faz, do ponto de vista de quem usa.
- `## Como chegar`: todos os caminhos até ela, não só o mais fácil.
- `## Como dirigir`: passos com os seletores e o estado final que prova que
  funcionou.
- `## Armadilhas`: o que engana. Falta massa para uma jornada? Ela falha, e o
  motivo vem para cá. Não se enfraquece a jornada para ela passar.

Depois:

```
node "$CLAUDE_PLUGIN_ROOT/scripts/conferir-skill-de-app.cjs" conferir --pasta <raiz>/.claude/skills/verificar-<app>
```

Exit 1 lista cada defeito com arquivo e linha. O conferidor olha a forma. Se os
passos funcionam, só a etapa seguinte diz.

## 4. Rode a skill gerada antes de entregar

Skill que nunca rodou é rascunho. Siga o texto dela ao pé da letra, sem o que
você já sabe de cabeça: subir, conferir, dirigir ao menos uma funcionalidade,
guardar a prova, limpar. Passo que precisou de algo que não está escrito é
defeito do texto: corrija e rode de novo, limpando também a tentativa que
falhou. A rodada que vale é a que partiu do zero **depois** da última correção.

Ao fim, confira e cole a saída de cada item:

1. A prova continua no lugar que a skill diz, depois da limpeza.
2. Nenhum container, processo ou porta da verificação ficou de pé.
3. A base de desenvolvimento não tem nada da verificação: procure nela o usuário
   ou o código que só a verificação criou e espere zero. Contagem de tabela não
   serve, porque outra sessão pode estar usando a base. Se ela estava parada, não
   foi você quem a ligou.
4. `git status` do projeto só mostra a pasta da skill, mais o que já estava
   mudado antes de `Subir`.
5. O lint e a checagem de tipos do projeto passam com a pasta da skill dentro.
   Ela pode trazer a primeira extensão que a configuração não previa (`.cjs`, por
   exemplo).

Jornada que falhou e passou na segunda vez não está provada. Volta ao login sem
mensagem, por exemplo, pode ser token trocado no meio do envio, e não credencial
errada. Leia o corpo da resposta e o log antes de repetir. O sintoma e o motivo vão para
`## Armadilhas`, e o que é inferência se diz que é.

Rodou num substituto (container no lugar do servidor, por exemplo)? Escreva na
skill o que o substituto fez que o alvo real não fará. Aquilo segue sem prova.

## 5. Entregue

PR no projeto só com a pasta da skill. A única exceção é o ajuste mínimo da
configuração do lint, quando ela não aceita os scripts da pasta. No corpo, esse
ajuste, a saída do conferidor, a funcionalidade dirigida e onde está a prova. Prova com dado de cliente não vai
para o PR.

Daqui em diante o estágio `verificar` acha a skill sozinho e pede a prova no
campo `prova_app`. Quando o app mudar, use `manter`.

---

Método reescrito a partir de `create-verification-skill` e
`maintain-verification-skill`, do pstack de Lauren Tan (`cursor/plugins`, MIT).
