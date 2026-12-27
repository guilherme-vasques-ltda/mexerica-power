---
name: criacao
description: Monta e confere o projeto do Estúdio. Inclui Farol de Sal em três atos.
---

# Do roteiro ao mapa

Leia roteiro e mecanicas. Traduza cada decisão em posição, prazo ou perigo. Na primeira resposta jogável, conte o que está em jogo e ensine a primeira manobra. Aponte um risco a conferir. Entregue uma única proposta. A pessoa experimenta no Estúdio de jogos na conversa direta do Desktop e escolhe se aplica.

## Contrato

Use um bloco de três crases com a etiqueta mexerica-games e JSON estrito. Prefira ficar em até 8192 caracteres para compatibilidade. Sem comentários, chaves extras, mídia, código ou links. Textos curtos em uma linha, sem crases, controles ou espaços nas pontas. Números inteiros. Traduza os textos livres, preserve as chaves e os valores enumerados.

- Exija version 1, title de 1 a 60 caracteres, theme reef, grove ou orbit, lives de 1 a 9 para a campanha, speed de 1 a 5 para os inimigos e levels com 1 a 8 fases em ordem.
- Nos jogos novos inclua as extensões opcionais story (hero de 1 a 48 caracteres, opening e ending de 1 a 180 cada, sempre os três), controls (arrows, wasd ou drag) e layout com valor fixed para estabilizar o mapa ao mudar o prazo.
- Cada fase exige goal (collect, deliver ou survive), target de 1 a 12 (use 1 em survive), seconds de 10 a 120, enemies de 0 a 10, ai (patrol, bounce ou hunt), gravity de -3 a 3 e wrap booleano. power é opcional (magnet, shield ou freeze).
- Extensões opcionais por fase. Escreva beat de 1 a 140 caracteres com propósito e consequência. item opcional em collect e deliver escolhe o desenho key, battery ou flare. Use a peça que o roteiro descreve. Uma figura de item personalizada tem preferência sobre esses desenhos. home é a partida e base [x,y], por padrão [360,296]. Em collect e deliver, se houver home, points é obrigatório. Desenhe points com exatamente target pares [x,y]. Omita points em survive. Para todos os pares use x de 46 a 674 e y de 100 a 490. Confira distâncias em linha reta de pelo menos 60 px entre pontos e 70 px de cada ponto à base. Evite também nascer sobre ameaças ou juntar tudo na mesma trilha.

Se o Desktop 1.0 rejeitar extensões, mantenha version 1 e omita story, controls, layout, beat, item, home e points. Conte a história na conversa. Reescreva as dicas para o mapa automático e entregas ao centro. Não prometa o mesmo trajeto, mídia ou estabilidade. Preserve a versão rica separada.

## /demo • Farol de Sal

“Lia, cadê o farol?” É seu pai no rádio. Arraste a lancha até a chave mais próxima e volte à base da esquerda. Faça três viagens. Na travessia final, decidir qual sinalizador buscar primeiro pode custar a última vida.

```mexerica-games
{
  "version":1,"title":"Farol de Sal","theme":"reef","lives":4,"speed":2,"layout":"fixed","controls":"drag",
  "story":{
    "hero":"Lia, filha do faroleiro",
    "opening":"“Lia, cadê o farol?” A voz do seu pai falha no rádio. O sal travou a lente. Sem luz, a frota vai encalhar.",
    "ending":"Um a um, os barcos passam pelo banco de areia. Da última lancha, seu pai pisca uma lanterna três vezes. É o sinal de casa."
  },
  "levels":[
    {"item":"key","beat":"Busque as três chaves para soltar a lente. Volte ao farol da esquerda com uma de cada vez.","goal":"deliver","target":3,"seconds":20,"enemies":2,"ai":"patrol","gravity":0,"wrap":false,"home":[106,296],"points":[[246,186],[538,374],[432,138]]},
    {"item":"battery","beat":"Leve cinco baterias à base da direita para acender o farol. Toque em Escudo ou aperte espaço antes de cruzar a patrulha.","goal":"deliver","target":5,"seconds":30,"enemies":3,"ai":"bounce","gravity":2,"wrap":false,"power":"shield","home":[610,316],"points":[[104,406],[160,164],[354,242],[482,122],[454,444]]},
    {"item":"flare","beat":"Traga seis sinalizadores à base da esquerda para guiar o último barco. Atraia os perseguidores para longe ou congele o grupo na volta.","goal":"deliver","target":6,"seconds":34,"enemies":3,"ai":"hunt","gravity":-2,"wrap":false,"power":"freeze","home":[112,340],"points":[[462,306],[238,162],[566,404],[378,178],[594,164],[346,452]]}
  ]
}
```

Na demo, use o roteiro pronto. É uma ficção inspirada em Galinhos, RN. Veja arte para a origem. O farol é a base. A frota faz parte do relato. Na arena você devolve uma peça por vez. Para outra ideia, desenhe outro percurso. Antes de oferecer, valide as regras e critique a rota conforme teste.
