# Propostas da lente ICM no rainforest-mind: caminho quebrado, skills no teto e mapa na raiz

## Objetivo
Aplicar no próprio rainforest-mind as três propostas que a lente ICM (PR #784, 2.26.0) fez no primeiro caso. O Luís aprovou as três em 2026-12-06 com "faz todas acho valido". As medições de origem estão nas propostas e no teste do agente sem memória, abaixo.

## Medição de origem
- `node scripts/lente-icm.cjs --raiz .` em `b0750667`: `caminhos: 92 citados, 1 quebrados, 9 sem alvo no repo`. O único quebrado é `skills/modo-dev/SKILL.md:74 -> references/regra-10-runtime.md (existe em skills/rainforest-mind/references/regra-10-runtime.md)`.
- Tamanho, contra o teto de 16.384 bytes de `scripts/testa-teto-skills.sh`: `skills/setup/SKILL.md` tem 16.026 bytes e `skills/modo-dev/SKILL.md` tem 15.962. São as duas skills perto do teto que não têm `references/`.
- A seção `TAMANHO` não tem linha `L0`: a raiz não tem `CLAUDE.md` nem `AGENTS.md`.
- Teste do agente sem memória (D4c da lente). Um agente Explore com contexto cego respondeu 3 perguntas de "onde mora X", cada uma em 4 chamadas de ferramenta:
  - **Q1:** qual regra trata worktree, e que script confere a base. Para Q1 ele usou uma pista de fora do repo.
  - **Q2:** onde mora o estado de um fluxo, e quem o grava.
  - **Q3:** onde mora o vocabulário do livro de repos.

  O próprio agente apontou a falta de um índice na raiz. A régua da lente é de 2 leituras, e as três perguntas passaram dela.

## Decisões fechadas
- **D1 — Corrigir o caminho quebrado.** A citação `references/regra-10-runtime.md` do `modo-dev` passa a ser `skills/rainforest-mind/references/regra-10-runtime.md`. O conserto vale também onde o texto morar depois do D3. O exemplo em `skills/semear/references/lente-icm.md`, que cita `skills/modo-dev/SKILL.md:74` como caso medido, ganha a versão em que foi medido (2.26.0). Assim ele não aponta para uma linha que deixou de conter o defeito. Porquê: a skill manda ler um arquivo que não existe no caminho dado.

- **D2 — Trava: bateria que exige `0 quebrados`.** Uma bateria nova, `scripts/testa-lente-no-repo.sh`, roda `node scripts/lente-icm.cjs --raiz <raiz do repo>`. Ela sai com exit 1 se a linha `caminhos:` não disser `0 quebrados`, e com exit 1 se houver qualquer achado, `quebrado` ou `sem-alvo`, cuja origem seja o `AGENTS.md` da raiz (D4). Ela imprime as linhas `quebrado` que reprovou.
  - **Contra o que protege:** citação, num arquivo que a lente mede (L0 e L2: `CLAUDE.md` e `AGENTS.md` da raiz, todo `SKILL.md`, `CONTEXT.md` e `AGENTS.md`), para um arquivo que foi movido ou renomeado dentro do repo. Âncora com linha fora do arquivo também conta. Com o D3, os ponteiros do `SKILL.md` para `references/` ficam nessa camada: renomear uma reference quebra a bateria.
  - **Contra o que não protege:**
    - o texto que vai para `references/`, que a lente não mede;
    - citação `sem-alvo` fora do `AGENTS.md`;
    - âncora que ainda cabe no arquivo mas aponta para a linha errada;
    - conteúdo errado em caminho certo.
  - **Falso positivo:** nome comum, como `index.md`, num exemplo em prosa pode sair `quebrado` (está em "Limites" da lente). O remédio é tirar o exemplo de crase ou escrevê-lo com `<...>`, que a lente exclui. A bateria não ganha lista de exceções. Porquê: uma lista de exceções ensina a calar a trava, e trocar a forma do exemplo custa uma linha.
  - A tarefa do D1 vem antes ou junto: na base, a bateria sai vermelha com `1 quebrados`, e essa é a prova de que ela morde.

- **D3 — `setup` e `modo-dev` abaixo de 12.000 bytes, por divulgação progressiva.** Seções inteiras vão para `skills/<s>/references/`, sem reescrita. A única diferença permitida no texto movido é a linha do D1. O `SKILL.md` fica com um ponteiro por arquivo de reference: uma linha dizendo quando ler e o caminho.
  - **`modo-dev`:** "Despachar: a forma do briefing" (linhas 54–146, 6.582 bytes) e "Despachar: encadear vários" (147–162, 819 bytes) vão para `skills/modo-dev/references/despacho.md`. Fica em cerca de 8.800 bytes com o ponteiro.
  - **`setup`:** "Como andar cada passo" (34–46, 881 bytes) e "Fechar a entrevista" (101–125, 1.807 bytes) vão para `skills/setup/references/entrevista.md`. "Mudar uma parte" (126–144, 943 bytes), "A portaria de subagente…" (210–227, 1.126 bytes) e "O que este setup NÃO faz" (228–fim, 841 bytes) vão para `skills/setup/references/manutencao.md`. São 5.598 bytes. Com dois ponteiros, fica em cerca de 10.700 bytes. A margem fica abaixo de 12.000 mesmo que os ponteiros saiam maiores.
  - **Ficam no `SKILL.md`, por contrato de outro arquivo:**
    - no `setup`, "Ordem da entrevista", que `scripts/conferir-setup.cjs:139` exige, e "Chaves", cuja tabela o `conferir-setup.cjs` lê e onde estão as linhas que as exceções de `scripts/testa-exemplos-prescritos.cjs` amarram ao arquivo;
    - no `modo-dev`, "A escada", que `hooks/lib/escada.cjs` extrai, e a linha do `substituir.cjs`, que `scripts/testa-substituir.sh` exige.
  - Reference nova com mais de 100 linhas leva o bloco `<!-- indice -->`.
  - **Âncoras antigas:** citações de linha do `setup` e do `modo-dev` em designs, planos, mapas e CHANGELOG são registro histórico daquela versão e ficam como estão. Nenhum `SKILL.md` cita linha dessas duas skills.
  - Porquê: as duas estão a menos de 3% do teto. A próxima edição teria de aparar texto para caber, em vez de dividir.

- **D4 — `AGENTS.md` na raiz: mapa de ponteiros, sem regra.** O arquivo tem de 300 a 800 tokens pela lente (L0) e só ponteiros, cada um com o caminho de um arquivo que existe:
  - regras: `skills/rainforest-mind/SKILL.md` e `skills/rainforest-mind/references/regra-<n>.md`;
  - as skills do fluxo e onde mora cada estágio;
  - estado do fluxo: `docs/rainforest/estado/` e `scripts/estado.cjs`;
  - o livro de repos (`scripts/livro.cjs`, `scripts/conferir-livro-de-repos.cjs`);
  - as baterias e onde ficam os agentes.

  **Nenhuma frase de regra é copiada.** A doutrina do `scripts/ponte.cjs` é que regra duplicada à mão diverge calada, e o `AGENTS.md` aponta para o `ponte.cjs` como o jeito de levar as regras para outro agente. Medido em rascunho:
  - o `ponte.cjs --aplicar` preserva o texto escrito à mão e acrescenta o bloco gerado depois;
  - o `conferir-ponte.cjs` responde `RECUSADO — Arquivo não contém marcador de bloco gerado` (exit 2) para um arquivo só de ponteiros, mas nada no repo o roda contra a raiz (`git grep conferir-ponte -- hooks .github` não acha chamada).

  **Critério de antes e depois, na mesma unidade:** as mesmas 3 perguntas, com o mesmo briefing cego e sem pista de fora do repo, respondidas em até 3 chamadas de ferramenta cada. Antes foram 4, 4 e 4, com Q1 usando pista de fora. Um subagente Claude não carrega o `AGENTS.md` sozinho, então o caminho mínimo é listar a raiz, ler o `AGENTS.md` e ler o alvo: 3 chamadas. O agente Codex que trabalha neste repo carrega o `AGENTS.md` na abertura, e é ele quem mais ganha. Porquê: o fato existe, mas o caminho até ele custa o dobro da régua.

- **D5 — Versão 2.27.0 (MINOR).** A tabela do `CONTRIBUTING.md` põe "trava nova" e "a partição de uma elaboração em duas" na casa MINOR, e este lote tem as duas. O README e o CHANGELOG acompanham no mesmo commit da versão.

## Avaliado e descartado
- **Gerar o `AGENTS.md` pelo `ponte.cjs`:** o bloco gerado é o núcleo das regras, com cerca de 7.700 bytes medidos em rascunho, perto de 1.900 tokens. Passa do teto L0 do ICM e não responde "onde mora X". O ponte serve para levar as regras ao repo de outra pessoa, não para mapear este.
- **`CLAUDE.md` na raiz no lugar do `AGENTS.md`:** o Claude Code com o plugin já recebe o núcleo pelo hook, e um `CLAUDE.md` na raiz somaria contexto em toda sessão deste repo. O `AGENTS.md` alcança o Codex e o contribuidor sem pesar na sessão do Claude.
- **Aparar texto do `setup` e do `modo-dev` até caber:** é o defeito que a proposta 2 aponta. Mover sem reescrever preserva o que foi decidido em cada frase.
- **Lista de exceções na bateria do D2:** ver o D2.

## Perigo de merge
- **Porta:** mão dupla. O lote é texto movido, uma bateria e um arquivo na raiz, e um revert desfaz tudo.
- **Raio de impacto:**
  - quem carrega o `setup` ou o `modo-dev` passa a ler `references/` sob demanda;
  - o agente Codex deste repo passa a carregar o `AGENTS.md`;
  - citação nova quebrada em `SKILL.md` passa a reprovar o CI.

## Fora de escopo
- `revisar`, `plano` e `fechar`, também perto do teto, ficam para quando uma edição precisar de espaço. Já têm `references/` para onde crescer.
- Estender a lente para medir `references/` muda o contrato da lente (D4a do design dela), e não entra aqui.

## Varredura
`docs/rainforest/varredura/2026-12-06-lente-propostas.txt`. Não há Issue nem PR aberto sobre `modo-dev`, `regra-10-runtime`, `AGENTS.md` ou o teto das skills. Duas ideias plantadas tocam o texto que o D3 move: `checklist-de-nove-dimensoes-no-briefing-do-modo-dev` e `busca-previa-como-degrau-com-registro`. Mover não as resolve nem as atrapalha: quando forem colhidas, o alvo da primeira passa a ser `skills/modo-dev/references/despacho.md`, e a segunda continua na escada, que fica no `SKILL.md`.

## Em aberto
- Nada. As três propostas foram aprovadas juntas ("faz todas acho valido", 2026-12-06), e o que elas deixavam aberto foi medido aqui: a unidade do D4, o que fica no `SKILL.md` e a casa da versão.
