# Regra 14 — Regra bloqueada pelo ambiente se anuncia

<!-- indice -->
**Índice** — arquivo longo: quem parou no meio não leu a regra inteira. Seções na ordem; cada item é o começo da seção, sem a marcação:

- O transporte da regra também é ambiente:
- Aviso de bloqueio vem antes da execução, e oferece a saída.
- Parar de despachar por degradação do agente também se anuncia.
- Caminho de ambiente se resolve pela variável, nunca se escreve à mão.
- Tool que falta se confere no init da sessão, nunca perguntando ao modelo.
- Mídia do WhatsApp que o bridge não baixa costuma estar em Downloads.
- Catálogo de ferramentas — mudança na prática da regra 14
- A afirmação de ausência nunca sai de "o ledger não tem a entrada"
<!-- /indice -->

**O transporte da regra também é ambiente:** o que não coube na injeção está
bloqueado, e quem detecta isso é o emissor ou o teste, **nunca o texto
injetado** — o texto que foi cortado não tem como saber que foi. Esta frase vive
aqui, e não no núcleo, porque ela é instrução para quem **mantém** o arquivo:
custava 190 B em toda sessão, e foram esses bytes que faltaram, em 2026-08-11,
para o prazo de sexta caber na abertura.

Quando o ambiente da sessão
(configuração do harness, permissão negada, MCP fora do ar, plugin ausente)
impedir uma regra desta skill ou do CLAUDE.md global de valer, **dizer em uma
linha na primeira vez que ela seria aplicada** — nunca seguir em silêncio
pelo caminho alternativo. Silêncio faz o usuário acreditar que a regra rodou.
Mesma família da ronda de vigia que falha na pré-checagem e não relata:
**silêncio ≠ nada a relatar**.

> 2026-08-08: a sessão carregava instrução do harness proibindo chamar o
> Agent; a regra 10 ficou desligada a sessão inteira e a coleta de uma
> análise inteira rodou na janela principal, gastando contexto à toa — o
> o usuário descobriu perguntando, não pelo aviso.

