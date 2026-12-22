# Ensaio local de recuperação

Execute a partir de `apps/backend`. Requer um MongoDB de teste local em porta explícita. O script recusa outros nomes de banco e servidores remotos. Use uma réplica isolada e descartável. O preparo pode recriar o índice de texto nesse banco.

```bash
export MONGODB_URI='mongodb://127.0.0.1:27146/?replicaSet=mem'
export MONGODB_DB=nuphos_memory_eval_test
bun scripts/memory-eval/run.ts --baseline > /tmp/antes.json
bun scripts/memory-eval/run.ts > /tmp/depois.json
```

O corpus tem 60 pares de pergunta e resposta sintéticas, dez para cada tema em `cases.json`. O alvo é o próprio registro. Os cinco primeiros de cada tema servem ao desenvolvimento e os demais à comparação. Todos os registros pesquisáveis ficam no mesmo conjunto pessoal para medir a ordenação textual em condições comparáveis. Cada consulta tem seis distratores com o texto literal da pergunta, fora da equipe, sessão, escopo ou validade, removidos ou contestados. Uma resposta fora do conjunto permitido falha o ensaio. A verificação de permissões de cada superfície usa as respectivas suítes de integração, separadamente.

Com `--baseline` o processo de teste desliga somente a nova expansão de termos de trabalho. Todas as demais regras de acesso, flexões e segmentação continuam ativas. O resultado informa acertos entre os cinco primeiros, recorte por tema, índices dos candidatos e p95 do tempo de consulta ao banco local. O preparo do índice e a gravação inicial não entram na latência.

## Experimento original em CPU

O programa `semantic.mjs` depende de um diretório de experimentos isolado, com seu próprio `package.json`, Transformers.js 4.3.2 e os pesos locais de `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2`. Em `encoder/` ficam os arquivos de configuração e tokenização. Em `encoder/onnx/model_quantized.onnx` fica a variante `model_quint8_avx2.onnx`. O script proíbe o download de modelos durante a execução.

```bash
node scripts/memory-eval/semantic.mjs "$DIRETORIO_EXPERIMENTO" /tmp/depois.json
```

A média dos vetores dos tokens é normalizada. A comparação usa similaridade por cosseno. A fusão soma `1 / (60 + posição)` em cada lista dos cinco primeiros, contando a partir de zero. O p95 semântico cobre a codificação da consulta e a ordenação de 60 vetores previamente calculados. Não inclui carregar o modelo nem construir um índice de produção.

Na rodada de 12/12/2026, os acertos foram 18/60 na referência, 45/60 com o vocabulário de trabalho, 48/60 apenas com o modelo local e 57/60 na fusão. Na metade de comparação, respectivamente 18, 22, 25 e 29 de 30. Os termos foram escolhidos com conhecimento do corpus. Os resultados orientam o próximo experimento e não estimam a taxa de acerto em conversas reais.

## Busca integrada ao aplicativo

Com o mesmo banco de teste, depois de [instalar o codificador local](../../../../docs/mexerica/memoria-hibrida.md), execute os pares abaixo a partir de `apps/backend`. O modo textual desliga a integração durante o ensaio, mesmo que a variável esteja definida.

```bash
export MEXERICA_MEMORY_ENCODER_DIR="$HOME/.mexerica-memory-minilm"
bun scripts/memory-eval/run.ts --text
bun scripts/memory-eval/run.ts --hybrid
bun scripts/memory-eval/run.ts --text --scale
bun scripts/memory-eval/run.ts --hybrid --scale
bun scripts/memory-eval/run.ts --text --overflow
bun scripts/memory-eval/run.ts --hybrid --overflow
```

O modo híbrido percorre a mesma função usada por `memory_get`. Carrega o processo local, aquece a coleção com consultas neutras e confere que só os registros permitidos receberam vetores. Conta esse tempo em `warmupMs` e mede o p95 das consultas seguintes incluindo MongoDB, modelo, fusão e nova leitura com permissão atual. Em uma instalação nova a indexação acontece aos poucos conforme a pessoa pesquisa. O ensaio aquece a janela semântica deliberadamente para tornar as comparações repetíveis.

A opção `--scale` acrescenta 964 registros permitidos com variações numeradas de seis assuntos. Um índice `-1` em `top` corresponde a um desses itens adicionais. A rodada testa o custo da janela semântica inteira e o efeito de muitas repetições. A opção `--overflow` acrescenta mais 1.024 registros antigos. Uma consulta extra confirma que um registro fora da janela continua acessível por texto e que esses registros ficam sem vetor. Os 360 registros proibidos continuam presentes nos três tamanhos. O campo `controls.nonempty` conta quantas das 12 perguntas sem resposta trouxeram pelo menos um resultado. Menor é melhor.

Em 12/12/2026, com 60 registros autorizados, a busca textual acertou 45/60 e a híbrida integrada 54/60. Na metade de comparação foram 22/30 e 29/30. Com 1.024 e 2.048 registros autorizados foram 44/60 e 54/60 em cada rodada. Nos três tamanhos, o texto trouxe resultados em 6/12 perguntas sem resposta e a híbrida em 2/12. Nenhum registro proibido voltou nas consultas ou recebeu vetor.

Os 57/60 do experimento original foram obtidos com outra distribuição dos pesos quantizados e uma fusão sem o filtro atual de similaridade mínima. O aplicativo pode deixar de sugerir algo quando a correspondência é fraca. Os limites foram ajustados com acesso ao corpus e às perguntas de controle. Ainda é necessário medir a qualidade em consultas independentes e em bases reais com autorização.

## Ensaio offline do Jardineiro de memórias

Em `apps/backend`, rode:

```bash
bun scripts/memory-eval/gardener-fixture.ts
bun test scripts/memory-eval/gardener.test.ts
```

O comando usa apenas memórias, vetores e árvores de repositório fictícios embutidos no ensaio. Não abre banco, rede, codificador, modelo externo nem lê arquivos de um projeto. Produz um par semelhante para triagem, não uma fusão, e um possível fato vencido sobre um caminho citado na versão atual da memória. O leitor simulado prova que o arquivo existia em um commit e está ausente na árvore completa de um descendente, na ponta do ramo autorizado. Não cria itens na fila nem altera memórias. Caminhos sem prova e símbolos ficam fora. Memórias fixadas no perfil ou com categoria de preferência, regra ou política nunca entram.

O pré-agrupamento compara apenas vetores já calculados para o texto atual; não cria vetores novos nem repete a regra de duplicata exata. Duas frases só formam par quando têm as mesmas palavras de negação ou restrição em português e inglês (como "não", "sem", "só", "never" e "unless"). Textos com números ficam fora da comparação. O limiar de 0,9 foi usado com vetores sintéticos, não calibrado em memórias reais. O ensaio simula permissões da tarefa de origem e do repositório, mudanças de preferências ou memória e dois executores compartilhando a mesma trava. A interrupção usa um sinal de cancelamento disparado por um turno humano simulado. Não comprova autorização de um repositório real, concorrência distribuída, latência de interrupção em produção nem elegibilidade de assinatura. Nada é iniciado pelo servidor e não há mudança nas configurações de Memórias.
