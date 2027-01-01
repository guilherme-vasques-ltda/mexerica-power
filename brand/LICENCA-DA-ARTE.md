# Regra de uso da arte da Mexerica

Este arquivo diz o que quem baixa este repositório pode e não pode fazer com as imagens da pasta `brand/`.

A licença Apache-2.0 do repositório cobre o **código**. Para as imagens desta pasta valem as duas regras abaixo, uma para cada grupo.

Este texto registra a decisão do dono em linguagem simples. Nenhum advogado o leu, e ele não é parecer jurídico.

## Regra A: Apache-2.0 (reuso livre, com os avisos da licença)

A origem declara Apache-2.0 para este grupo, e a declaração foi mantida.

| Grupo | Caminho | Arquivos |
| --- | --- | ---: |
| Mexeriquinhas (pelúcia 3D) | `brand/assets/mexeriquinhas/` | 595 |

São 22 conjuntos de personagem (15 bases, Berga, 5 diretores e a base neutra). Cada um tem 9 quadros em WebP transparente, em 64, 128 e 256 px: livre (2), piscar, trabalhando (2), precisa de resposta, dormindo (2) e erro. A base neutra traz também a imagem de referência em PNG.

## Regra B: direitos reservados, uso só dentro da Mexerica

A Mexerica reserva os direitos que tiver sobre as imagens deste grupo e **não concede licença de reuso fora da Mexerica**.

- **Permitido:** ver, compilar e rodar o app com essas imagens, dentro da Mexerica como distribuída.
- **Não permitido:** reusar, republicar ou incluir essas imagens em outros produtos.

O nome Mexerica, a logo, o mascote, o símbolo e o ícone do app são tratados como marca reservada.

A permissão pode ser ampliada depois, sem voltar atrás; o contrário não vale.

Este texto não afirma quem é o titular de direito autoral de cada imagem.

Grupo coberto pela regra B:

| Grupo | Caminho | Arquivos |
| --- | --- | ---: |
| Logo, mascote, símbolo, ícone do app e versões para web e redes | `brand/assets/logo/` | 116 |

Inclui 115 arquivos de imagem (90 do pacote base da logo, 20 ícones opcionais em `05-icone-app/opcoes/` e 5 banners/prévias para o repositório em `06-web-e-redes/`) mais o guia `LEIA-ME.txt`, totalizando 116 entradas em `brand/ARTE-HASHES.tsv` (`05-icone-app/macos/AppIcon.icon/icon.json` é metadado do Xcode). Os textos que descrevem os arquivos dentro dessa pasta (`LEIA-ME.txt`) seguem a mesma regra; eles vêm do pacote de origem e citam pastas que não foram copiadas para cá, como `pdf/` e `png-grande-2400px/`.

## Arte das boas-vindas do iPhone (cena de feltro)

Esta arte **não** está em `brand/`: ela vive dentro do app, em `apps/ios/nuphos-ios/Assets.xcassets/`, e é registrada aqui para ficar junto das outras regras de arte.

| Item | Detalhe |
| --- | --- |
| O que é | A cena de boas-vindas em feltro 3D (céu, pomar, colunas, mesa e seis Mexeriquinhas sentadas), em versão clara e escura |
| Arquivos | 13 conjuntos de imagem: `OnboardingSharedWork`, `LongTableSky`, `LongTableSea`, `LongTableFace`, `RingStone`, `LongTableColumnLeft`, `LongTableColumnRight` e `RingBot-1-pair` a `RingBot-6-duo` |
| Origem | Arte gerada pelo Google Antigravity (gerador de imagens) para a Mexerica, em 05/12/2026 |
| Conteúdo de terceiros | Nenhum texto, logo ou marca de terceiros dentro das imagens |
| Personagens | São variações do mascote da Mexerica, com direitos reservados como o logo. Não ficam sob a Regra A, mesmo parecendo as Mexeriquinhas do acervo; a composição da cena é nova |
| Regra de uso | **Regra B**: direitos reservados, uso só dentro da Mexerica como distribuída. É a mesma regra da arte de feltro do instalador e da entrada do Desktop (seção abaixo) |

O `OnboardingSharedWork` está só em 1x (2172 x 724 px): a origem entregou o 3x com o mesmo tamanho do 1x, e o app não usa essa imagem em nenhuma tela hoje.

## Origem

