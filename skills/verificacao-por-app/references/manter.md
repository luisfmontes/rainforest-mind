# Modo manter

O mapa de funcionalidades envelhece quando o app muda. Esta passada confere se
ele ainda é verdade. A unidade é a funcionalidade, não cada frase.

## Resultado

Termine em um dos três e diga qual:

- **limpo**: toda funcionalidade foi lida no fonte e dirigida no app, e nada
  precisou mudar. Sem branch e sem PR.
- **mudou**: um PR só, com as correções provadas.
- **bloqueado**: faltou cobrir alguma coisa, ou a correção não pôde ser provada.
  Diga o que travou. Cobertura parcial nunca sai como `limpo`.

## Limite

Só a pasta da skill de verificação muda, e a configuração do lint se ela não
aceitar um script da pasta. Código do app não se toca nesta passada.

## Passada

1. **Ache o alvo.** `conferir-skill-de-app.cjs detectar`. Mais de uma: pergunte
   qual. Nenhuma: o modo é `criar`.
2. **Confira a forma.** `conferir-skill-de-app.cjs conferir --pasta <pasta>`
   acusa índice que não bate, seção vazia e marcador por preencher. Corrija.
3. **Leia o fonte, uma funcionalidade por vez.** Para cada arquivo do mapa: o que
   o código faz hoje, onde começa, o que no texto parece velho (com
   `arquivo:linha`) e um roteiro curto para conferir no app. São leituras
   independentes: com mais de três funcionalidades, um agente só de leitura para
   cada, em paralelo (regra 10). Nenhum deles dirige o app nem edita.
4. **Procure o que falta no mapa.** `git log` das rotas e telas desde a última
   mudança da skill. Funcionalidade só está faltando quando há um caminho no
   fonte que o usuário alcança.
5. **Dirija todas no app**, mesmo as que pareceram certas no fonte. Quem dirige é
   uma sessão só, em série, pelo que a própria skill manda em `Subir`. Três
   cuidados valem a passada inteira:
   - `Conferir` antes da primeira jornada e de novo depois de qualquer falha.
     Tela travada com processo saudável não aparece ali: volte a um estado
     conhecido ou suba de novo.
   - A prova já guardada sobrevive a toda limpeza. Confira no disco.
   - O que uma tentativa abriu não fica para a seguinte. Isso inclui a aba do
     navegador: a sessão da instância anterior foi assinada com outra chave e
     enche o log de erro que não é do app.
6. **Classifique cada diferença:**

   | O que aconteceu | O que é | O que fazer |
   |---|---|---|
   | O app funciona, o texto descreve outra coisa | texto velho | corrigir o texto |
   | O app funciona, o roteiro não consegue dirigir | falha do roteiro | corrigir e dirigir de novo |
   | O app faz errado | defeito do app | relatar ao usuário; fora deste PR |
   | Não deu para chegar | falta um pré-requisito | nomear o que falta e a tentativa; se a skill não o citava, é texto velho |

   Defeito do app nunca vira texto novo no mapa. Na dúvida entre texto velho e
   defeito, o commit que mudou o comportamento decide: mudança pedida é texto
   velho.
7. **Limpe** depois da última jornada, incluindo as que provaram correção.
8. **Entregue.** `mudou`: rode o conferidor, releia cada arquivo mudado e abra um
   PR. `limpo` ou `bloqueado`: relate a cobertura, funcionalidade por
   funcionalidade.
