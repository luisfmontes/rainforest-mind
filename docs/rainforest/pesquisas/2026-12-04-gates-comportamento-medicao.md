# Medição dos gates de comportamento propostos pelo semear de 2026-12-03

Medição só de leitura, feita em 2026-12-04 por subagente, sobre os transcritos de sessão desde 2026-10-05 (19.758 arquivos, 2.950 de subagente), o `ideias.jsonl` e o histórico git deste repositório. Cada medidor foi conferido antes num controle positivo, um evento real da família, e a janela principal conferiu duas citações na fonte. Cada amostra tem 15 itens, sorteados com semente fixa e classificados por um avaliador só.

| Gate | Condição | Disparos | Falso positivo na amostra | Cobertura da família |
|---|---|---|---|---|
| S1 | `Q<n>?` no último texto, sem `Já conferi:` | 4.535 turnos (363 sessões) | 11 de 15; 3 indeterminados | não demonstrada; o gate só cobra o formato |
| S6 | `gh issue create` cita arquivo no diff da branch (diff real, só este repo) | 31 de 57 com diff | 2 de 15 (V2, só código: 1 de 13) | 5 de 14 |
| S8 | SmartClient, condição ampla | 120 | 7 de 15 | 4 de 4 |
| S8 | SmartClient, variante estreita | 63 (26 sessões) | 1 de 15 | 3 de 4 |
| S4 | prompt de Agent com `>`/`>>` para destino iniciado por `$` | 34 | 13 de 34 (11 descritivos) | 1 de 6; o gate de execução barrou 10 dos 12 reais |

## S1
- Proxy de pergunta que já tinha resposta: a mensagem seguinte do Luís corrige em 21 de 4.535 turnos (0,5%) pelo regex estrito, e em 51 (1,1%) pelo largo.
- O gate atual (`gate-pergunta-memoria`, com 3 termos ou mais casando memória) acharia memória em 325 de 3.998 turnos. Só 3 desses tiveram correção do usuário depois.
- Variantes: só depois de compactação dá 77 disparos e 0 das 21 correções. Só `Q` repetida dá 667 disparos e 1 das 21.

## S6
- 250 criações reais de Issue, todas da sessão principal.
- Verdadeiros da amostra: Issues de sobras de revisão e de defeito em arquivo que o próprio PR edita.
- Falsos da amostra: uma Issue que só cita o design doc da branch e uma sobre regra fora do ramo.
- Pelo proxy por Edit/Write, outros falsos positivos apareceram: Issue para outro repositório citando arquivo homônimo, e Issue sobre prova em outra máquina citando só docs.
- Escapam do gate: Issue criada da `main` (diff vazio) e a mesma família reincidindo em outro PR.

## S8
- Falsos da condição ampla: correção ("removido da premissa"), texto meta do próprio semear, título de link de documentação, tabela de portas e frases de negação.
- A variante estreita exige preposição ou verbo de uso antes do termo, e exclui negação, remoção, meta e link/porta. Ela perde o evento de 2026-10-06 ("ou o SmartClient instalado").

## S4
- `mktemp` solto aparece em 519 prompts (16,6%), quase todos orientação legítima.
- Os falsos positivos são briefings que descrevem a regra ("o gate barra `> "$X/f"`"), cenários de teste e regex acidental em template.
- O evento de 2026-12-02 não passa por gate de prompt, porque foi o executor quem gerou o redirecionamento.
- O item de hash de base (comprimento diferente de 40) dá 249 disparos, todos legítimos na amostra. Os 3 eventos da família tinham 40 caracteres.

## Lacunas
- S1: não foi medido quantas `Q` a memória ou o ambiente respondiam de fato; os números acima são proxies.
- S6: o diff real só foi recuperado neste repositório, e é o diff final do PR (squash), o que pode superestimar um pouco.
- S8: só um termo foi medido.
- Classificação por um avaliador só, sem segundo leitor.
