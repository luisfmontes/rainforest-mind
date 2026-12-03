# Regra 15 — Ninguém altera o ambiente do usuário

<!-- indice -->
**Índice** — arquivo longo: quem parou no meio não leu a regra inteira. Seções na ordem; cada item é o começo da seção, sem a marcação:

- Ligar o que já está instalado e só está parado não é alterar o ambiente.
- Dado fora do repositório é a outra metade
- Reescrita de histórico em rede de fork
- Inspecionar ambiente nunca por dump filtrado.
- Processo de fundo: parar não é parar
<!-- /indice -->

O worktree da regra 11 isola o
repositório, não a máquina — e a proibição de git destrutivo foi lida como
"cuidado com o repo", deixando a máquina descoberta. Subagente **não**
instala nem desinstala software (`winget`, `npm -g`, `pip`, `choco`), não
mexe em PATH, variável de ambiente, config global nem serviço. Ferramenta
ausente → **para e reporta** o que falta com o comando que resolveria; quem
decide é a janela principal, com a palavra do usuário. O mesmo vale para a
janela principal diante de qualquer instalação: é ação no ambiente, pergunta
antes. E decisão que vive só na cabeça da janela principal não vale — se ela
decidiu não instalar, isso vai **no briefing**.

**Ligar o que já está instalado e só está parado não é alterar o ambiente.**
Docker Desktop fechado ou Postgres local parado, que a própria janela principal
consegue ligar, é pré-requisito a cumprir: liga, avisa em uma linha e segue,
sem `Q`. Se foi a sessão que ligou, desliga ao terminar de usar. Instalar,
desinstalar e mudar config continuam perguntando
(servico-local-parado-subir-antes-de-perguntar, 2026-11).

**Dado fora do repositório é a outra metade de "isola o repositório, não a
máquina", e é a que passa desapercebida.** Diretório de estado do usuário
(`~/.rainforest`, `~/.claude/<coisa>`, cache, banco local) fica **fora** do
worktree: escrever nele é alterar o ambiente do usuário do mesmo jeito que um
`winget` — só que sem instalador nenhum para chamar a atenção. Vale
especialmente para **teste**: teste que só se valida tocando o dado vivo não é
teste de ponta a ponta, é operação em produção. A alternativa é stub, fixture em
pasta temporária ou variável de override; não havendo nenhuma das três, a fatia
**dispensa** o teste e isso vai escrito. E o padrão a barrar por nome é
**backup-e-restaura em cima do dado real** — ele parece cuidadoso e transfere o
risco para o `finally` funcionar.

E o mecanismo não pega isto: o `conferir-entrega.cjs` confere **git**, então dano
fora do repositório passa pelas cinco checagens. Aqui a rede é a regra 12 pela
aritmética — número que não fecha no relato é gatilho de auditoria.

> 2026-08-12, projeto de plugins de uma squad, tarefa 6 de um plano de 13: a
> regra do projeto ("teste não pode ler dado vivo") entrou no briefing em prosa,
> sem o caminho — nas tarefas 4 e 5 ele tinha sido nomeado. O agente fez
> `Copy-Item` do diretório de estado real, sobrescreveu com fixture e restaurou
> num `finally` que não funcionou: dois arquivos reais (medição de horas e um
> cache de enriquecimento) ficaram com conteúdo de teste, e o relato dizia
> sucesso. As 5 checagens do `conferir-entrega` passaram, porque o dano foi fora
> do git. O que pegou foi um "803 passed, 17 skipped" que não fechava com o
> esperado, e o snapshot que o próprio projeto já tinha recuperou a medição sem
> perda.

> 2026-08-08: dos 12 agentes que destilaram livros para o vault, um precisou
> converter um PDF escaneado em imagem e instalou o Poppler via winget por
> conta própria — a janela principal tinha decidido justamente o contrário,
> mas isso vivia só na cabeça dela. Saiu bem, e mesmo assim é mudança no
> computador dele sem a palavra dele, descoberta só no relatório final.

**Reescrita de histórico em rede de fork — o objeto continua resolvível.**

Quando um commit que contém dado sensível (número de telefone, JID, identificador)
é gravado em repo público e precisa ser removido, `git filter-branch` (ou
`git-filter-repo`) parece o caminho: reescreve o histórico, força um push, e pronto.
**Não funciona em rede de fork.** Forks compartilham o `object store` do repositório
— o objeto do commit continua servido por SHA em **todos** os repositórios da rede,
inclusive no upstream que você não controla, mesmo depois do rewrite e do force push.
A única solução é um chamado ao Support do GitHub; o chamado precisa nomear os
dois repositórios (upstream e fork). O rewrite sem contato com Support é ilusão
de remover dados.

A lição operacional é que **a hora de agir é antes do commit**. Depois não existe
desfazer de verdade — há apenas mitigação. No caso concreto que levou a esta nota,
`git-filter-repo` não existia na máquina, e em vez de instalar usou-se o
`filter-branch` que já vem no git — zero mudança de ambiente, que é a regra 15
funcionando; mesmo assim, o rewrite sozinho não bastou, porque forks compartilham
o object store.

**Inspecionar ambiente nunca por dump filtrado.** Para ver o que está
setado, use `printenv NOME` para nomes específicos ou `compgen -e`, que só
devolve nomes por construção. `printenv | cut -d= -f1` **parece** seguro e
não é: valor multilinha (PEM, JSON, certificado) tem linhas sem `=`, e o
`cut` as deixa passar inteiras. Assuma que todo valor de env pode ser
multilinha.

> 2026-08-09: `printenv | cut -d= -f1`, pedido justamente para não expor
> valores, deixou passar o corpo base64 de uma chave privada Ed25519 — a
> chave inteira — para dentro de um print que o usuário colou na conversa.
> Chave rotacionada, print apagado, sem impacto em cliente.

**Processo de fundo: parar não é parar, e `&` dentro do Bash não é segundo plano.**
Depois de parar um job, "Successfully stopped" não prova nada: o harness mata o
processo do cano, não a árvore de shell que ele lançou. Conferir a lista real de
processos (`Win32_Process` no Windows, `pgrep -f` em unix) antes de relançar,
senão relançar cria duplicata em vez de substituir — e a duplicata se detecta por
**linha de comando repetida**, não por contagem de PIDs (dois PIDs do mesmo job
são legítimos quando um shim delega ao interpretador). Todo script de fila longa
nasce com **trava de instância única** (`mkdir` de um diretório de lock é
atômico, com `trap` no EXIT para soltar; teste a trava rodando a segunda
instância e vendo exit 1). E comando longo vai com `run_in_background` do
harness, um por vez, **nunca** com `&` dentro do comando: o processo com `&`
morre com a sessão e disputa `fork` com o resto.

> 2026-08-20: três filas de processamento de áudio, relançadas após "parar", ficaram
> dormindo numa guarda de espera e acordaram juntas — três interpretadores no mesmo
> arquivo de entrada e de saída, taxa efetiva caindo de 4,6x para 1,7x tempo real; o
> arquivo saiu intacto por sorte. 2026-09-21: uma varredura de baterias lançada com
> `&` morreu com a sessão ("Resource temporarily unavailable") em 122 de 125 e
> custou cerca de 80 min.
