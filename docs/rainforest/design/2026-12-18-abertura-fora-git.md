# Design: abertura fora de repo git e aviso de revisão só para quem mantém

Fluxo `2026-12-18-abertura-fora-git`. Itens 1 e 3 da #793. O item 2 é uma decisão do Luís e fica fora deste fluxo. A data da revisão, pedida no fim da Issue, já foi atualizada pela revisão de 2026-12-03 (`skills/rainforest-mind/SKILL.md:26`).

## Objetivo

1. **Item 1.** Numa sessão aberta fora de repo git, a abertura deixa de injetar a regra 11 inteira. A regra existe para isolar a edição de um repositório, e ali o cwd não é um. Hoje o modo mod injeta o núcleo e mais a elaboração inteira, com 11 KB só da regra 11 (`references/regra-11.md`), e o bloco de dependências ainda repete o aviso da #565.
2. **Item 3.** O aviso "a skill não é revisada há N dias" sai só quando a sessão está no repositório do próprio plugin. Quem só instalou o plugin não tem como revisar a skill, porque ela mora no cache e a atualização seguinte apaga qualquer edição.

## Decisões fechadas

### Decidido sem você (modo autônomo)

- **D1 — Fora de repo git, a regra 11 vira uma linha, e a regra 10 fica inteira.** Na abertura, o bloco da regra 11 dá lugar a esta linha: `**11. Worktree (cwd fora de repo git).** Vale quando a tarefa editar um repositório: aí, worktree e hash conferido como em references/regra-11.md.` No destino mod, a elaboração inteira da 11 também sai.
  - **Por que não desligar a 10:** a regra 10 trata do custo e da portaria dos agentes, e isso continua valendo fora de git. Agente de leitura despacha normalmente. A #793 sugeria desligar as duas.
  - **Por que a 11 não some:** uma sessão aberta numa pasta-mãe, como `C:\Projetos`, pode editar um repo filho. Nesse caso a #565 manda criar o worktree e passar a linha `Worktree:` no briefing, e a regra precisa continuar acessível.
- **D2 — A linha da #565 no bloco de dependências continua.** Ela é a única que diz o que fazer, e o teste da #565 (`hooks/testa-contexto-sessao.sh:1468`) a fixa.
- **D3 — "Fora de repo git" é medido uma vez só,** pela mesma `dentroDeRepoGit` de `hooks/foco-session-start.cjs`. Git ausente ou estouro de tempo contam como "dentro", como hoje: o hook não anuncia o que não mediu.
- **D4 — "Repositório do plugin" é medido pelo manifesto.** Vale o diretório do projeto, ou um ancestral dele, que tenha `.claude-plugin/plugin.json` com `"name": "rainforest-mind"`. Um worktree deste repo também conta, porque traz o mesmo arquivo.
  - **Por que não uma chave de mantenedor:** seria mais uma chave de config para uma pessoa só. A sugestão da #793 trazia as duas saídas, e o manifesto não exige configuração.
- **D5 — O teste do aviso vencido lê a data da skill instalada, como hoje.** Só a condição de mostrar o aviso muda.
- **D6 — Versão MINOR, 2.35.0,** porque a abertura muda de comportamento.

## Avaliado e descartado

- **Desligar as regras 10 e 11 juntas (sugestão da #793):** descartado pela D1.
- **Chave `mantenedor` na config:** descartado pela D4.

## Fora de escopo

- **Item 2 da #793**, a precedência do formato do CLAUDE.md sobre as regras 1 e 16. É uma decisão do Luís e sobe como `Q`.
- **#796** (colheita "coberta pelo texto"): fluxo próprio, depois deste.

## Varredura

`docs/rainforest/varredura/2026-12-18-abertura-fora-git.txt`, com os termos `fora de repo git`, `revisão bimestral`, `aviso de revisão`, `565` e `793`.
- Achou a #565, fechada pelo PR #574, que criou a linha de dependências mantida pela D2.
- Achou a revisão de 2026-12-03 (PRs #763 e #764), que datou a skill.
- Nenhum PR ou branch aberto mexe nessas duas peças.

## Em aberto

Nada.

## Pronto quando

- Com o `CLAUDE_PROJECT_DIR` fora de repo git, a abertura não traz o núcleo da regra 11, e sim a linha da D1. No destino mod, ela também não traz a elaboração inteira da 11. A regra 10 continua.
- Dentro de repo, a abertura sai igual à de hoje.
- Com a skill vencida há mais de 60 dias, o aviso sai num projeto cujo manifesto é o do `rainforest-mind` e não sai num repo qualquer.
