# Despacho: a forma do briefing e o encadeamento

<!-- indice -->
- Despachar: a forma do briefing
- Porte
- Despachar: encadear vários
<!-- /indice -->

## Despachar: a forma do briefing

O limiar de **quando** despachar é a regra 10 (~3.000 tokens, ou umas 8 chamadas). Aqui está o
**como**. Subagente só enxerga o que o briefing dá; cinco blocos, sempre,
nesta ordem:

1. **Contexto** — o que ele vai mexer e onde mora (caminho, branch, hash de
   base da regra 11). A conferência da base vai escrita como **`cd` no worktree
   e `git rev-parse --show-toplevel` antes do `rev-parse HEAD`**, nunca
   `git -C`: fora de um repositório, o `git -C` sobe para o pai em silêncio e
   devolve o hash de lá: a conferência confirma a base errada. A **primeira
   linha** do briefing pode ser `Runtime: codex` ou `Runtime: claude` (default,
   case-insensitive) para despachar o agente via Codex CLI em vez de Claude —
   quando o usuário disser "faz no codex", "roda no codex" ou equivalente, o
   despacho põe essa linha. Quem a lê é o preâmbulo `<!-- ponte-codex -->` do
   próprio `agents/<nome>.md`, que então faz uma chamada só a
   `scripts/despachar-codex.cjs`, commita o que o Codex deixou (o sandbox
   dele não grava em `.git`) e devolve a saída literal; a portaria só
   registra o valor no log. **O preâmbulo sozinho não segura um haiku**: com
   `Runtime: codex`, o briefing leva também o bloco de ponte de
   `skills/rainforest-mind/references/regra-10-runtime.md`, logo abaixo da linha. Uma linha opcional `Despacho: <caminho>` no
   mesmo bloco aponta o script quando ele não está nem em
   `$CLAUDE_PLUGIN_ROOT` nem na raiz do worktree (branch ainda não
   integrada). Agente **nativo do harness** (`general-purpose`, `Explore`) não
   tem `disallowedTools: Agent` — os 9 agentes do plugin têm, no próprio
   frontmatter; o nativo não. O briefing para ele leva a linha: "Não despache
   agente: você é folha; se não couber, devolva parcial com a lista do que
   não conferiu." (regra 10, agente despachado é folha).
2. **Objetivos** — numerados e concretos, um por linha.
3. **Restrições** — o que olhar e, explicitamente, o que ignorar. E uma pergunta
   **obrigatória**, respondida antes de despachar: *este trabalho precisa tocar
   algo fora do worktree para se validar de ponta a ponta* — diretório de estado
   do usuário, config global, serviço, banco? Se sim, **nomeie o caminho exato e
   proíba**, e prescreva a alternativa isolada (stub, fixture em pasta temporária,
   variável de ambiente de override). Se a ferramenta sob teste não tiver como
   apontar para outro lugar, a resposta é **dispensar o teste de ponta a ponta**
   nessa fatia e dizer isso no briefing — nunca backup-e-restaura em cima do dado
   real. Regra geral em prosa não basta: o caminho tem que estar escrito.
   **Arquivo temporário nunca tem nome genérico** (`$TEMP/msg.txt`): dois agentes
   gravaram a mensagem de commit no mesmo caminho e um commitou a do outro. O
   briefing já escreve o caminho com sufixo único, **literal** (o gate de worktree
   barra redirecionamento cujo destino começa com variável, como `> "$(mktemp)"`
   ou `> "$S/x"`); nome que só se sabe na hora vai pela ferramenta Write. A
   mensagem de commit e o corpo de PR vão no scratchpad da sessão. E **lista de
   detecção de um checker nunca vira lista de prescrição**: o que ele sabe
   reconhecer não é o que o agente deve escrever (uma lista colada assim gravou
   palavra acentuada em atas); o briefing prescreve a forma desejada por conta
   própria.

