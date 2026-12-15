# Forma aceita pelos gates chega antes da recusa

## Objetivo

Dizer, na abertura da sessão e no início de cada subagente, a forma que os gates aceitam nos
quatro comandos que eles mais recusam. Hoje o modelo só descobre a forma levando a recusa, e
cada recusa custa uma chamada perdida e mais um turno.

Pedido do Luís em 2026-12-15, com as recomendadas aceitas ("recomendado") e o resto delegado
("segue no automatico"). As decisões abaixo foram tomadas pela sessão sob essa delegação.

## Medição

Transcritos dos últimos 30 dias (897 com `git commit`). "Antes" é a tentativa feita antes de a
sessão ter visto a recusa; "depois", a feita já com a forma certa no contexto.

| Forma | Recusas | Taxa antes | Taxa depois |
|---|---|---|---|
| `gh pr merge` junto de outro comando | 87 | 46,5% (60/129) | 7,1% (27/379) |
| assunto do commit acima de 72 colunas | 263 | 8,7% (197/2267) | 3,2% (66/2059) |
| `--body-file` com variável | 38 | 5,2% (34/651) | 1,1% (4/369) |
| mensagem por stdin ou heredoc | 139 | 4,1% (119/2903) | 1,4% (20/1423) |

O "depois" inclui a segunda tentativa logo após a recusa, que quase sempre passa. Então a
diferença mede um limite otimista, não a queda que se espera.

Quem leva a recusa: janela principal em 119 das 263 de assunto, 93 das 139 de heredoc e todas
as de `gh`. O agente `executor` deste plugin leva 45 de assunto e 21 de heredoc; um agente de
implementação de outro plugin leva 87 e 18. A mediana do assunto recusado é 77 colunas, e
125 dos 263 têm até 76: o modelo mira perto do limite e passa por pouco.

## Decisões fechadas

- **D1 — O aviso chega por um hook próprio, `hooks/forma-gates.cjs`, em `SessionStart` e `SubagentStart`** — porquê: o pedido original era editar `agents/executor.md` e as skills `executar` e `fechar`, mas isso alcança só 66 das 402 recusas de commit e nenhuma das de `gh`. O hook alcança todo repositório e todo agente, inclusive os de outro plugin. O texto novo não entra nos arquivos do pedido original, para haver uma fonte só.
- **D2 — O texto não entra no núcleo das regras nem no payload do `foco-session-start.cjs`** — porquê: o pior caso daquele payload é 8.075 B de um teto congelado de 8.100 B, e o harness limita a entrega por hook. Hook separado tem o limite dele e deixa as constantes congeladas como estão. Teto próprio: 600 B na abertura e 350 B no subagente.
- **D3 — O subagente recebe só a forma do commit; a janela principal recebe as três (commit, merge e corpo de PR)** — porquê: as 125 recusas de merge e `--body-file` são todas da janela principal, e subagente não usa `gh`.
- **D4 — O texto manda mirar 60 caracteres no assunto e diz que acima de 72 é recusado** — porquê: com metade dos excessos em até 4 colunas, repetir "72" mantém o modelo na beirada.
- **D5 — A bateria tira os comandos do próprio texto emitido e os passa pelos gates de verdade** — porquê: exemplo prescrito que o gate barra já aconteceu duas vezes (#592 e PR #630). Forma aceita sai 0; o controle (assunto de 73 colunas, merge com atribuição antes, corpo com variável, `-F -`) sai 2.
- **D6 — Falha do hook sai 0 e em silêncio** — porquê: aviso não pode derrubar abertura nem despacho de agente.
- **D7 — O medidor entra no repositório como `scripts/medir-recusas.cjs`** — porquê: o resultado só aparece em semanas, e a comparação precisa do mesmo instrumento. O classificador olha a linha do motivo: um rascunho que olhava a mensagem inteira contou 423 no lugar de 263, porque toda recusa do gate de commit cita "72 colunas".

## Avaliado e descartado

- **Editar só `executor.md`, `executar` e `fechar`** (o pedido original): ver D1, alcança 66 de 402 recusas de commit.
- **Pôr a linha no núcleo das regras**: ver D2, sobram 25 B no pior caso.
- **Afrouxar os gates**: o limite de 72 já foi avaliado e mantido no design `2026-11-17-gates-sem-ruido`, e a leitura genérica de heredoc foi reprovada em três rodadas de revisão.
- **Instalar o plugin de onde a ideia saiu**: ele aprende os fatos com chamada extra de modelo. Aqui as formas são fixas e conhecidas, e um texto de 600 B resolve.

## Fora de escopo

- As recusas do `gate-worktree` em subagente (1.080 no período): são muitas formas diferentes, e cada uma pede análise própria.
- As 81 recusas de comando encapsulado do `gate-fechar-issue`: lidas uma a uma por tipo, 24 são `bash -c`, 18 são script em variável sem aspas e 39 se espalham em outras formas. Nenhuma forma única cobre a família.

## Varredura

docs/rainforest/varredura/2026-12-15-forma-aceita.txt — achou a #796 (aberta), em que regra só em texto voltou a falhar nove vezes. Ela mudou o design: a medição "antes e depois" foi feita para saber se aqui o texto funciona, e a remedição ganhou instrumento (D7). Achou também a #592 e o PR #630, que deram a D5.

## Em aberto

nada
