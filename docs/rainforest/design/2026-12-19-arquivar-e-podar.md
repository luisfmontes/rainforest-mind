# Arquivo de ideias colhidas e poda da memória substituída

## Objetivo
Encolher o que é lido o tempo todo sem perder histórico. O `ideias.jsonl` vivo passa a ter só
as linhas abertas, e as finais vão para um arquivo ao lado. O `rainforest.db` vivo perde as
observações substituídas e os resumos invalidados, que vão para um banco de arquivo. Nada é
apagado: dá para voltar atrás nos dois.

Medido em 2026-12-19:
- `ideias.jsonl` tem 1.031 linhas e 1,86 MB. 612 estão colhidas e 26 descartadas ou
  unificadas, e essas 638 ocupam 65% dos bytes.
- `rainforest.db` tem 25 MB. 8.932 das 21.074 observações estão substituídas, e 228 dos 810
  resumos estão invalidados. As páginas livres somam só 243 de 6.081, então um VACUUM sozinho
  recupera cerca de 1 MB.

Pedido do Luís em 2026-12-19: Q1 A e Q2 A, as recomendadas, seguido de "vai no automatico".
Por isso o brainstorm fechou sem rodada de perguntas. Toda decisão abaixo foi tomada pela
recomendada e está marcada **[suposição — vetar no PR]** onde ele não opinou.

## Decisões fechadas
- **D1 — `ideias.cjs arquivar` move para `ideias-arquivo.jsonl`, na mesma raiz de dados, toda linha com status final (`colhida`, `descartada` ou `unificada`)** — porquê: o vivo fica só com o que está aberto (`plantada`, `em-colheita`). O movimento usa a mesma trava, backup e conferência das outras escritas do `ideias.cjs`, que é a porta única: vivo + arquivo antes = vivo + arquivo depois, e cada linha movida chega byte a byte. Sem idade mínima **[suposição — vetar no PR]**, porque status final não volta a mudar.
- **D2 — `arquivar` roda sob demanda; `colher`, `descartar` e `unificar` continuam gravando no vivo** — porquê: mudar o destino das três operações mexeria em contrato e baterias que já existem (design 2026-12-18-colheita-destino), sem ganho que justifique. O arquivo se refaz com um comando. **[suposição — vetar no PR]**
- **D3 — Quem precisa do histórico lê vivo e arquivo por um leitor único em `hooks/lib`; quem só quer as abertas lê o vivo** — porquê: há sete leitores do histórico, e a regra de onde mora o arquivo não pode se repetir em sete lugares.
  - Leem os dois: unicidade de id no `plantar`, `listar` com status final ou `todos`, `memoria.cjs reindexar` (índice de busca das ideias), `varrer.cjs`, `sugerir-elaboracoes.cjs` (conta observações de qualquer status) e `setup.cjs` ao remover projeto (slug em uso).
  - Leem só o vivo: `semear` (filtra `plantada`/`em-colheita`) e as operações que editam por id.
- **D4 — Operação por id (`editar`, `colher`, `descartar`, `unificar`, `reparar`) cujo id está no arquivo recusa com exit ≠ 0 e diz "está no ideias-arquivo.jsonl"** — porquê: editar o arquivo reabriria uma linha final. A mensagem diz onde a linha está, em vez de "não existe".
- **D5 — O `backup.cjs` passa a incluir `ideias-arquivo.jsonl` e `rainforest-arquivo.db` na lista fechada de entrada** — porquê: sem isso, o histórico sai do backup no instante em que é arquivado. O `rainforest-arquivo.db` entrou na revisão 1 (achado 2), pela mesma razão: depois do `podar`, 42% das observações moram só nele. **[decidido sem você — vetar no PR]**
- **D6 — `memoria.cjs podar` move para `rainforest-arquivo.db`, na mesma raiz, com o mesmo esquema de colunas, em duas transações (cópia no arquivo e COMMIT; depois conferência e DELETE no vivo — revisão 1, achado 4):**
  - **(a)** as observações substituídas que nenhum resumo vivo usa na conta de invalidação;
  - **(b)** os resumos invalidados;
  - **(c)** as linhas de `uso_memoria` que apontam para o que foi movido.

  porquê: o D3 de `2026-09-16-memoria-reconciliacao-e-consolidacao` fixou que "nada é apagado", para a fusão ruim continuar reversível. Mover para outro banco mantém esse invariante e mesmo assim encolhe o banco vivo. Apagar violaria o D3 e exigiria parar o fluxo.