- A logo (`brand/assets/logo/`) e as Mexeriquinhas do acervo (`brand/assets/mexeriquinhas/`) vieram do repositório `mexerica-agents`, revisão `17e4b493` de 20/11/2026: a logo de `brand/assets/logo/` e as Mexeriquinhas de `apps/desktop/src/renderer/lib/mexeriquinhas/assets/` (os 20 ícones opcionais em `05-icone-app/opcoes/` e o `AppIcon.icon` vieram da revisão `079d91c7`). Os 5 banners e prévias de repositório em `brand/assets/logo/06-web-e-redes/` (`github-social-preview-1280x640.png`, `readme-hero-claro-1280x420.png`, `readme-hero-escuro-1280x420.png`, `readme-mexeriquinhas-showcase-1280x360.png` e `readme-desktop-preview-1440x860.png`) foram compostos neste repositório a partir dos arquivos oficiais de `brand/assets/` e seguem a **Regra B**. A arte de feltro gerada depois pelo Antigravity tem a procedência descrita nas seções acima.
- As duas regras repetem as regras A e B do `LICENCA-DA-ARTE.md` daquele repositório, definidas pelo dono em 19/11/2026: as Mexeriquinhas ficam livres para reuso, e logo, mascote, símbolo e ícone do app ficam reservados como marca.
- Não vieram para cá: os arquivos de impressão em PDF, os PNG de 2400 px, os fundos de chat, os dez personagens por papel em PNG e o código que desenha as Mexeriquinhas no app.

## Arte de feltro 3D gerada pelo Antigravity (instalador e entrada do Desktop)

Cinco arquivos, todos pela **regra B** (direitos reservados, uso só dentro da Mexerica):

| Uso                                                                 | Caminho                                                                                        |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Fundo da janela do disco de instalação do Mac (660x400 e 1320x800)  | `brand/assets/instalador/dmg-fundo.png`, `brand/assets/instalador/dmg-fundo@2x.png`            |
| Lateral e cabeçalho do instalador do Windows (BMP 164x314 e 150x57) | `brand/assets/instalador/lateral-windows.bmp`, `brand/assets/instalador/cabecalho-windows.bmp` |
| Ilustração ao lado do formulário de entrada do Desktop              | `brand/assets/login/ilustracao-entrada.png`                                                    |

- **Origem:** arte gerada pelo Google Antigravity (gerador de imagens) para a Mexerica, em 05/12/2026, com pós-processamento em Swift/CoreGraphics (recortes e tamanhos). Os arquivos foram usados como vieram; só os dois BMP foram regravados de baixo para cima, com os mesmos pixels, porque o instalador espera esse formato.
- **Sem texto e sem logo de terceiros:** as imagens não têm letras, marca nem personagem de outra empresa.
- **Personagens:** são variações do mascote da Mexerica (as Mexeriquinhas do app, em pomar de feltro), com direitos reservados como o logo. Não ficam sob a regra A, mesmo parecendo as Mexeriquinhas.
- **Fora do repositório:** os fundos e o banner das lojas (iPhone, iPad e Google Play), a capa de compartilhamento e as capturas das lojas feitas sobre eles seguem a mesma regra e a mesma origem, mas ficam no Drive da equipe e não neste repositório.
- Cada arquivo está em `brand/ARTE-HASHES.tsv` com o SHA-256 da origem e do arquivo atual.

## Figurinhas das Mexeriquinhas (feltro 3D gerado pelo Antigravity)

110 arquivos, todos pela **regra B** (direitos reservados, uso só dentro da Mexerica):

| Uso | Caminho |
| --- | --- |
| Figurinhas dos 22 conjuntos, 5 expressões cada (comemorar, combinado, pensando, uau, acenar), em PNG transparente de 512 px | `brand/assets/figurinhas/<conjunto>/<expressão>.png` |

- **Origem:** arte gerada pelo Google Antigravity (gerador de imagens) para a Mexerica, em 05/12/2026, a partir dos conjuntos 3D, e aprovada pelo dono. O fundo branco foi recortado para transparente, e cada imagem foi reduzida de 1024 para 512 px e gravada em PNG com paleta; os metadados da origem não foram mantidos.
- **Sem texto e sem logo de terceiros:** as imagens não têm letras, marca nem personagem de outra empresa.
- **Personagens:** são variações do mascote da Mexerica (as Mexeriquinhas do app, em feltro), com direitos reservados como o logo. Não ficam sob a regra A, mesmo parecendo as Mexeriquinhas.
- **Páginas de entrada do Desktop:** `brand/assets/login/mexeriquinha-feliz.png`, `mexeriquinha-pensativo.png` e `mexeriquinha-preocupado.png` são três derivados destas figurinhas e das Mexeriquinhas base (sem confetes, rosto preocupado), recentralizados em 512 px, com a mesma **regra B**.
- **Mexeriquinha sentada:** `brand/assets/login/mexeriquinha-pernas.webp` é derivado de `brand/assets/login/mexeriquinha-feliz.png` (o braço, virado para baixo, faz as pernas), feito por recorte, sem gerador de imagens, com a mesma **regra B**. O corpo é a Mexeriquinha base do acervo, que continua na regra A.
- Cada arquivo está em `brand/ARTE-HASHES.tsv` com o SHA-256 da origem e do arquivo atual.

## Procedência

`brand/ARTE-HASHES.tsv` lista cada arquivo com o grupo, a regra de uso, se o original trazia credenciais C2PA, e o SHA-256 e o tamanho da origem e do arquivo atual. São as linhas do arquivo de mesmo nome do repositório de origem, filtradas para o que foi copiado, mais as artes adicionadas neste repositório. Os 830 arquivos conferem com o SHA-256 registrado.
