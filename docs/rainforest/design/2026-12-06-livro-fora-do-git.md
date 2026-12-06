# Livro de repos fora do git, em ~/.rainforest

## Objetivo
O histórico de repos avaliados é dado do usuário, como o `ideias.jsonl` e o `FOCO.md`, e passa a morar na raiz de dados (`resolverRaiz`). No repositório, que é público, fica o método do livro e a checagem.

## Decisões fechadas
- **D1 — O arquivo se divide em método e dado.** No repo, `vigias/livro-de-repos.md` mantém só o método: "Trilha", "Cascata", "Perguntas de Enxertar e de Ler", "Vocabulário de veredito", "Formato da linha", "Revisita por trilha final", "As seis perguntas" e "Por que a pergunta 4 aceita código". Saem a tabela "Avaliados", com 93 linhas, a "Fila da primeira rodada" e as seções de rodada (apoio-ao-dev, salvos-instagram). Porquê: quem instala o plugin recebe o método, não o histórico do Luís (`gh repo view` → PUBLIC).
- **D2 — O dado vira JSONL e ganha comando próprio.** Uma linha por avaliação em `<raiz>/livro-de-repos.jsonl`, com os campos `repo`, `data`, `veredito`, `reprovou_em`, `ultimo_push`, `relatorio` e `revisita_de`. O comando `scripts/livro.cjs` tem os modos `registrar`, `listar` e `buscar`. Ele copia do `ideias.cjs` a mecânica de gravação: backup antes, JSON válido em todas as linhas, linhas que não são o alvo idênticas byte a byte. Porquê: o veredito passa a ser recusado na hora de gravar, e não por um sensor que roda depois.
- **D3 — As 93 linhas migram uma vez só.** Um script de migração lê a tabela com o leitor que o `conferir-livro-de-repos.cjs` já tem e grava o JSONL na raiz do Luís. A migração confere que saem 93 linhas de dado, que `repo`+`data` não se repetem e que nenhuma célula fica vazia por erro de leitura. As linhas de antes do corte (2026-08-25) mantêm o veredito como está, porque o D8 do design 2026-08-25-regua-do-batedor-enxertar proíbe rejulgar com a régua nova.
- **D4 — Só os relatórios de avaliação de repo vão para `<raiz>/relatorios-repos/`.** São 12 citados pelo livro, mais 5 rodadas do batedor e o do ICM:
  - citados pelo livro: christopherkahler-base, batedor-seis-repos-indicados, batedor-doze-repos-indicados, fast-jev-e-laya, batedor-strands-reef-flowsint, anti-slop-tres-repos, claude-cockpit-troca-de-conta, buildpartner-plugin, releitura-do-livro, salvos-instagram, harness2, obscura;
  - rodadas do batedor: batedor-proposta-de-testador-robusto, 2026-08-28-batedor-repos, batedor-revisitas-e-busca, batedor-buscas-e-revisitas, batedor-ronda;
  - ICM: `2026-12-06-icm-van-clief`.

  O campo `relatorio` passa a guardar o caminho relativo à raiz. Handovers, relatos de incidente e o `trava-verde-que-so-testava-escrita` (citado pelo livro, mas é incidente) ficam em `relatorios/`. Porquê: o pedido foi o livro, e o resto fica plantado.
- **D5 — Cada usuário tem o próprio livro.** O livro mora na raiz de dados resolvida (`hooks/lib/raiz.cjs`) e nasce vazio; `listar` sem arquivo responde "livro vazio" com exit 0. As 93 linhas mais as 2 do ICM (branch `fluxo/livro-icm`, PR #781 fechado sem merge) vão só para o `~/.rainforest` do Luís. `livro-de-repos.jsonl` e `relatorios-repos/` entram na lista fechada do `scripts/backup.cjs`. Hoje essa lista só tem arquivos, então o plano confere se ela aceita diretório. Porquê: arquivo fora da lista fica sem backup.
- **D6 — O batedor lê pela raiz de dados.** `vigias/batedor-repos.md` (linha 64) e `vigias/dados-batedor-repos.js` (linhas 10 e 106, "relatorios/ e conteudo versionado") passam a ler o livro e os relatórios de repo pela raiz, mesmo com o vigia desligado desde 2026-10-24. Porquê: a Issue #110 foi o batedor lendo a raiz errada.
- **D7 — Modelo de ameaça do `registrar`.** Ele protege contra veredito fora do vocabulário fechado, quando a data é posterior ao corte, e contra repo já registrado sem `--revisita`. Não protege contra texto inventado em `reprovou_em` ou no relatório: isso continua com a regra 12, conferindo na fonte. O revisor cita este D7 desde a rodada 1.
- **D8 — Consumidores ajustados por consequência.**
  - **`conferir-livro-de-repos.cjs`:**
    - lê o JSONL da raiz por padrão;
    - o `--arquivo` continua aceitando fixture;
    - o caso de integração da bateria, que lia o livro real e o CI não alcança, passa a usar uma fixture pequena (uma linha pré-corte com veredito livre e uma pós-corte válida). Decidido com o Luís em 2026-12-06: copiar as 93 linhas para a fixture devolveria o histórico ao repo público, contra o D1; o livro real é conferido na migração, na máquina dele.
  - **`conferir-versao.cjs:223`:** perde `vigias/livro-de-repos.md` dos arquivos de registro, e `relatorios/` continua.
  - **`skills/plano/references/campo-busca.md`, linhas 28, 63 e 175:** o canal `livro` aponta para `livro.cjs buscar`.
  - **`GLOSSARIO.md`:** atualizado.
  - **`scripts/validar-colhidas.py:170`:** troca `existe("vigias/livro-de-repos.md")` pela existência do `livro.cjs`.
  - **Memória `repo-que-ele-traz-vai-pro-livro`:** passa a dizer "registrar pelo `livro.cjs`".

## Avaliado e descartado
- Mover o arquivo inteiro para `~/.rainforest`: levaria o método junto, e o plugin público ficaria sem a régua que o `conferir-livro-de-repos.cjs` e o batedor citam.
- Manter a tabela markdown na raiz: o vocabulário continuaria sendo pego só depois de gravado. A tabela já furou 6 de 40 vezes antes da checagem existir (cabeçalho do `conferir-livro-de-repos.cjs`).

## Fora de escopo
- Handovers e relatos de incidente em `relatorios/`: também são diário do dono num repo público, mas é outro assunto, a plantar.
- Apagar o histórico do git: o que já foi commitado continua público. A mudança vale daqui para frente.
- Designs, planos e o CHANGELOG antigos que citam `vigias/livro-de-repos.md`: são registro histórico e ficam como estão.

## Varredura
docs/rainforest/varredura/2026-12-06-livro-fora-do-git.txt. Ela achou a Issue #110 (o batedor lia o `ideias.jsonl` pela raiz errada), que virou o D6. Achou também a ideia `fila-do-livro-de-repos-e-prosa-que-ninguem-le`, que perde o objeto com o D1, porque a Fila sai do repo, e é colhida no fechar. A `arqueologo-na-cascata-do-livro-de-repos` não muda. Nenhuma branch remota toca o livro. O `deriva` não acha decisão ancorada nos arquivos tocados, fora o `conferir-versao.cjs`, que tem 7 decisões intactas; nenhuma delas é sobre `ARQUIVOS_REGISTRO`.

## Em aberto
- (vazio)