- **D7 — Substituída cujo grupo (`projeto`, `consolidada_em`) tem resumo vivo, não invalidado, fica no banco vivo** — porquê: `invalidarResumoDaSuperada` (`scripts/memoria.cjs`) conta as superadas do grupo para decidir a invalidação. Tirar essas observações baixaria a fração e mudaria decisões futuras. Medido: 152 das 8.932 ficam e 8.780 saem.
- **D8 — `podar` exige backup do banco antes (o mesmo de `memoria.cjs backup`) e faz VACUUM depois; `--seco` só imprime as contagens** — porquê: a remoção do banco vivo só se desfaz pelo arquivo ou pelo backup, e o VACUUM é o que devolve o espaço ao disco.
- **D9 — `podar` recusa com exit ≠ 0 enquanto a manutenção do dia estiver viva** — porquê: a manutenção escreve no banco (o reconciliar leva cerca de 1 h). O sinal é o PID gravado em `manutencao-<data>.lock` estar vivo; a existência do arquivo não serve, porque a trava fica o dia inteiro.
- **D10 — Restaurar é SQL documentado na ajuda do `podar`, sem comando próprio** — porquê: o banco de arquivo tem o mesmo esquema, então voltar é `ATTACH` + `INSERT ... SELECT`. Um comando só para um caminho que talvez ninguém use é YAGNI. **[suposição — vetar no PR]**
- **D11 — Release MINOR** — porquê: entram dois comandos novos (tabela de versão do `CONTRIBUTING.md`).

## Avaliado e descartado
- **Só VACUUM:** as páginas livres somam 243 de 6.081 (cerca de 1 MB de 25 MB). Não resolve.
- **Apagar as substituídas:** viola o D3 de 2026-09-16 ("nada é apagado"); trocado por mover para o banco de arquivo (D6).
- **Podar todas as 8.932 substituídas:** 152 estão no grupo de um resumo vivo, e tirá-las muda a conta de `invalidarResumoDaSuperada` (D7).

## Fora de escopo
- Triagem das ideias plantadas (colher as que já têm código, unificar duplicadas, propor descarte). Corre em paralelo, fora deste fluxo, pelas operações que o `ideias.cjs` já tem.
- Telemetria `uso_memoria` de referências vivas: fica onde está, porque a utilidade a usa.
- Mudar a captura (`observar.cjs`) ou a manutenção diária.

## Varredura
docs/rainforest/varredura/2026-12-19-arquivar-e-podar.txt — nenhum PR ou issue anterior propôs arquivar ideias ou podar o banco. Achou a linha de commits do `substituida_por` ("memoria: substituida_por IS NULL em todo caminho de leitura", fluxo memoria-reconciliacao), que levou à leitura do design de 2026-09-16: o D3 dele ("nada é apagado") mudou a poda de apagar para mover (D6). Também achou o backup por `VACUUM INTO` (e72d4514), que o D8 reaproveita. A consulta `deriva` em `scripts/ideias.cjs` e `scripts/memoria.cjs` mostrou 24 decisões intactas, nenhuma contrariada por este design.

## Em aberto
- **Risco aceito (revisão 1, achado 3):** a medição de utilidade (`scripts/lib/utilidade.cjs`) conta frequência de termo no FTS vivo e o `--repontuar` reconstrói o `uso_memoria` só pelo banco vivo. Depois do `podar`, termos ficam mais raros e uma observação servida e podada some da repontuação. O efeito não foi medido. Fica plantado como `utilidade-le-o-arquivo-do-banco`, porque o `podar` é manual e o `--repontuar` é raro. **[decidido sem você — vetar no PR]**
