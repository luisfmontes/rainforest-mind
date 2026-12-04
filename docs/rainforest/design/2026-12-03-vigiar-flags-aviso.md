# vigiar: repassar --com-aviso e --sem-aviso ao vigiar.md do whatsapp-mcp

## Objetivo
O `commands/vigiar.md` do whatsapp-mcp ganhou `--com-aviso` e `--sem-aviso` em luisfmontes/whatsapp-mcp#61. As flags escolhem o rodapé da resposta automática e vencem a conta (regra 1a do message-standards, luisfmontes/message-standards#6). A skill `vigiar` deste plugin repassa ao `vigiar.md` só o contato, o `--auto` e o `--chamado` (`skills/vigiar/SKILL.md:39-42`). Achado `[media]` da revisão do whatsapp-mcp#61: em `/vigiar Fulano --auto --com-aviso` para um cliente no WhatsApp pessoal, a flag se perde na primeira armação, e o rodapé sai sem o aviso.

## Decisões fechadas
- **D1 — A skill `vigiar` repassa `--com-aviso` e `--sem-aviso` como repassa o `--chamado`.** Elas entram na frase do passo 3 que lista os argumentos do usuário, e o `argument-hint` do `commands/vigiar.md` passa a mostrar `--chamado` e as duas flags. O fluxo continua morando no whatsapp-mcp, e a skill só repassa. Porquê: argumento que a porta de entrada não cita não chega ao `vigiar.md`, e o resultado cai no lado errado do risco. atende: `obs-rodape-auto-sem-revisao`.

## Avaliado e descartado
- **Copiar a regra do rodapé para a skill.** A skill diz "Não reescreva o fluxo aqui: duas cópias divergem". O rodapé mora no `vigiar.md` e na regra 1a.

## Fora de escopo
- O resto da skill `vigiar` e o `vigiar-checar.cjs`, que não leem as flags.

## Varredura
docs/rainforest/varredura/2026-12-03-vigiar-flags-aviso.txt — nenhuma Issue ou PR aberto com "vigiar", "rodapé" ou "aviso".

## Em aberto
nada