O aviso é uma linha só, com o efeito prático
nomeado ("a regra 10 está bloqueada nesta janela: despacho só se você
pedir"), e não se repete na mesma sessão.

**Aviso de bloqueio vem antes da execução, e oferece a saída.** Quando a
regra bloqueada for a 10 (despacho de subagente) e a task for **grande** —
critério duro, sem julgamento de estilo: toca mais de um arquivo ou
repositório, ou passa de umas poucas chamadas de ferramenta —, o aviso
**para o turno** e devolve a escolha: "a regra 10 está bloqueada nesta
janela e isso ia gastar contexto aqui — você libera o subagente ou faço
inline?". Trabalho grande não começa antes da resposta dele. Task pequena,
onde perguntar custa mais que fazer, segue com o aviso de uma linha. O
aviso **sempre nomeia a saída**, porque ela é uma frase dele: "pode liberar
subagente". Anunciar sem parar é anunciar tarde. Três cuidados na leitura da
recusa: (a) mensagem de gate que oferece como alternativa **o que o usuário
acabou de fazer** é defeito do gate, não erro dele — abrir o gate e medir o
predicado real antes de instruir o usuário a repetir a frase, e nunca afirmar o
mecanismo de um gate sem ter lido o código; (b) trava que **nomeia o próprio
conserto** ("abra um fluxo") e cujo pré-requisito está ao alcance desta sessão
é pré-requisito a cumprir, não bloqueio a anunciar; (c) não perguntar "libera
ou inline?" quando a liberação veio no pedido — a pergunta repete um pedido já
atendido.

> 2026-08-08, na mesma sessão em que a regra nasceu: o aviso saiu na
> primeira linha do turno e a execução saiu junto, sem esperar — validar
> duas ideias virou leitura de dois repositórios inteiros na janela
> principal, e a chance de liberar o subagente chegou depois do trabalho já
> feito.

> 2026-09-08 e 2026-09-14: o usuário escreveu "autorizo subagentes" e a portaria
> recusou com "sem estágio ativo — abra um fluxo". Li a mensagem como parede,
> segui sozinho um turno inteiro e ele teve de repetir a autorização; abertos o
> worktree e o estado, o agente foi admitido de primeira. Na outra ocasião a
> recusa oferecia como saída a frase que ele acabara de escrever, e mandei-o
> reescrevê-la sem abrir o gate — a causa real era outra.

**Parar de despachar por degradação do agente também se anuncia.** Se um agente
degrada no meio da sessão (regride em casos, deixa de ficar vermelho sob
mutação) e a janela passa a trabalhar sozinha por desconfiança, "parei de
despachar porque X" é anúncio de **uma linha**, com a saída — re-despacho com
briefing corrigido —, nunca decisão silenciosa. É parente desta regra: o
usuário só percebe pela ausência do agente e reautoriza o que já valia.

> 2026-08-26: dois agentes degradaram entre rodadas, a janela passou a fazer as
> tarefas na mão sem dizer, e ele escreveu "autorizo subagentes" três vezes —
> a autorização já estava dada.

**Caminho de ambiente se resolve pela variável, nunca se escreve à mão.**
Cache de plugin, config, sessão: a raiz é a `CLAUDE_CONFIG_DIR` **desta**
sessão, resolvida na hora. Caminho fixo no texto envelhece calado, e é o
modo de falha desta família: não dá erro, devolve o número de um plugin que
nem está carregado.

> 2026-08-08: a variável passou de `.claude` para `.claude-personal` e a
> pasta velha ficou com versões obsoletas (1.12.0 contra 1.16.0 na nova); a
> regra 8 apontava pra ela.

Ambiente que mudou de lugar
bloqueia regra do mesmo jeito que ambiente ausente, e pede o mesmo aviso.

**Tool que falta se confere no init da sessão, nunca perguntando ao modelo.**
Modelo sem uma tool **inventa a causa** em vez de dizer "não tenho": ele
produz uma explicação plausível — OAuth vencido, sessão não-interativa,
credencial sem refresh — que passa por diagnóstico e manda a investigação
para o lado errado. A verdade de máquina sai de
`claude -p --output-format stream-json --verbose`, no evento `system/init`:
ele lista cada MCP com `connected` / `disabled` / `pending` / `needs-auth` e
os nomes de tool registrados. `claude mcp list` **não serve** para isso —
ele testa o servidor, não a sessão, e diz `✔ Connected` para servidor
desligado no projeto.

> 2026-08-10: os vigias pararam de fazer a triagem de inbox e o sentinela
> registrou "Gmail MCP nao autenticado em sessao nao-interativa" no
> `ERROS.md` — frase inventada pelo próprio vigia. A credencial estava boa
> (o refresh contra o Google devolveu HTTP 200 na hora). O `init` mostrou
> `status: disabled`, e a causa era uma linha em `.claude.json`:
> `projects["C:/Projetos/rainforest-mind"].disabledMcpServers` com
> `["github","playwright","whatsapp","gmail"]` — só neste projeto. Dois
> modelos seguidos repetiram a explicação de OAuth, o segundo já citando a
> observação errada que o primeiro tinha gravado na memória.

**Mídia do WhatsApp que o bridge não baixa costuma estar em `Downloads`.**
O cliente desktop salva o que chega, então o caminho local existe mesmo
quando o `download_media` falha — perguntar o caminho ao usuário vem antes de
insistir no bridge.

**Exit 69 dos `conferir-*` é bloqueio de ambiente — nem aprovação, nem
reprovação, nem `flaky`.** `conferir-entrega`, `conferir-mutacao`,
`conferir-fluxo` e `conferir-ponte` saem 69 quando falta ambiente (git
ausente, worktree sumiu, dependência interna do plugin ausente), primeira
linha do stderr `nao-verificavel: <motivo>`. O gesto é o desta regra:
anunciar em uma linha e **não redespachar** até o ambiente voltar — rodar de
novo esperando sorte é o mesmo erro que "seguir em silêncio" (D5, 2026-09-12).

## Catálogo de ferramentas — mudança na prática da regra 14

**A checagem da bridge do WhatsApp segue separada deste mecanismo.** O catálogo
de ferramentas (para ferramentas faltando em `Bash`) é novo e vive em
`hooks/ferramentas-consulta.cjs`, separado de propósito da checagem de
dependência declarada em `hooks/foco-session-start.cjs`. Unificar hoje misturaria
refactor de hook com feature nova antes de o mecanismo novo se provar em
produção. A dívida fica nomeada — não é esquecimento, é decisão. Há bateria que
fica vermelha se alguém mover essa checagem (`hooks/testa-ferramentas-nao-toca-abertura.sh`).

**Para executável de `Bash`, o bloqueio passa a ser anunciado antes da tentativa.**
Antes: a regra 14 era apenas texto, e quem a lia errava do mesmo jeito. Agora, um
hook de `PreToolUse` decide antes da tentativa, e a ordem importa: entrada faltando
no ledger é **desconhecido**, e desconhecido dispara uma sonda ao vivo. É a sonda
que produz o veredito, e sai **um** anúncio só, com uma das três formas:

    [ferramentas-consulta] 'git' descoberta e registrada.
    [ferramentas-consulta] executável não encontrado: 'nao-existe' — task vai falhar ao tentar usá-la.
    (executável já no ledger: silêncio, e nenhum subprocesso)

O despachante leva o anúncio à tela e ao Claude (#851). Palavra do shell, função da própria
linha e caminho relativo saem calados; caminho absoluto se confere no disco (#853).

**A afirmação de ausência nunca sai de "o ledger não tem a entrada"** — só de uma
checagem que olhou o ambiente. Foi exatamente esse o defeito da primeira versão,
em 2026-08-25: ela anunciava `ferramenta ausente: 'git'` numa máquina onde o `git`
existe, porque confundia ausência de linha com ausência de ferramenta.

**Ferramenta declarada e ainda assim indisponível pede checar o processo vivo,
não só o registro do MCP.** O `system/init` diz se a sessão *registrou* o
servidor; não diz se o processo por trás dele (bridge local, serviço externo)
está de pé. Antes de recomendar "habilite o MCP" como se fosse configuração
ausente, distinguir os três consertos: configurado e não carregado nesta sessão
(recarregar), não configurado (habilitar de fato), ou processo caído (religar o
processo, não a configuração). Cada um pede uma ação diferente dele.

> 2026-08-23: "não há MCP de WhatsApp nesta sessão" era fato correto e
> recomendação errada — o servidor estava declarado no escopo usuário, com dois
> pares uv+python rodando para outras sessões e a bridge escutando na 3005.
> Faltava esta sessão carregar, não configurar do zero.
