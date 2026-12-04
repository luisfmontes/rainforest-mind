# verificar exige as checagens baratas do CI (S3) e as quatro [baixa] da revisão de dezembro

## Objetivo
O `marcar --estagio verificar --status ok` passa a rodar, ele mesmo, as checagens do CI que custam segundos. Assim o PR não sobe com falha que o CI pegaria em 20 a 27 minutos. Junto vão as quatro `[baixa]` que a volta 2 da revisão de dezembro deixou: uma regex, dois docstrings, uma guarda de `readdirSync` e um caso de teste do S5.

Fluxo mecânico de D4 do design `2026-12-03-revisao-bimestral-dez`. Os gates de comportamento (S1, S6, S8 e o briefing na portaria) ficam num fluxo próprio, porque cada um dispara dentro de toda sessão e pede a medição de falso positivo antes.

## Decisões fechadas
- **D1 — o `marcar verificar ok` roda as três checagens baratas do CI** — porquê: as seis ocorrências da família S3 (de `obs-2026-10-08-pr-sem-varrer-baterias` a `obs-2026-12-02-conferir-caixas-barato-antes-do-push`) são PR que o CI reprovou por algo que custava segundos. Exigir a linha na evidência seria texto colado, e a regra 12 diz que texto colado se fabrica. Rodar custa pouco: medido em 2026-12-04, `conferir-versao` leva 1,4 s, `conferir-glossario --exigir --caminhos` leva 0,1 s e `conferir-caixas --base <merge-base>` leva 1,8 s.
  - As três são as que o CI roda antes das baterias: `.github/workflows/baterias.yml:189` e `:196`, e `scripts/varrer-baterias.sh:201-218` para o `conferir-caixas`.
  - O `conferir-caixas` leva `--raiz <toplevel> --base $(git merge-base HEAD origin/main)`, igual ao CI. Sem `origin/main`, roda sem `--base`, também igual.
  - Exit ≠ 0 de qualquer uma recusa com exit 2. A mensagem traz o comando e a saída.
  - Cada `spawnSync` leva `windowsHide: true`.
- **D2 — só roda no repositório que tem esse CI** — porquê: o `estado.cjs` roda também em repo de cliente e nas caixas de areia das baterias. A condição é o toplevel ter `.github/workflows/baterias.yml` e o script da checagem. Faltando um dos dois, a checagem é pulada em silêncio. Com `--raiz` (código em outra árvore), também é pulada, como já acontece com o `head` do verificar (`scripts/estado.cjs:3590-3593`).
- **D3 — a guarda do `leve` no trilho protheus usa o `detectarTrilho`** — porquê: `scripts/estado.cjs:2634` chama `fs.readdirSync(pastaPlanos)` sem `try`. Quando `docs/plans` é arquivo, o `leve` cai com `ENOTDIR` em vez de recusar. O `detectarTrilho` de `hooks/lib/caminho-leve.cjs` já tem essa guarda. Junto, `temPastaDePlans` passa a exigir diretório (`statSync().isDirectory()`) em vez de `existsSync`.
- **D4 — o `RE_API_SO_MEMBRO` recusa contrabarra no segmento** — porquê: `hooks/gate-publicacao-destino.cjs:841` aceita `\` em `[^/?#%]+`. Com isso, `memberships/..\x` passa pela negação de `.`/`..`. A classe passa a `[^/?#%\\]+` nos quatro segmentos.
- **D5 — os dois docstrings voltam para cima da função que descrevem** — porquê: `/** #707 (D1): flags de gh api ... */`, em `hooks/gate-publicacao-destino.cjs:838`, ficou acima do `RE_API_SO_MEMBRO` e não do `FLAGS_API_VALOR`. E `/** Há alguma pasta docs/plans ... */`, em `hooks/lib/caminho-leve.cjs:241`, ficou acima do `detectarTrilho` e não do `temPastaDePlans`.
- **D6 — o S5 ganha o caso de rename e o de subpasta, numa bateria pequena nova** — porquê: o `soEstadoDoFluxo` (`scripts/estado.cjs:915-928`) trata o rename com `--no-renames` e a subpasta com `--show-prefix`, e nenhum dos dois tem teste. A bateria do S5 é a `testa-estado.sh`, que passa de 10 minutos. Pela decisão de 2026-10-13 (teste local só no alvo), os dois casos vão para uma bateria nova e rápida.

## Avaliado e descartado
- **Rodar as baterias vizinhas que o `baterias-do-diff` lista.** Medido no diff do #767, o `baterias-do-diff` lista 33 baterias. Entre elas estava a `testa-leitores-canonicos.cjs`, que reprovou o CI. Mesmo assim, rodar as 33 no `verificar` contraria a decisão do Luís de 2026-10-13 ("tá levando mais tempo no teste que desenvolvendo"): as vizinhas ficam para o CI do PR, e o CI vermelho se conserta na branch.
- **Exigir a linha do `conferir-caixas` no texto da evidência**, como propunha o semear. É texto que o agente cola sem rodar, e rodar custa menos de 2 s (D1).

## Fora de escopo
- Os gates S1, S6, S8 e a checagem do briefing na portaria: vão para o fluxo de comportamento, com a medição de falso positivo.
- O `verificar` rodar o comando da evidência (ideia `rf-verificar-roda-o-comando`): é outra mudança, que mexe em todo comando de critério.

## Varredura
docs/rainforest/varredura/2026-12-04-verificar-baratas.txt — nenhuma Issue ou PR aberto sobre o tema. Casou a família inteira do S3 no `ideias.jsonl`, que é a evidência da D1. Casaram também `rf-verificar-roda-o-comando` (vizinha, fora de escopo) e `conferir-caixas-pasta-inteira-ancorada`, um defeito do próprio `conferir-caixas` que não muda a decisão de rodá-lo. O `conferir-fluxo deriva` do `scripts/estado.cjs` deu 43 decisões intactas, entre elas D2, D3 e D10 da revisão de dezembro, e nenhuma muda com este fluxo.

## Em aberto
- Nada. As decisões são mecânicas e foram tomadas sem o Luís, sob "pode seguir no automatico". A D1 vai em "Decidido sem você" no PR.
