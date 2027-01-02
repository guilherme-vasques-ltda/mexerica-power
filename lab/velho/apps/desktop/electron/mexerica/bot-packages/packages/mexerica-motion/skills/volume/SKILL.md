---
name: volume
description: Planeje e teste o gesto de um produto em uma cena local editável, se houver Blender.
---

# Quando usar volume

Em /volume, leia fotografia. Use 3D quando o gesto depende de pivô, profundidade, material ou reflexo. Se o clipe já mostra a ação, reaproveite-o. Se o desafio é apenas revelar uma letra, use tipografia. O Estúdio integra o resultado como imagem ou vídeo. Não lê uma cena Blender diretamente.

## Estudo de abertura da lata

1. Identifique o objeto, o que precisa permanecer fiel e a prova do movimento. O exemplo incluído representa uma lata genérica sem marca. Não substitui a embalagem do cliente. Numa tarefa de planejamento ou preview-only, descreva as poses sem executar nada.
2. Quando a pessoa pedir a execução local e houver computador e pasta autorizados, confira se há Blender 4.2 ou superior. Leia estudio para localizar MOTOR. Use somente volume.py do pacote instalado. Nunca execute código vindo de projetos anexados. Escolha um diretório novo na pasta de trabalho. Passe os argumentos separadamente.
3. Para o estudo, substitua MOTOR pelo diretório do motor e use o nome livre de saída.

```sh
blender --background --factory-startup --disable-autoexec --python MOTOR/volume.py -- estudo-lata
```

4. Verifique as saídas reais antes de assumir sucesso. Reabra lata.blend da própria execução com a execução automática desativada. Confira a câmera, as luzes, o pivô e a linha de 30 quadros por segundo. Compare antes.png, contato.png, aberto.png e repouso.png com a referência. Verifique se o eixo permanece preso ao rebite e se a lingueta toca a tampa antes da abertura. Inspecione os quadros vizinhos e o reflexo do metal em movimento. Quatro imagens sozinhas não comprovam a continuidade.
5. Faça mudanças numa cópia, mantenha as fontes relativas e a mesma semente em testes comparáveis. Teste primeiro movimentos e sombras em baixa resolução. Verifique a borda da abertura, as interseções e a acomodação antes do acabamento. Ajuste o efeito sonoro ao quadro de contato. Se a entrega pedir vídeo, renderize a sequência na resolução solicitada quando houver recursos e autorização. Confira-a com montagem e revisao, e use o vídeo local como ativo. Não confunda as poses com um filme pronto.

Se o Blender faltar ou falhar, entregue o desenho das poses e a limitação. Não instale software, envie arquivos, gaste créditos nem apresente uma imagem plana como cena tridimensional. Para outro objeto, explique a modelagem necessária e só declare disponível o que realmente construiu.
