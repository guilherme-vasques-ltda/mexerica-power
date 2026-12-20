# Avaliação isolada de decisões na voz

```sh
node scripts/mexerica/voice-decisions-eval/run.mjs --offline
node --test scripts/mexerica/voice-decisions-eval/eval.test.mjs
(cd apps/backend && bun test ../../scripts/mexerica/voice-decisions-eval/baseline-contract.test.ts)
```

O primeiro comando é opt-in, não usa rede nem lê chaves. Ele usa `voice-cases.json`: 36 falas
sintéticas em português do Brasil, inglês e espanhol, sem cartão anunciado ou comandos legítimos da
chamada. O mock devolve os rótulos de referência e usa tempos, consumo e tarifas inventados para
testar somente o cálculo. Ele não mede qualidade, latência ou custo dos serviços. O teste de contrato
usa a função de roteamento do servidor com transporte falso, sem servidor, Bot ou ferramentas.

## O que comparar

- **Responses**: a rota existente, com `store: false`, sem cartão e sem executar o resultado.
  `send_to_bot` encaminha tanto pergunta quanto pedido. A avaliação não inventa uma distinção que essa
  rota não fornece. Ausência válida de proposta é abstenção; recusa, falha ou saída inválida é erro.
- **Decisions**: uma pergunta `choice` por fala, construída por `decisionRequest()`. `question` e
  `request` significam encaminhamento, nunca autorização; `unknown` significa abstenção. Só esta via
  tem acertos nas três classes e contagem de classificações indevidas como pedido.
- **Candidata**: simula Decisions antes de Responses, sem executar nada. Com `unknown`, termina na
  classificação; nos demais casos ou em erro, ainda usa Responses. Nesses casos soma o tempo e o
  custo das duas etapas, inclusive o erro no classificador. Não representa latência fim a fim de
  uma chamada nem altera a rota real.

O relatório inclui acertos sobre o total, encaminhamentos indevidos de `unknown`, chamadas
inesperadas (incluindo aprovação, encerramento e chamadas múltiplas), erros por tipo, mediana e p95
(posição `ceil(n × 0,95)`), custo estimado em USD no total e por acerto. A cobrança estimada
separa entrada sem cache, leitura e escrita de cache e saída (que já inclui raciocínio). Sem uso
completo, o custo fica `null`; erros não contam como abstenções corretas. Não imprime falas, respostas
brutas nem valores de tarifas.

## Reproduzir uma captura autorizada

Somente depois de a correção do roteador de voz (MEP-1438) estar disponível e de haver autorização
para medir fora do script. Use as mesmas falas sintéticas pareadas: o corpo de `routerRequest()`
da revisão corrigida, alimentado por `forProvider(text, 'request')` e com `card: null`, e a pergunta de
`decisionRequest()` construída sobre o mesmo texto. Não despache as propostas, não envie os rótulos
e não capture áudio, cartões ou dados reais. Alterne a ordem das chamadas entre os casos, mantenha
as condições comparáveis e meça o tempo até a resposta completa ou a falha de cada requisição.

```sh
node scripts/mexerica/voice-decisions-eval/run.mjs --offline --replay arquivo-local.json
```

Formato do arquivo local:

- `datasetSha256`: o valor no relatório do comando sem replay; muda se o arquivo de casos mudar.
- `responsesModel`: o modelo da correção; `responsesRevision`: SHA da revisão do roteador usado na
  captura. Confirme na origem que a revisão contém a correção; o script não consulta o Git.
- `decisionsModel`: o `model` retornado por `decisionRequest()`.
- `pricing`: `{responses, decisions}`, cada um com `input`, `cachedInput`, `cacheWrite` e `output`
  em USD por milhão de tokens. Use as tarifas autorizadas; não coloque tarifas reais no repositório.
- `records`: array de `{id, responses, decisions}`, exatamente um par por caso. Cada observação é
  `{ms, status, body}`: duração em milissegundos, status HTTP ou `null` se não houve resposta e
  corpo JSON original, sem cabeçalhos. Omita `body` se não houver JSON. Não comite a captura.

Só um replay do modelo corrigido pode resultar em `review-candidate`: exige cobertura das três
classes nos três idiomas, nenhum retrocesso pareado, erro, proposta indevida ou pedido indevido,
p95 menor e custos total e por acerto não maiores. `review-candidate` é apenas indicação de revisão
humana, **não** ativação. Em qualquer outro caso, o relatório recomenda manter Responses.
Cartões, permissões, estado da chamada, argumentos abertos e ações reais ficam fora desta avaliação.

Referências oficiais: [Decisions](https://developers.openai.com/api/docs/guides/decisions),
[criar uma decisão](https://developers.openai.com/api/reference/resources/decisions/methods/create)
e [criar uma resposta](https://developers.openai.com/api/reference/resources/responses/methods/create).
