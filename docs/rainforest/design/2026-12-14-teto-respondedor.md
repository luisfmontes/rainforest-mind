# Teto de despachos não conta o respondedor da vigia do WhatsApp (#805)

## Objetivo

O `hooks/gate-teto-despachos.cjs` deixa de contar o despacho do agente `whatsapp-respondedor`. A vigia `--auto` dispara um desses a cada rajada do contato, e numa sessão aberta no worktree de um fluxo longo isso consome o teto do fluxo com despacho que não trabalha no plano. Em 14/12/2026 (STEC-272) o teto negou um respondedor e a mensagem do PO ficou sem resposta até o `liberar-teto` à mão.

Brainstorm conduzido em modo autônomo: o Luís mandou resolver a #805 no automático. Toda decisão abaixo é **decidida pela sessão** e fica marcada no PR para veto.

## Decisões fechadas

- **D1 — A isenção casa só os dois nomes exatos `whatsapp-respondedor` e `whatsapp:whatsapp-respondedor`** — um `Set` com os dois, comparado ao `tool_input.subagent_type` bruto, sem normalizar prefixo. Porquê: são as duas formas que a #805 pede. O agente está instalado em `~/.claude/agents/whatsapp-respondedor.md` (nome sem prefixo), e a forma prefixada cobre o agente vindo do plugin whatsapp. Normalizar com `split(":").pop()`, como o `normalizarNomeAgente` da portaria faz, deixaria `qualquer:whatsapp-respondedor` passar. O precedente é o `agenteDoFluxoRainforest` (portaria-protheus D2), com casamento exato e caso negativo de outro prefixo. (Decidido pela sessão.)
- **D2 — A isenção sai com exit 0 logo depois da checagem de `tool_name`, antes de resolver o fluxo, ler o teto ou tocar o contador** — nada é lido nem gravado para esse despacho. Porquê: "fora da contagem" quer dizer que o respondedor não consome nem depende do orçamento do fluxo. O fail-closed da D12 do flaky-teto (contador ou teto ilegível nega) protege o orçamento, e o respondedor não gasta dele. Então contador corrompido também não deve deixar o contato sem resposta. (Decidido pela sessão.)
- **D3 — Vale para qualquer origem do despacho, janela (sem `agent_id`) ou subagente** — porquê: o `vigiar.md` despacha da janela, mas um respondedor despachado por subagente também não trabalha no plano. A trava dele é a própria (`gate_respondedor`, hook no frontmatter do agente), não o teto. Separar por origem seria uma regra a mais sem caso que a peça. (Decidido pela sessão.)
- **D4 — Emenda a D10 do `2026-10-10-flaky-teto` ("todo despacho de qualquer tipo") e não reabre a D15** — a D10 passa a ter uma exceção nomeada no código. A D15 (sem liga/desliga, sem variável de escape) segue de pé: a isenção é escopo fixo por tipo de agente, que nenhuma chave nem variável estende. Limite aceito: o nome é declarado por quem despacha, e o hook não confere que o agente instalado é de fato o respondedor. Um agente qualquer salvo com esse nome escaparia do teto. Porquê aceitar: escapar exige criar um arquivo de agente com esse nome, um ato deliberado que nenhum fluxo faz por acaso. Conferir o arquivo do agente acoplaria o hook às várias fontes de onde o harness resolve agentes (usuário, projeto, plugin), sem caso medido. (Decidido pela sessão.)
- **D5 — A bateria `hooks/testa-gate-teto-despachos.cjs` ganha uma seção do respondedor, com casos positivos, negativos e duas mutações** — positivos: com o contador no teto, `whatsapp-respondedor` e `whatsapp:whatsapp-respondedor` saem 0 e o contador não muda; abaixo do teto, o contador não incrementa; com contador corrompido, o respondedor sai 0 e o arquivo fica intacto. Negativos (continuam contando e negando no teto): `outro:whatsapp-respondedor`, `whatsapp-respondedor-x` e `rainforest-mind:executor`. O payload troca `tool_input` inteiro (`{...p.tool_input, subagent_type}`), porque o `Object.assign` do `payload()` é raso. Mutações: desligar a isenção deixa os positivos vermelhos (catraca do plano), e alargar o casamento para `endsWith("whatsapp-respondedor")` deixa os negativos vermelhos (conferida à parte). Porquê: só a primeira mutação não provaria que os negativos mordem. (Decidido pela sessão.)
- **D6 — Versão MINOR 2.31.0, com README, CHANGELOG e o cabeçalho do hook atualizados** — porquê: a linha do `gate-teto-despachos.cjs` no README dizia que todo despacho do fluxo conta, e o contrato muda de forma. Pela tabela do CONTRIBUTING, mudança de contrato é MINOR. O cabeçalho do hook (`conta todo despacho do fluxo ativo`) ganha a exceção. (Decidido pela sessão.)

## Avaliado e descartado

- **Retomar o mesmo respondedor por `SendMessage` (o contorno da #805):** descartado como solução. Não passa pelo hook, mas o contexto do agente cresce a cada rajada, e a vigia roda por horas.
- **Lista de agentes isentos numa chave de config:** descartada. Seria uma porta que o usuário abre por configuração, o liga/desliga que a D15 do flaky-teto proíbe, porque toggle desarma para sempre.
- **Isentar todo agente sem ferramenta de escrita (ler `tools:` do frontmatter):** descartado. O orçamento do fluxo inclui leitura (D10 do flaky-teto mediu assim), e um `Explore` do fluxo é trabalho do plano. O que separa o respondedor é não trabalhar no fluxo, não ser só de leitura.

## Fora de escopo

- **Mudar o `vigiar.md` do whatsapp-mcp:** o despacho por rajada é o desenho dele, e o repo é outro.
- **Outros agentes que não trabalham no plano** (por exemplo, um `claude-code-guide` de dúvida avulsa): continuam contando. Nenhum caso medido pediu isenção para eles, e cada isenção nova vira decisão própria.
- **A portaria (`hooks/portaria.cjs`):** hook separado, sem mudança. O respondedor segue passando por ela como hoje.

## Varredura

docs/rainforest/varredura/2026-12-14-teto-respondedor.txt — nenhuma Issue, PR, branch ou ideia anterior sobre o respondedor no teto. Do teto, achou a #612 (teto proporcional, fechada) e os PRs #499 e #676. O `deriva` de `hooks/gate-teto-despachos.cjs` lista D5, D9–D13 e D15–D17 do `2026-10-10-flaky-teto`, todas intactas. Este design as herda e emenda só a D10 (D4 acima).

## Em aberto

- (vazio)
