# O orquestrador contra os agentes: medição de 21/12/2026

## O que foi medido

Transcritos de 19/10 a 20/12. Peso de cada chamada: cache lido 0,1, cache escrito 1,6, saída 5, entrada 1. Uma chamada à API é uma mensagem distinta, identificada por `message.id`.

## O que saiu

- O orquestrador é 64% do peso do último mês. Na semana de 19/10 foram 50%, e na de 14/12 foram 71%.
- O volume semanal foi de 509 mi para 999 mi.
- O contexto médio por chamada ficou entre 230 e 250 mil tokens.
- 42% do gasto do orquestrador vem de chamadas com contexto acima de 310 mil.
- Sequências de 10 ou mais chamadas sem despachar somam 65% do gasto. Ler e buscar arquivo são 26%. Git são 10%.
- Uma chamada com 250 mil de contexto custa cerca de 25 mil tokens novos, seja qual for o tamanho do resultado.

## Por que o limiar de 3.000 tokens não segurou

O custo de uma leitura é reler o contexto inteiro a cada chamada. O tamanho do resultado pesa pouco. Por isso a regra de 3.000 tokens não freou as sequências longas.

## O que mudou

A regra 10 passa a contar chamadas: a tarefa que vai pedir umas 8 chamadas ou mais, inclusive de leitura e busca, vai para um agente. O critério de 3.000 tokens continua. O hook `aviso-orquestrador.cjs` avisa quando há mais de 10 chamadas seguidas e contexto de 120.000 tokens ou mais. O hook só avisa. O detalhe está no design.

## Limites da medição

A cauda do transcrito foi medida em 7 transcritos locais: 25 KB por chamada na mediana, 42 a 52 KB no percentil 90 e 100 KB no máximo. A maior sequência sem despachar teve 185 chamadas. O peso é uma conta de custo, não a fatura.
