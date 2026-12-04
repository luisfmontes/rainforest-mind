# Memória da abertura: o próprio projeto, ranqueado pela utilidade (#762)

## Objetivo
A Issue #762 mediu três defeitos na abertura da memória (`hooks/memoria-session-start.cjs`):
- A régua D9 mandou ligar o ranking por utilidade, e o ranking não foi ligado.
- Entram observações de outros projetos.
- Quase nada do que está guardado chega a ser servido.

Um levantamento só de leitura em 2026-12-04 mediu a causa de cada um no banco real (`~/.rainforest/rainforest.db`). Os projetos de trabalho aparecem como `projeto-A` e `projeto-B`, como na Issue.

- **Linhas de outros projetos.** O `FOCO.md` está parado num título de setembro desde 2026-09-28, e a chave `foco` está desligada (`focoLigado()` devolve `false`). Mesmo assim, a abertura lê o título (`:427`) e roda a busca FTS das "casadas" (`:96-108`), que não filtra por projeto. Resultado:

  | projeto | com o foco real | sem foco |
  |---|---|---|
  | `projeto-A` | 9 próprias e 5 de outros projetos | 14 próprias |
  | `rainforest-mind` | 9 próprias e 5 de outros projetos | 14 próprias |
  | `projeto-B` | 13 próprias e 1 de outro projeto | 14 próprias |

  As 5 linhas alheias são as mesmas em qualquer projeto. Há ainda o "completar com outros projetos" de `lerObservacoes` (`:237-255`) e do recurso de FTS (`:134-152`): quando o projeto tem menos de 14 observações vivas, as vagas que sobram vão para outros projetos.
- **Ranking.** A ordem é só por data (`ORDER BY criada_em DESC`, e o corte final em `:441-443`). A nota de utilidade existe em `uso_memoria(origem, ref_id, sessao, servida, nota, canal, posicao)`, uma linha por observação por sessão, gravada por `scripts/lib/utilidade.cjs:611-618`. Uma avaliação offline sobre 584 sessões, dentro da piscina "servidas + contrafactual", deu estes números:

  | regra | sessões com perda | sessões com servida útil (≥ 0,5) |
  |---|---|---|
  | controle: recência dentro da piscina | 268 (45,9%) | 251 (43,0%) |
  | recência + 0,25 × nota média prévia | 239 (40,9%) | 279 (47,8%) |
  | **recência + 1 × nota média prévia** | **227 (38,9%)** | **283 (48,5%)** |
  | recência + 4 × nota média prévia | 227 (38,9%) | 276 (47,3%) |

  O ganho líquido do histórico é de +5,5 pp de sessões úteis. Isso é um teto, porque a piscina foi escolhida pelo texto da sessão.

## Decisões fechadas
- **D1 — A abertura só lê o `FOCO.md` e roda a busca FTS quando `focoLigado()` for verdadeiro.** O foco foi desligado como padrão em 2026-10-24, e o arquivo que ficou para trás não pode decidir o que a memória serve. atende: #762 item 2.
- **D2 — A abertura serve só o próprio projeto, e a vaga que sobra fica vazia.** O projeto próprio é a lista `projetosList` que a abertura já monta (as chaves do projeto, comparadas sem diferenciar maiúsculas). O "completar com outros projetos" sai de `lerObservacoes` e do recurso de FTS. A busca FTS, quando o foco estiver ligado, também filtra por `projetosList`. Porquê: é o critério de aceite da #762 ("nenhuma linha com rótulo de outro projeto"), e o canal do pedido já busca em todos os projetos quando o assunto pede. Custo medido: nas aberturas passadas, 42% das linhas eram de outro projeto, com 5,0% úteis contra 13,0% das próprias. *Decidido sem o Luís, em modo autônomo, com a recomendada do levantamento. Fica marcado para veto no PR.* atende: #762 item 2.
- **D3 — Ranking: recência normalizada mais a nota média prévia, com peso 1.**
  - **Candidatas.** Observações vivas e não consolidadas do próprio projeto: as 20 mais recentes, mais até 20 das que têm nota média maior que 0 em `uso_memoria`, de qualquer idade. Os resumos recentes também entram, como hoje.
  - **Pontuação.** A recência é a posição na ordem por data dentro das candidatas, normalizada de 1 (a mais nova) a 0 (a mais velha). A ela se soma a nota média de `uso_memoria` daquela observação (`origem = 'observacao'`, nota não nula, qualquer canal). Sem histórico, a nota média vale 0.
  - **Ordem e corte.** As 14 de maior pontuação entram, em ordem decrescente de pontuação. O corte por bytes (`travarOrcamentoMemoria`) tira a de menor pontuação primeiro.
  - **Porquê.** Na tabela, peso 1 empatou ou venceu 0,25 e 4. O termo de recência mantém a observação nova entrando, mesmo sem histórico.
  - atende: #762 item 1, `memoria-sinal-de-utilidade-no-ranking`.

## Avaliado e descartado
- **Rebaixar a observação de passo de fluxo já fechado (item 3 da #762), por enquanto.**
  - Das 14 linhas servidas em `projeto-A`, só 4 têm vínculo com algum fluxo, e o critério seguro ("todos os fluxos da sessão em `fechar ok`") rebaixa 0 delas.
  - O estado do fluxo aberto mora no worktree dele, não no checkout principal.
  - O critério alternativo, "só a última observação de cada sessão vale", foi refutado pelos dados: as não-últimas pontuam melhor (13,6% úteis contra 6,1%).
  - Sobe como pergunta ao Luís.
- **Reordenar pelo bm25 do foco (`memoria-utilidade-dentro-do-bm25`).** A abertura não tem consulta: o foco é constante e, como consulta, traz as mesmas 5 observações em toda sessão. A ideia continua valendo para o `buscar`.

## Fora de escopo
- **A régua D7** (o relatório diz "SAI o canal do assunto"). Os hooks do canal também injetam o glossário, e o levantamento argumenta que a segunda condição da régua não é alcançável pela construção do contrafactual. Sobe como pergunta ao Luís.
- **O critério de sucesso da #762.** O "19%" mistura períodos. A abertura caiu de 28% para cerca de 10% depois de 09/10, e a janela de 14 dias tem erro-padrão de cerca de 3 pp. Sobe como pergunta ao Luís. Até lá, a linha de base registrada é a de 2026-10-09 a 2026-12-03: 30 de 304 sessões com servida útil (9,9%).

## Varredura
docs/rainforest/varredura/2026-12-04-memoria-ranking.txt

## Em aberto
nada
