# Ensaio de miniaturas das conversas no Desktop

No chat, confira um anexo com várias fotos e uma resposta que cite uma imagem. A cópia menor só aparece quando o Desktop consegue prepará-la dentro do tempo de espera. A ampliação, a cópia e o download usam a imagem original. O piloto não muda a navegação no iOS, no Android, na extensão ou na linha de comando.

## Como conferir

1. Inicie o Desktop com `MEXERICA_CHAT_IMAGE_PREVIEWS=1` para testar. Abra uma conversa de teste com vinte imagens. Desligue a opção e reinicie para comparar com o comportamento atual.
2. Compare o tempo até a primeira imagem, a memória do processo principal e a memória de renderização. Reabra em menos de dois minutos e confira se o menor volume de transferências compensa o trabalho da primeira abertura. Tente também em um computador ocupado e com uma rede lenta.
3. Abra e baixe uma imagem. Confira a resolução original e use uma imagem com texto fino, uma imagem transparente e uma animada. Confira se falhar a miniatura deixa o original disponível.
4. Repita com o arquivo removido, o grupo expirado e o acesso retirado. A cópia é reutilizada apenas depois de nova autorização sobre o grupo e de confirmação de que o arquivo ainda está legível.

## Medição reproduzível sem acessar serviços

Com as dependências do Desktop instaladas, execute na raiz `node apps/desktop/scripts/measure-chat-image-previews.ts`. O ensaio usa vinte capturas PNG do repositório, a preparação real e uma leitura simulada, sem baixar nada da internet. A linha da primeira abertura informa o que foi lido para tentar as miniaturas. A linha da reabertura distingue as leituras completas das conferências de um byte. A coluna de memória é estimada pelos pixels das imagens exibidas, sem medir o consumo real do aplicativo.

A primeira abertura ainda precisa ler o original para gerar uma cópia. Quando a prévia demora, o Desktop mantém a apresentação atual. Esta experiência deve provar que a memória e a segunda abertura melhoram sem atrasar a primeira antes de virar padrão.

Na estação Linux compartilhada, uma execução preparou 2 de 20 miniaturas até o prazo de 1,5 s. O total estimado de transferência subiu de 2,32 MB para 2,59 MB na primeira abertura e caiu para 2,16 MB na reabertura. Os pixels exibidos passaram de 184 MB estimados para 165 MB. Em tentativas com carga maior, nenhuma miniatura ficou pronta a tempo. A medição não sustenta ligar o piloto por padrão.
