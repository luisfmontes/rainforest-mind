# Exemplo de skill gerada

<!-- indice -->
**Índice** — arquivo longo: quem parou no meio não viu os três arquivos. Na ordem:

- arquivo: SKILL.md
- arquivo: funcionalidades/README.md
- arquivo: funcionalidades/cadastro-de-produto.md
<!-- /indice -->

App fictício: `loja`, um painel web com Postgres. São três arquivos. Copie a
forma, nunca os valores: porta, seletor e comando saem do projeto.

<!-- arquivo: SKILL.md -->
````markdown
---
name: verificar-loja
description: Sobe o painel da loja (web, Postgres) numa base própria, dirige as telas como usuário, guarda a prova e limpa. Use para rodar o app, conferir uma mudança de tela ou de comportamento e fechar o estágio verificar.
---

# Verificar a loja

O usuário toca o painel web em `/`. A API de `/api/v1` é usada pelo caixa e fica
fora daqui. A verificação usa o container `loja-verif`, a porta 5499 para o banco
e a 3099 para o painel. O desenvolvimento usa 5432 e 3000: nunca toque neles.

## Subir

```bash
node .claude/skills/verificar-loja/subir.cjs
```

O script cria o container, espera o banco responder a uma consulta por TCP (o
`pg_isready` diz sim antes da hora, durante a carga da imagem), aplica as migrações, cria o administrador com senha sorteada e sobe o painel. Está pronto
quando imprime `pronto: http://localhost:3099 pid=<pid>`, o que só acontece
depois que a tela de login respondeu 200 e a rota de sessão, que o login usa, já
foi chamada uma vez. O usuário, a senha e o PID ficam em
`.verificacao/estado.json`. O script cria essa pasta com um `.gitignore` que só tem
`*`, e assim nada dela entra no git.

## Conferir

```bash
node .claude/skills/verificar-loja/conferir.cjs
```

Só lê. Diz se o PID está vivo, se a porta 3099 é dele, se o banco é o
`loja-verif` e qual commit está no ar. Rode antes da primeira jornada e depois de
qualquer falha.

## Dirigir

Navegador, pelo nome acessível do campo ou do botão. Entre por `/login` com o
usuário de `.verificacao/estado.json`, e espere a rede parar antes de clicar em
**Entrar**. O navegador não lê esse arquivo: leia a senha antes e passe o valor,
sem copiá-lo para a prova.

Rota barata: produto e cliente de massa entram por `POST /api/v1/produtos`. A
tela fica para a jornada que se quer provar.

## Prova

Uma pasta por jornada, com a data e o nome do arquivo do mapa, por exemplo
`.verificacao/prova/2026-12-21-cadastro-de-produto/`: um print antes da ação, um
depois, e a linha do banco que a ação gravou, em `banco.txt`. Só o print final não
é prova.

## Limpar

```bash
node .claude/skills/verificar-loja/limpar.cjs
```

Encerra o PID que o `subir.cjs` guardou, remove o container `loja-verif` e desfaz
o que o servidor de desenvolvimento escreveu na árvore. A pasta `.verificacao/prova/` e o
`.gitignore` ficam.

## Ajudantes

- `node .claude/skills/verificar-loja/subir.cjs`: sobe tudo.
- `node .claude/skills/verificar-loja/conferir.cjs`: confere a instância.
- `node .claude/skills/verificar-loja/limpar.cjs`: desfaz o `subir.cjs`.
````

<!-- arquivo: funcionalidades/README.md -->
````markdown
# Funcionalidades da loja

- [Cadastro de produto](cadastro-de-produto.md): criar, editar e inativar.
````

<!-- arquivo: funcionalidades/cadastro-de-produto.md -->
````markdown
# Cadastro de produto

## Partes

Quem tem o papel `GERENTE` cria, edita e inativa produto. Produto inativo some da
venda e continua no histórico.

## Como chegar

- Menu **Produtos**, botão **Novo produto**.
- Endereço direto: `/produtos/novo`.
- Na venda, o link **Cadastrar este produto** quando a busca não acha nada.

## Como dirigir

1. Abra `/produtos/novo` e preencha **Nome** e **Preço**.
2. Clique em **Salvar**.
3. A tela volta para `/produtos` com o aviso "Produto salvo" e o nome na lista.
4. No banco: `select nome, ativo from produto order by id desc limit 1` devolve o
   nome digitado e `true`.

## Armadilhas

- **Salvar** fica desligado até o campo **Preço** perder o foco.
- A lista mostra 20 por página: procure pelo nome, não pela posição.
````