4. **Formato de saída** — a forma exata que a janela principal quer de volta,
   **e como devolvê-la**. As duas coisas: subagente **anônimo** devolve
   sozinho (o texto final dele é o valor de retorno), mas subagente
   **nomeado** é teammate persistente e só entrega chamando `SendMessage` —
   terminar o trabalho não entrega nada. Nomeou, o briefing manda devolver,
   e diz também que **reportar bloqueio é entrega válida** (ferramenta sem
   credencial, repo que sumiu, rede fechada), com o comando e a saída de
   erro colados. Silêncio não é. **O relatório é curto e tem teto declarado**
   (por exemplo, veredito por critério, comando, saída colada e nada além): a
   janela principal lê o veredito e confere o artefato, não o corpo — relatórios
   inteiros de 20 agentes levaram a janela a 96% de contexto.
5. **Critério de sucesso** — qual comando rodar, qual saída conta como pronto,
   e qual mutação (revertendo o comportamento real) tem que quebrar qual teste.
   O critério nomeia a **entrada real do sistema** e o efeito observável, nunca
   "a bateria sai 0" — essa forma mede o instrumento, e o instrumento é escrito
   por quem precisa dele verde (skill `plano`, seção do `pronto quando:`). E
   "prova por mutação" tem procedimento fechado: editar o **código de
   produção**, rodar a bateria, obter **exit 1**, colar a saída, reverter. Caso
   de teste que aplica a mutação numa cópia e marca `ok` não conta. **O bloco
   manda INVOCAR `node scripts/conferir-mutacao.cjs`** com os campos do bloco
   `mutacao:` do plano (`--arquivo`, `--de`, `--para`, `--bateria`) e colar a
   saída — nunca descrever o procedimento em prosa: prosa produz relato (2 de 3
   executores relataram errado), o script produz exit code.

O bloco 5 não é enfeite: é o que transforma "terminei" em evidência (regra 12),
e sai pronto do passo 4 da cadeia acima. Briefing vago produz trabalho vago, e
o custo de descobrir isso é uma rodada inteira.

**Porte** — quando a tarefa é portar uma implementação entre linguagens
(bash→cjs, py→cjs ou qualquer outro par), o critério de sucesso é **saída byte a byte
igual à do original** sobre os fixtures do original (mesmos argumentos, mesma entrada,
`diff` vazio entre as duas saídas). Testes verdes não é o critério; é o artefato real,
medido na saída dele. Helper de paridade (ordenação, serialização, quebra de linha) é
custo esperado dessa classe de tarefa, não gambiarra — exemplar é o par `conferir-entrega.cjs`
e `conferir-entrega.py` deste repo, que já vivem sob essa regra.

**Na volta, antes de aceitar:** `node scripts/conferir-entrega.cjs --worktree
<wt> --base <hash> --head-antes <hash>` é obrigatório, e **`entrada(s) nao
commitada(s)` é reprovação, não aviso**. Relatório internamente coerente é
indistinguível de relatório verdadeiro por leitura — só a comparação com o
estado do worktree separa os dois. Foi o único instrumento que pegou um agente
que escreveu os testes pedidos, viu que ficavam vermelhos, não commitou, não
mencionou, e entregou o verde das baterias que não exercitam o caminho real.

## Despachar: encadear vários

Vários subagentes em sequência não é loop mecânico. A janela principal despacha
um, **lê a saída**, e só então decide o que o próximo é — próxima fatia, passe
de crítica, refação, verificação, ângulo diferente. Cada prompt é composto na
hora com base no que acabou de voltar; não existe template compartilhado nem
número fixo de rodadas.

O teste que separa: **se as chamadas seriam iguais, era pra ser paralelo.** O
que faz a próxima ser diferente da anterior é a leitura da anterior. Tasks
independentes e sem ordem entre si vão juntas, numa mensagem só.

**Fechar a rodada paralela**: antes de declarar pronto, `ListAgents` e parar o
que a própria janela abriu e sobrou — nunca o que não é dela (regra 10,
fechamento de rodada; incidente 2026-09-23).

