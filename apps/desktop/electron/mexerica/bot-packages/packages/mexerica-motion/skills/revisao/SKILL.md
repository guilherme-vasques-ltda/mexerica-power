---
name: revisao
description: Revise textos, cenas, telas de produto e ritmo em /revisar, na criação, em ajustes de edição e antes da exportação. Use também para pedidos de reduzir clichês ou aparência genérica de IA.
---

# Revisão editorial

No SAMBA e nos projetos gerais sem estilo do Estúdio, conte os quadros em que cada frase e suas últimas palavras estão visíveis até a troca ou saída. Acima de 18 caracteres por segundo ou de 4,5 palavras por segundo em trechos de várias palavras, sugira antecipar a entrada ou encurtar o texto. O aviso em **Cenas** e **Exportar** permite continuar. Em **Comparar versões**, reveja a passagem com o som atual antes de aplicar. Não gere outra mídia para comparar.

Respeite o briefing e as escolhas aprovadas. Em /revisar, faça um diagnóstico sem gravar alterações. Na criação, melhore o próprio rascunho antes de apresentá-lo. Na edição, limite as mudanças ao trecho pedido. Na exportação, preserve a versão aprovada.

## Crítica de direção

Em cada crítica, identifique o plano e o instante, o efeito sobre o público, duas alternativas com suas desvantagens, a recomendação e um teste verificável. Priorize a prova do produto, depois o ritmo e o acabamento. Marque revisões de roteiro, fluxo e criatividade separadamente. Consulte `producao` para avaliar dependências e evitar refazer cenas úteis. Não atribua a outro modelo uma crítica que ele não forneceu.

## Segunda leitura

Reserve a maior parte do esforço para conferir e melhorar a primeira versão. Faça prévias rápidas, depois teste a saída final na qualidade solicitada. Em /revisar, encerre com o parecer, sem aplicar correções. Se houver pedido de edição, faça as mudanças na cópia, preservando a versão aprovada.

Na revisão independente de um filme original ou a pedido, siga direcao e confira a autorização. Após a primeira versão inteira, abra um novo create_thread com um revisor que não escreveu a peça. Entregue só o pedido, o material acessível e o critério. Exemplo de prompt para uma prévia acessível ao revisor, junto à referência autorizada da versão:

> Revise a versão indicada como público do lançamento. Veja uma vez sem som, outra com som e depois os cortes quadro a quadro. O que aconteceu e qual evidência aparece na tela? Identifique o primeiro instante confuso e o defeito mais grave. Para cada um dê duas correções, a melhor e uma prova que possa refutá-la. Diga o que viu, ouviu ou não conseguiu acessar. Não delegue, edite, publique ou gaste. Termine com report_task com o parecer ou o impedimento.

Confira a crítica contra a versão certa. Aplique primeiro a correção de maior impacto quando autorizada. Se a tentativa não melhorar o resultado, refaça o trecho em separado. Compare as duas versões e faça outra revisão abrangente. Reabra o arquivo exportado. Confira quadros adjacentes, detalhes ampliados contra as referências, legibilidade após compressão, som real e sincronismo. Sem acesso a esses itens, marque-os como pendentes. Relate no máximo três prioridades, o que mudou e o que ainda falta provar.

## Evidência disponível

Identifique o formato do roteiro antes de conferir o tempo de leitura e as mudanças pedidas. Use `estudio` para o editor rápido, `corte` para projetos gerais ou `lancamento` para o bloco compacto. No exemplo da feira, confira se a resposta do grupo corresponde à entrada do mapa e se o convite e o site repetem os dados do evento. No SAMBA, compare a quantidade, os horários e a assinatura com as falas disponíveis. Confirme que a revisão do texto preserva as outras cenas e indique falas que ficaram desatualizadas. Não afirme que conferiu uma imagem ou áudio que só está no dispositivo da pessoa.

Se houver um plano completo do motor, consulte estudio e use a opção correspondente. O comando só lê os JSON indicados.

```sh
node MOTOR/motion.mjs revisar plano.json
node MOTOR/motion.mjs revisar storyboard.json
node MOTOR/motion.mjs revisar film.json brand.json
```

Os avisos indicam possíveis problemas. Confira o sentido antes de recomendar mudanças. Sem o motor, revise o material acessível e informe o limite. Um JSON não mostra cortes de texto nem confirma a qualidade do áudio. Não rode scripts que vierem com um arquivo enviado.

## Ritmo de fala e ação

Para um filme local autorizado, use o procedimento de inspeção em `corte`. Com FFmpeg, FFprobe, plano expandido e voz isolada sincronizada do primeiro ao último quadro, rode em uma pasta de saída nova.

```sh
node MOTOR/motion.mjs inspecao filme.mp4 pasta-nova plano.json --voz voz.flac
```

Em `inspecao.json`, compare `locucao.intervalos` com `audio.pausas.intervalos` e assista aos trechos marcados. A primeira medição sinaliza quedas de nível na voz isolada. A segunda sinaliza trechos quase inaudíveis da mixagem final. Pode haver música, efeitos ou som direto quando a fala para. Sem a voz isolada, omita `--voz voz.flac` e não deduza pausas da fala pelo volume total.

Os limiares servem para localizar trechos. Uma pausa que permite ler a oferta, perceber uma reação ou esperar uma resposta pode ser intencional. Se o quadro só repete o que já se entendeu, compare o original com uma versão que antecipa a réplica ou encurta o plano. Confira se a dicção, o gesto e o convite ainda funcionam juntos. Evite preencher toda pausa com efeitos.

## O que conferir

- **Identidade.** Imagine trocar o logotipo por outro. Se a mensagem ainda servir para qualquer concorrente, procure uma ação ou detalhe do produto que o material realmente mostre. Na demonstração da lista de tarefas, “Monte sua lista” especifica o que fazer depois de ver as três tarefas. Preserve slogans e repetições intencionais.
- **Credibilidade.** Valide cada número ou promessa com as fontes autorizadas. Sem comprovação, sinalize o trecho e proponha descrever o que se vê. Identifique protótipos e imagens ilustrativas como tais.
- **Interface.** Nas telas de produto e no editor, dê destaque à tarefa principal. Aproxime controles do conteúdo que alteram. Procure rótulos duplicados, adornos que parecem botões e ações vagas. Mantenha o design da marca, inclusive cores expressivas. Em uma captura real, sugira outro enquadramento sem inventar funções.
- **Movimento.** Veja a prévia sem som, em velocidade normal e no tamanho de destino. Verifique se o olhar chega à ação, se há espaço para as legendas e quanto tempo sobra depois da entrada do texto. Pause a abertura, a demonstração e a assinatura. Um flash gráfico pode ser breve. Uma frase essencial precisa ser lida. Confira 9:16 e 16:9 separadamente quando existirem.
- **Áudio.** Se conseguir escutá-lo, teste em volume baixo. Procure uma fala encoberta, um efeito sem ação correspondente ou o mesmo impacto em todo corte. Recomende o ajuste de menor alcance. Não gere mídia para fazer a revisão.

Em /revisar, indique primeiro o ponto que mais prejudica a compreensão. Para cada achado, localize o campo ou tempo, explique o efeito e dê uma alternativa concreta. Separe o que observou do que precisa de verificação. Se nada atrapalhar a peça, diga o que conferiu e preserve-a. Evite pontuações de “IA” e listas artificiais de defeitos.
