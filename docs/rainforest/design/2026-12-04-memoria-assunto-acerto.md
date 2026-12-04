# Acerto da memória por assunto: busca do subagente, corte em 2 e busca ativa

## Objetivo
Subir o acerto da memória injetada pelos canais do assunto, que são o pedido (`hooks/memoria-assunto-prompt.cjs`) e o subagente (`hooks/memoria-assunto-agente.cjs`). Pedido do Luís em 2026-12-04: "pode fazer as 4 opções" e "no automático até o merge". A alavanca 1, o ranking da abertura, já entrou no PR #767.

Números do relatório de 2026-12-04 (`node scripts/memoria.cjs utilidade --relatorio`):
- Fração de sessões com servida útil por canal:
  - pedido: 39% (135 de 350);
  - subagente: 11% (12 de 112);
  - abertura: 19% (109 de 584).
- Buscas ativas: 40 sessões principais de 394, e 2 subagentes de 130.
- Nos canais do assunto, por posição servida:

  | Posição | Pedido (úteis) | Subagente (úteis) |
  |---|---|---|
  | 1 | 113 de 1161 | 4 de 101 |
  | 2 | 41 de 680 | 3 de 85 |
  | 3 | 18 de 411 | 0 de 49 |

  Só 4 sessões tiveram servida útil do assunto **apenas** na posição 3 ou depois.

## Decisões fechadas
- **D1 — A busca do subagente limpa o briefing antes de montar a consulta.**
  - O que sai: tokens com dígito (hash, número de linha, versão), tokens com menos de 3 letras e uma lista curta de palavras de instrução de briefing, como `rode`, `cole`, `destrutivo`, `edite`, `commite`, `severidade`, `veredito`, `alta`, `media`, `baixa` e `evite`.
  - Porquê: `construirQueryAssunto` escolhe os 30 termos mais **raros** do texto. Num briefing, os termos raros são o texto fixo de instrução e os números. Medido em 2026-12-04 sobre quatro briefings reais desta sessão, a consulta saiu com `"rode" OR "cole" OR "destrutivo" OR "284" OR "701" OR "alta"…`. Esses termos casam com memória de processo, não com o assunto da tarefa, e é por isso que o canal do subagente fica abaixo da abertura.
  - A limpeza vale só para o subagente. O pedido do usuário não carrega esse texto fixo e acerta 39%. Mexer nele junto misturaria os dois efeitos na medição.
- **D2 — Os dois canais do assunto passam a servir no máximo 2 memórias, e não 3.**
  - Porquê: a posição 3 rende 4% no pedido e 0% no subagente. Cortar perde no máximo 4 sessões das 350 e tira um terço dos bytes injetados.
  - A constante `MAX_ASSUNTO = 2` mora em `hooks/lib/memoria-assunto.cjs`, e os dois hooks a usam. O padrão de `buscarPorAssunto` continua 3, para não mudar quem chama a função de outro jeito (`scripts/calibrar-limiar-assunto.cjs` e as baterias da lib).
- **D3 — Todo briefing de subagente com contexto ganha uma linha com o comando de busca ativa.**
  - A linha: `Memória de outro assunto: node "<plugin>/scripts/memoria.cjs" buscar --texto "<termos>"`, com o caminho absoluto do plugin que roda. Ela entra mesmo quando não há memória a injetar, e não entra com `Contexto: cego`.
  - Porquê: só 2 de 130 subagentes buscaram por conta própria, e o subagente não tem como saber que a memória existe nem como consultá-la. O relatório conta a busca pela string `memoria.cjs buscar` no `tool_use`, então o efeito aparece na linha `buscas ativas`.
- **D4 — A abertura não muda.** Porquê: a #762 mede o ranking da abertura numa janela de 56 dias. Qualquer mudança na abertura agora misturaria os efeitos.

## Avaliado e descartado
- **Cortar da posição 4 em diante na abertura:** contraria a D4, e fica para quando a janela da #762 fechar.
- **Tirar blocos de código e caminhos do briefing:** o assunto costuma estar neles (nome de função, de arquivo). A limpeza só tira o ruído medido.
- **Não injetar memória em agente de execução mecânica:** sem a D1, não dá para saber se o problema era o agente ou a consulta. Medir primeiro.

## Fora de escopo
- A abertura (D4) e a leitura do ranking da #762.
- A calibração do limiar bm25 e do teto de df: são do design 2026-10-08 e não foram medidos de novo aqui.

## Como se mede
Pelo mesmo relatório, 14 dias depois de a versão estar viva no cache:
- a linha `canal subagente` tem de subir em relação a 11%;
- a linha `buscas ativas` tem de mostrar mais de 2 subagentes;
- a linha `canal pedido` não pode cair mais que 2 pontos (o custo da D2).

## Varredura
`docs/rainforest/varredura/2026-12-04-memoria-assunto-acerto.txt`. Só a #762 está aberta, e ela é sobre a abertura, que fica de fora (D4). Este fluxo colhe a ideia `canal-subagente-abaixo-da-abertura`, plantada em 2026-12-04.

## Em aberto
- Nada. As decisões são da sessão, sob "pode fazer as 4 opções" e "no automático até o merge", e vão em "Decidido sem você" no PR.

## Decidido na execução
- **Sem banco, a linha da D3 não sai** (2026-12-04): o comando que ela sugere falharia, e o plano manda a falha calada continuar (exit 0 e nada). Com banco e sem memória a injetar, a linha sai.
- **A limpeza da D1 ficou mais estreita** (revisão 1, 2026-12-04): tirar todo token com dígito e todo token de 2 letras levava junto assunto real (`bm25`, `fts5`, `df`). Agora saem só número puro, hash (7+ hexadecimais com dígito) e token de 1 caractere, além da lista; palavra comum de 2 letras já sai pelo teto de df.
