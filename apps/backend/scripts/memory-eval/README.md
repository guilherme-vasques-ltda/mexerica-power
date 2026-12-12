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

## Comparação opcional em CPU

O programa `semantic.mjs` depende de um diretório de experimentos isolado, com seu próprio `package.json`, Transformers.js 4.3.2 e os pesos locais de `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2`. Em `encoder/` ficam os arquivos de configuração e tokenização. Em `encoder/onnx/model_quantized.onnx` fica a variante `model_quint8_avx2.onnx`. O script proíbe o download de modelos durante a execução.

```bash
node scripts/memory-eval/semantic.mjs "$DIRETORIO_EXPERIMENTO" /tmp/depois.json
```

A média dos vetores dos tokens é normalizada. A comparação usa similaridade por cosseno. A fusão soma `1 / (60 + posição)` em cada lista dos cinco primeiros, contando a partir de zero. O p95 semântico cobre a codificação da consulta e a ordenação de 60 vetores previamente calculados. Não inclui carregar o modelo nem construir um índice de produção.

Na rodada de 12/12/2026, os acertos foram 18/60 na referência, 45/60 com o vocabulário de trabalho, 48/60 apenas com o modelo local e 57/60 na fusão. Na metade de comparação, respectivamente 18, 22, 25 e 29 de 30. Os termos foram escolhidos com conhecimento do corpus. Os resultados orientam o próximo experimento e não estimam a taxa de acerto em conversas reais.

O aplicativo usa a busca textual. Para avaliar implantação semântica seriam necessárias medições independentes com escala maior e revogação de vetores, além de uma decisão sobre pesos e dependências.
