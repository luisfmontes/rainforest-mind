# Piloto da skill `verificacao-por-app`

Projeto: painel web interno, com Postgres em Docker, chamado aqui de `painel`. Nomes de projeto,
container, rota, tabela e commit foram trocados: este repositório é público. O piloto começou em
21/12/2026, ficou parado a pedido do dono do projeto e terminou em 23/12/2026, numa sessão aberta
naquele projeto. A janela do `rainforest-mind` conferiu parte das saídas por conta própria, e a
seção 2 diz quais.

## 1. O que foi gerado

A pasta `.claude/skills/verificar-painel/`, com `SKILL.md`, cinco scripts (`subir`, `conferir`,
`limpar` e dois de apoio) e o mapa com três funcionalidades: entrar no painel, itens e usuários.

```
$ node scripts/conferir-skill-de-app.cjs conferir --pasta <raiz>/.claude/skills/verificar-painel
ok: <raiz>/.claude/skills/verificar-painel
conferidor 0
```

O PR da skill saiu no projeto piloto e foi mergeado em 23/12/2026, com o ok do dono dele.

## 2. A rodada de ponta a ponta

Em 23/12 foram três instâncias, todas com `subir`, `conferir` e `limpar` em exit 0. Saída da última:

```
banco da verificação: 127.0.0.1:5499/verificacao (container painel-verificacao)
ok: geração do cliente do banco
ok: migrações
ok: carga inicial
pronto: http://localhost:3099 pid=113180
subir exit=0
ok  processo: pid 113180
ok  container: painel-verificacao
ok  banco: 5499/verificacao responde
ok  tela de login: http 200
ok  versão: <commit da branch>
conferir exit=0
```

**Itens**, pela tela, na primeira instância. A prova traz o print de antes, o de depois e o banco:

```
 VERIF_ITEM |     2
 verificacao@exemplo.invalid | CREATE_ITEM | code=VERIF_ITEM
 verificacao@exemplo.invalid | DELETE_ITEM | code=VERIF_ITEM
```

**Entrar no painel**, com troca obrigatória de senha, na terceira instância:

```
 verificacao@exemplo.invalid | f
 LOGIN_SUCCESS, LOGIN_SUCCESS, CHANGE_OWN_PASSWORD, LOGIN_SUCCESS
```

**Usuários** foi dirigida só em 21/12, na primeira versão da skill.

A limpeza:

```
painel encerrado: pid 113180
container removido: painel-verificacao
limpar exit=0
```

Depois dela, conferido pela janela do `rainforest-mind`, só com leitura:

| O que | Resultado |
|---|---|
| Containers da verificação, em qualquer estado | 0 |
| Portas 3099 e 5499 escutando | 0 |
| Prova no disco | duas pastas de 23/12, cada uma com dois prints e `banco.txt` |
| Base de desenvolvimento: usuário `%exemplo.invalid` | 0 |
| Base de desenvolvimento: item `VERIF%` | 0 |
| Base de desenvolvimento: linha de auditoria com `exemplo.invalid` | 0 |
| Container de desenvolvimento | de pé desde 21/12, sem reinício |

As saídas, repetidas em 23/12 depois da limpeza. As três buscas na base de desenvolvimento rodam numa
transação só de leitura, na ordem usuário, item e auditoria:

```
$ psql -At -c "begin read only; select count(*) ... '%exemplo.invalid'; select count(*) ... 'VERIF%'; select count(*) ... '%exemplo.invalid%'; rollback;"
BEGIN
0
0
0
ROLLBACK
$ docker ps -a --format '{{.Names}} {{.Status}}' | grep -c verificacao
0
$ docker ps --format '{{.Names}} {{.Status}}'     (só a linha da base de desenvolvimento)
painel-postgres Up 2 days
$ netstat -ano | grep -cE '[:](3099|5499) .*LISTEN'
0
```

## 3. O que o texto não dizia e foi corrigido

| O que aconteceu | Onde entrou |
|---|---|
| O login voltou para a própria tela, sem mensagem e sem linha de auditoria. A rota de sessão ainda estava compilando (5,4 s), e o cookie de proteção do formulário foi trocado no meio do envio. O servidor respondeu 200, então parecia senha errada | `SKILL.md`: `Subir` chama antes as rotas que o login usa, e `Dirigir` espera a rede parar antes de enviar. O exemplo faz as duas coisas |
| A mesma jornada tinha passado antes, e repetir teria escondido a falha | `SKILL.md`, etapa 4: jornada que falhou e passou depois não está provada |
| Os scripts da skill eram os primeiros `.cjs` do projeto e derrubaram o lint (exit 2). O ajuste foi uma linha na configuração, fora da pasta da skill | `SKILL.md`, etapas 4 e 5: rodar o lint, e a exceção do PR. `manter.md`: o mesmo limite |
| Um arquivo já aparecia mudado no `git status` antes de `Subir`, só por fim de linha | `SKILL.md`, etapa 4: o que já estava mudado não conta |
| O código executado no navegador não lê arquivo, então a senha sorteada precisa ser passada como valor | exemplo, em `Dirigir` |
| Aba aberta da instância anterior enche o log de erro de sessão, sem efeito | `manter.md`, passo 5 |

O MCP do navegador também grava os próprios logs numa pasta do checkout principal. Ela já estava
ignorada pelo git, e nada mudou no texto por isso.

## 4. O que ficou sem prova

- **A causa da falha de login é inferência.** O corpo da resposta não foi guardado na vez em que ela
  apareceu sozinha. Forçando a mesma ordem com respostas reais do servidor, o resultado saiu igual:
  resposta 200, volta ao login, nenhuma mensagem e nenhuma linha de auditoria. Com a espera no
  roteiro e a segunda resposta atrasada em 3 s de propósito, o login passou.
- **A contagem das tabelas da base de desenvolvimento, antes e depois, não foi feita.** O plano a
  pedia, mas outra sessão estava usando a base, e a contagem mudaria sem culpa da verificação. No
  lugar dela, a busca pelo que só a verificação cria deu zero nas três tabelas da seção 2.
- **O modo `manter` não rodou.** O mapa acabou de nascer, e não há mudança no app para conferir.
- **Só um tipo de app foi provado:** painel web com servidor de desenvolvimento e banco em
  container. Linha de comando, API sem tela e celular seguem sem piloto.
- **O texto corrigido nesta tarefa não gerou outra skill do zero.** As correções foram provadas na
  skill do piloto, que é de onde elas vieram.
