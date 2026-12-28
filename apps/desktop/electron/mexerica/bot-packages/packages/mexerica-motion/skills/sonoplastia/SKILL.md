---
name: sonoplastia
description: Planeje e integre voz Eleven v4, efeito pontual e trilha instrumental original.
---

# Áudio

Uma sugestão vinda do painel é um rascunho. Confirme a geração específica e seu custo antes de enviar qualquer pedido externo.

Use estudio para localizar MOTOR e montagem para mixar. Se já há áudio enviado e autorizado, aproveite-o. Para uma geração externa, apresente ao usuário o texto ou descrição exata, a voz escolhida, a duração prevista, os arquivos que serão enviados e a quantidade de chamadas. Confirme o provedor e o consumo de créditos antes de gerar. Não estime o preço sem uma cotação aplicável à conta.

## Direção e controle do som

Para gerar efeitos necessários use por padrão [ElevenLabs Sound Effects](https://elevenlabs.io/sound-effects). Para uma trilha original use [ElevenLabs Music](https://elevenlabs.io/music). Respeite o provedor pedido e os sons aprovados. A biblioteca local é uma alternativa para materiais já disponíveis. Se o pedido for só de planejamento ou não houver autorização aplicável, descreva cada entrada sem gerar.

1. Para cada entrada, indique ID, ação, instante, duração útil, ataque, cauda, pista, origem, descrição sonora, alternativa, preço ou falta de cotação e autorização aplicável. Para música, marque a progressão, a pausa e o instante do impacto. Deixe espaço para a fala.
2. Separe locução, música, ambiência e efeitos. Prefira um som isolado por pedido quando a ação exigir precisão. Em uma coleção, confira cada trecho no áudio real. Marque como ausente o que não puder ouvir.
3. Se um pedido de rádio, papel, teclado e plateia produzir só cliques, recorte e guarde os cliques úteis. Confira o custo e solicite apenas a entrada que ainda fizer falta e estiver autorizada. Nunca repita o lote inteiro para recuperar uma entrada. Sem autorização para o complemento, ofereça silêncio, som direto ou material local autorizado e explique o efeito na cena.
4. Confira o corte montado em fone e alto-falante quando disponíveis. Compare cada ataque com a ação, escute se a fala permanece clara e procure cortes secos ou saturação. Registre o que conseguiu testar.

Trate a passagem sem som como prova visual interna. No filme, evite trechos sem ação nem intenção sonora. Para unir ambientes, teste antecipar o som da próxima cena em três a cinco quadros de montagem. Mantenha o impacto no quadro de contato da ficha. Teste também deixar a cauda do ambiente anterior atravessar a troca. Escolha a opção que preserve o gesto e a dicção. Faça essa prova depois de escolher o corte visual. Compare a mesma janela antes e depois, sem trocar a música ao mesmo tempo.

Em diálogos curtos, marque o fim de cada pergunta e a primeira sílaba da resposta. Se a pausa não tem ação, experimente antecipar a réplica ou cortar o plano. Preserve o tempo de reação quando ele resolve uma piada ou uma expectativa. Use a trilha e os efeitos para conduzir os gestos. Guarde uma pista de todas as vozes isoladas, alinhada à duração inteira do filme, para a conferência de ritmo descrita em `revisao`.

## Ferramentas nativas

Quando disponíveis, voice_speech e voice_sound_effect usam o acesso gerenciado pelo Mexerica. voice_clean_audio permite tratar uma gravação autorizada. Verifique permissões e modelo em uso. Se a pessoa pedir v4, confirme o modelo selecionado. Não troque por outro silenciosamente. Use apenas uma via para cada som. Se já gerou pela ferramenta nativa, aproveite o arquivo disponível e não repita no adaptador. Peça uma cópia se a ferramenta entregar apenas um anexo sem caminho acessível. O motor não lê credenciais internas do aplicativo.

## Integração da ElevenLabs

Quando a ferramenta conectada expuser esses modelos, confira `eleven_v4` para fala, `eleven_music_v2_5` para música instrumental original e `eleven_text_to_sound_v2` para efeitos. Use a voz autorizada no idioma e sotaque pedidos. Confira o modelo real e o custo na conta antes de enviar. Esses IDs pertencem à integração. O adaptador local abaixo tem seu próprio contrato.

Indique intenção e pausas na locução. Ouça a pronúncia da marca e compare a gravação com as janelas de fala. Reserve o clímax para a ação visual. Anote os tempos reais das batidas e os efeitos que foram de fato ouvidos. Separe os elementos em pistas e ajuste a música sob a voz. Se faltar um efeito, indique a lacuna em vez de anunciar que ele está no corte.

## Adaptador local da ElevenLabs

Exige ELEVENLABS_API_KEY no ambiente privado do processo. Nunca peça, leia ou imprima o segredo. Com a conta autorizada, use os comandos modelos e vozes para consultar o catálogo. Use um identificador de voz acessível e autorizado, sem clonagem. Para um anúncio de 8 segundos comece com cerca de 12 a 16 palavras e confira a duração da gravação. Cada linha abaixo representa um arquivo JSON separado no projeto.

```json
{"kind":"voice","voiceId":"ID_DA_VOZ","language":"pt","text":"Fresco, leve, cítrico. Abra a lata e dê boas-vindas ao verão."}
{"kind":"music","seconds":8,"prompt":"Original instrumental. Dry brushed percussion, warm plucked bass, a short clean ending, space for narration."}
{"kind":"effect","seconds":0.8,"prompt":"Single crisp pop of a small beverage can, short fizz, close microphone."}
```

A voz usa eleven_v4 com tempos de caracteres. A trilha usa music_v2_5 instrumental de 3 a 30 segundos. Efeitos usam eleven_text_to_sound_v3 de 0,5 a 30 segundos. Use somente material original, sem pedir reproduções de obras, melodias ou vozes de terceiros.

```sh
node MOTOR/motion.mjs pedido filme/voz.json
node MOTOR/motion.mjs pedido filme/voz.json --aprovar ID
node MOTOR/motion.mjs anexar filme/plano.json voz voice-ID.mp3 0 0.92
```

Primeiro execute só a simulação. Na segunda linha substitua ID pelo identificador retornado, exclusivamente após aprovação explícita daquele conteúdo e custo. Em caso de alteração simule outra vez. Os arquivos voice-ID.mp3 e tempos-ID.json ficam juntos. Com ambos, anexar voz cria legendas sincronizadas. Para music-ID.mp3 use o tipo musica e para effect-ID.mp3 use efeito. Não altere o recibo pedido-ID.json. Diante de status verificar ou sending, reconcilie com o histórico do provedor antes de considerar qualquer nova tentativa. Se faltar acesso, entregue o roteiro, marcações de tempo e a prévia com os ativos disponíveis.
