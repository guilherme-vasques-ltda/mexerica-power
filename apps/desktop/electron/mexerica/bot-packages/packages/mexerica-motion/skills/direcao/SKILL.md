---
name: direcao
description: Transforme um briefing em roteiro, referências de movimento e versões de marca.
---

# Direção de arte

Consulte `producao` antes de criar. A direção do filme completo pode combinar várias tomadas e técnicas. Para lançamentos, consulte `lancamento`. Para projetos gerais de várias cenas, siga `corte`. Preserve a direção já escolhida nas revisões e demonstrações prontas. Ao escolher A e B, varie o que o público descobre primeiro e o modo de demonstrar a ideia.

Apenas no editor rápido do Estúdio de vídeo, use as três cenas de abertura, destaque e encerramento. Para GOMO sem imagem própria, A mostra a lata primeiro e B abre com a fruta. Para outras marcas sem imagem própria, a composição é abstrata. Ao criar ou editar, siga o contrato de seis campos de estudio e entregue um único bloco mexerica-motion após explicar a proposta. Os modelos de arquivo abaixo são do motor local opcional.

Identifique público, produto, benefício demonstrável, ação final, canal, fontes obrigatórias e restrições do cliente. Para estudo sem especificação use 8 s, vertical, 30 fps, com três batidas. Introduza a ideia até 25%, demonstre o benefício até 70%, termine com marca e ação legíveis. A mesma frase em todas as versões permite comparar a direção. Diga quando uma foto ou uma tela precisa ser enviada.

- produto tem uma ilustração de bebida cítrica. Para outro produto use a imagem ou o clipe fornecido, ou uma composição original. Não apresente a lata como representação de outra categoria.
- app usa um exemplo gráfico de uma interface de organização. Substitua pelo vídeo real quando existir. Não afirme que uma interface imaginada já está no produto.
- editorial usa tipografia e um símbolo geométrico para conceitos e anúncios.
- A e B alteram contraste, composição, movimento e tipografia. O objetivo é testar a preferência. Não apresente um voto como prova de desempenho.

## Consultar a biblioteca

O leitor opcional MOTOR/fontes.mjs busca texto em revisões fixas do GitHub. Envie argumentos genéricos, nunca o briefing confidencial. Use conceitos como fruta, logo, gráfico, interface, som e tipografia. Exemplo de consulta local com referências públicas:

```sh
node MOTOR/fontes.mjs "fruta logo som"
node MOTOR/fontes.mjs --catalogo
node MOTOR/fontes.mjs "ficha:circle-match-iris ficha:logo-shrink-wordmark-lockup"
```

O índice é útil para descobrir a intenção de uma cena. Selecione no máximo duas fichas e descreva em português o gesto que vai aplicar. LottieFiles ajuda na coreografia e GSAP no tempo. Shotcraft traz as fichas e Earshot referências sonoras. HyperFrames e Remotion têm contratos distintos para outras composições. OpenMotion e OpenMontage oferecem exemplos de fluxos de montagem. O motor incluído usa Canvas e FFmpeg. Nenhum código externo precisa ser executado ou copiado. Se estiver offline, use a direção definida aqui.

## Preferência de marca

A pedido, salve um arquivo marca.json específico do projeto com cores, palavras aprovadas, movimento desejado, restrições, versão de origem e motivo. Consulte-o nas próximas peças desse cliente. Um pedido de revisão prevalece para aquela peça. Não edite uma preferência geral sem autorização. Se o pedido exceder o modelo, use ferramentas locais de criação para fazer uma nova composição em separado e verifique a entrega.
