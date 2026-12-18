# Design: colheita de observação exige destino, e "coberta pelo texto" deixa de ser saída

Fluxo `2026-12-18-colheita-destino`. Propostas P1, P2 e P3 da #796. A P4 fica plantada. A política foi decidida pelo Luís em 18/12, com "recomendado" para a opção A.

## Objetivo

Hoje o `ideias.cjs colher` aceita qualquer texto livre no `resultado`. A família "fato que o ambiente responde" foi colhida como "já coberta pelo texto vigente" e voltou 9 vezes. Uma observação que aconteceu com o texto já existindo prova que o texto não bastou. A colheita de observação passa a exigir um destino entre opções fechadas, sem a opção "coberta". O destino fica visível para o `semear`.

## Decisões fechadas

### Decididas pelo Luís

- **D1 — A colheita de observação exige o campo `destino`**, com um destes valores: `mecanismo`, `texto`, `memoria`, `avulsa` ou `pendente`. Sem destino, ou com valor fora dessa lista, sai com exit 1 e lista os valores aceitos. "Coberta" não é um dos valores, e por isso não há como colher dizendo só que já estava coberta. A ideia comum (sem `"tipo": "observacao"`) não muda.
- **D2 — `destino: memoria` exige que a memória seja do mesmo projeto da observação (P2).** Vale também o CLAUDE.md de usuário, que carrega em todo projeto.
- **D3 — O `semear` exige, para cada proposta "falta mecanismo X", a busca que provou a ausência (P3).** A busca é colada na proposta e cobre o código e os documentos do repo (`DESIGN.md`, `docs/`, README). Lugar vazio não prova ausência.
- **D4 — A P4 vira ideia plantada.** É o gate no Stop que procuraria afirmação de estado do ambiente sem chamada de ferramenta no turno. Antes é preciso desenhar o falso positivo.

### Decidido sem você (modo autônomo)

- **D5 — `mecanismo`, `texto` e `memoria` exigem `onde` não vazio:** o arquivo, o PR ou o caminho da memória onde o conserto mora. `avulsa` (caso isolado, sem família) e `pendente` (família sem conserto ainda) não exigem `onde`.
- **D6 — O projeto da memória é derivado do caminho em `onde`, e não declarado.** Valem:
  - um caminho com `.claude/projects/<pasta>/memory/` em que `<pasta>` termina em `-<projeto da observação>`, sem distinguir maiúsculas;
  - o CLAUDE.md de usuário (`.claude/CLAUDE.md`, fora de `projects/`).

  Fora disso, a colheita é recusada com a pasta que veio e o projeto que se esperava. Um nome declarado à mão repetiria o defeito do item 2 da #796.
- **D7 — O `semear.cjs` mostra o `destino` de cada observação.** A linha sai `[colhida → pendente]`, e uma observação colhida antes desta versão, sem destino, sai como hoje. Um campo que ninguém lê não conserta nada: o item 2 da #796 é justamente o `semear` tratando `colhida` como resolvida. A skill `semear` passa a dizer que colhida com destino `pendente` é família aberta.
- **D8 — Nada retroativo.** As 513 observações já colhidas continuam válidas sem `destino`. A regra vale na hora de colher, como o `cue` da regra 13.
- **D9 — A documentação acompanha:** `commands/ideia.md`, o verbete `colher` do `GLOSSARIO.md` e a elaboração `references/regra-13.md`. O núcleo da regra 13 não muda, porque a folga do núcleo injetado é de 1 B.
- **D10 — Versão MINOR,** porque o `colher` passa a recusar o que antes aceitava.

## Avaliado e descartado

- **Recusar por regex no `resultado` ("já coberta"):** um padrão como `/cobert/` também casa "cobertura" e "descoberta", e um texto livre sempre escapa. A recusa é estrutural: "coberta" não está na lista de destinos.
- **`pendente` fora do `colhida`, com a observação continuando plantada:** o Luís pôs `pendente` na lista de destinos. A D7 dá a ele um leitor.
- **Projeto da memória num campo declarado:** descartado pela D6.

## Fora de escopo

- **P4 da #796:** plantada (D4).
- **Revisar as 155 colheitas antigas que citam "cobert":** a contagem vem de um padrão largo, que também pega "cobertura" e "descoberta". O trabalho retroativo fica para a próxima revisão bimestral.

## Varredura

`docs/rainforest/varredura/2026-12-18-colheita-destino.txt`, com os termos `colheita`, `coberta pelo texto`, `destino`, `796` e `semear`.
- Nenhum PR aberto mexe no `ideias.cjs` ou no `semear`.
- As Issues abertas achadas são a #762, a #793, a #796 e a #811, e nenhuma toca a colheita além da própria #796.

## Em aberto

Nada.

## Pronto quando

- `colher` de observação sem `destino`, ou com `destino` fora da lista, sai 1 e não muda o `ideias.jsonl`.
- `destino: memoria` com `onde` numa memória de outro projeto sai 1. Com a memória do mesmo projeto, ou com o CLAUDE.md de usuário, colhe.
- `node scripts/semear.cjs` mostra `[colhida → pendente]` para uma observação colhida com esse destino.
- A ideia da P4 está plantada, com gancho.
