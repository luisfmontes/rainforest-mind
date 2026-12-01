# Rodada 21: recência do `.gates.json` pelo git, não pelo mtime (#732)

## Objetivo

Deixar a portaria e o aviso de fluxo reconhecerem um trilho protheus com trabalho recente num repositório que também tem `docs/rainforest/estado/` (#732), sem reabrir o buraco que a emenda da D1.3 de `portaria-publicacao` (2026-11-18) fechou.

Medido em 2026-11-28 no `main` `41165e1e`:

- **Onde o mtime entra hoje.** `gateAbreFluxo` (`hooks/lib/caminho-leve.cjs:107`) abre o trilho por um `.gates.json` sem `branch` quando o mtime do arquivo tem menos de 24 h.
- **Por que ele não vale sob o trilho rainforest.** `git worktree add` grava todo arquivo com mtime de agora. Por isso a emenda da D1.3 desliga essa regra quando o trilho detectado é o rainforest (`exigeVinculo`), e lá só abre `branch` igual à atual ou diff commitado da branch.
- **O caso da #732 é o do teste `O5`** de `hooks/testa-portaria-fluxo-pulado.cjs`: trilho rainforest na raiz, `.gates.json` recente sem vínculo, branch sem fluxo. Ele sai 2 de propósito.
- **No repositório Protheus de inovação os `.gates.json` são commitados a cada estágio** (`git log --since=21.days -- '*.gates.json'`: 5 commits, o último em 2026-11-26). A data do commit é um sinal de recência que um worktree novo não fabrica.

Decisão do Luís em 2026-11-28 ("recomendado" à Q2 A, rodada 20): recência pelo git, e a regra de 18/11 cai junto com o sinal fabricado.

## Decisões fechadas

- **D1 — A recência de um `.gates.json` sem `branch` vem do git.**
  - **Limpo** (rastreado e sem mudança no working tree): vale a data do último commit que o tocou (`%ct`).
  - **Sujo** (modificado, não rastreado ou ignorado pelo `.gitignore`): vale o mtime, porque o checkout só grava arquivo rastreado e limpo e não fabrica os outros. Emenda do plano: o ignorado entrou depois da sonda de 2026-11-28 (`git status --ignored=matching` lista com `!!`).
  - Abre quando essa data tem menos de 24 h, como hoje.
  - Sem git que responda (repositório sem commit, `git` ausente ou com erro), a recência não abre, e valem só `branch` e o diff da branch.
  - **Porquê:** o mtime de arquivo limpo é exatamente o que `git worktree add` fabrica. A data do commit e a sujeira não são fabricadas por ele.
  - **Leitura:** duas chamadas de git por consulta, não uma por arquivo. Uma é `git log --since=<24 h> --format=%ct --name-only -- '*.gates.json'`; a outra é `git status --porcelain -z --untracked-files=all --ignored=matching -- '*.gates.json'`. Repositório com 25 `.gates.json` faria 25 chamadas a cada despacho.
- **D2 — Com o sinal do git, a recência vale também sob o trilho rainforest.** O parâmetro `exigeVinculo` de `protheusAberto` sai, e a portaria passa a chamar `protheusAberto` igual nos dois trilhos.
  - **Porquê:** a emenda da D1.3 existia só porque o mtime era fabricado (texto da emenda: "`git worktree add` grava todo arquivo com mtime de agora").
  - **Modelo de ameaça:** protege contra agente que escreve despachado sem trilho com trabalho recente. Fica fora o mesmo alcance que a D1 de `portaria-publicacao` já aceitava: um `.gates.json` de outro cliente no mesmo repositório, commitado ou mexido nas últimas 24 h e sem `branch`, também libera. Fica fora também commit feito de propósito só para abrir o trilho, porque a portaria protege contra esquecimento, não contra quem a contorna.
- **D3 — O aviso de fluxo segue a portaria no repositório misto.** Com trilho rainforest detectado, `fluXoAberto` (`hooks/lib/aviso-fluxo-comum.cjs`) também conta aberto um trilho protheus aberto por `protheusAberto`, quando existe pasta `docs/plans`.
  - **Porquê:** sem isso, o despacho passa na portaria e a primeira edição da sessão principal na mesma branch é barrada pelo aviso de fluxo, que só olha o `resolver` do rainforest. A #732 pediu o caminho de ponta a ponta.
- **D4 — Versão 2.18.0 (MINOR).** Muda o contrato de quando o trilho protheus conta aberto (`CONTRIBUTING.md`: mudou o contrato de algo).

## Avaliado e descartado

- **Classificar o trilho por branch** (rainforest só com fluxo rainforest aberto na branch, senão protheus): abre o `O5` com o mtime fabricado. Medido na rodada 20 (`docs/rainforest/design/2026-11-28-zerar-issues-20.md`, Avaliado e descartado).
- **Julgar agente do plugin protheus só pelo trilho protheus** (Q2 B): o mtime fabricado continuaria abrindo o trilho num worktree novo, também no repositório só protheus.
- **Uma chamada de `git log -1` por arquivo:** custo linear no número de `.gates.json` (25 no repositório da #732) a cada despacho.

## Fora de escopo

- O `leve` gravar estado rainforest num repositório protheus (ponto 3 da #732). Com a D2 o estado a mais não muda mais a decisão de outras branches, porque o trilho protheus com trabalho recente abre nos dois trilhos.
- Recência de `docs/rainforest/estado/*.json`: o trilho rainforest decide por fluxo aberto na branch, não por data.
- Gravar à mão um `.gates.json` não rastreado libera o executor e a edição no repositório misto, como já liberava num repositório só protheus. É a regra da D1: não rastreado vale pelo mtime. O caso vale como a D2 vale para o commit feito de propósito: a portaria protege contra esquecimento, não contra quem a contorna. O revisor do fluxo apontou o achado `[baixa][design]` em 2026-11-30, e a sessão aceitou o resíduo sem o Luís. Está no PR em "Decidido sem você", para veto.

## Varredura

docs/rainforest/varredura/2026-11-28-zerar-issues-21.txt: só a #732 aberta no tema. A #728 e a #729 (fechadas pelo PR #733) deixaram a D1 de `portaria-publicacao`. A D2 desta rodada substitui a emenda da D1.3 dela, e as partes 1, 2 e 4 seguem. `deriva` em `hooks/lib/caminho-leve.cjs` tem 5 decisões intactas (`fluxo-pulado-bloqueio` D1, D6, D7, D10 e `portaria-publicacao` D1). A D10, "campo `branch` decide sem olhar o mtime", continua valendo.

## Em aberto

(nada)

## Pronto quando

- D1: em `hooks/testa-portaria-fluxo-pulado.cjs`, um `.gates.json` commitado há 2 dias e com o mtime de agora (o worktree novo) não abre (exit 2). Commitado há 1 h, abre (exit 0). Não rastreado e recente, abre. Não rastreado e com mtime de 2 dias, não abre.
- D2: o caso da #732 (trilho rainforest na raiz, branch `fix/...` sem fluxo, `.gates.json` de cliente commitado há 1 h sem `branch`) sai 0. O `O5` reescrito (commitado há 2 dias, mtime de agora, trilho rainforest) sai 2.
- D3: em `hooks/testa-aviso-fluxo.cjs`, a edição na sessão principal num repositório misto, numa branch sem fluxo rainforest e com `.gates.json` commitado há 1 h, passa, e com o `.gates.json` commitado há 2 dias é barrada.
- `node hooks/testa-portaria-fluxo-pulado.cjs`, `node hooks/testa-aviso-fluxo.cjs`, `node hooks/testa-aviso-fluxo-shell.cjs`, `node hooks/testa-bloqueio-fluxo.cjs` e `bash scripts/testa-estado-leve.sh` com 0 falhas.
