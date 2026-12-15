# Verificação de marca visível

O verificador examina textos, destinos e referências a imagens nas telas do
Desktop, Android e iOS e nas saídas do backend. Ele também verifica os
contratos que aplicam a marca Mexerica às traduções do Desktop, aos recursos
gerados do Android e a erros e mensagens do backend.

## Uso local

Instale as dependências da raiz com `bun install --frozen-lockfile`. Antes de
enviar o PR, faça commit das alterações e compare com o ponto de divergência.

```bash
node scripts/mexerica/visible-brand.mjs --diff origin/main HEAD
```

Para auditar os arquivos rastreados com as edições locais, ver o inventário e
executar os testes:

```bash
node scripts/mexerica/visible-brand.mjs --check
node scripts/mexerica/visible-brand.mjs --inventory
node scripts/mexerica/visible-brand.mjs --inventory --json
node --test scripts/mexerica/visible-brand.test.mjs
bash scripts/mexerica/pr-checks.test.sh
```

O inventário JSON inclui os valores extraídos para revisão local. A saída de
validação mostra regra, arquivo e posição. O código de saída é `0` para uma
validação limpa, `1` para regressão ou dívida fora do baseline e `2` para
entrada inválida ou falha de leitura.

## Política

- **VB001** proíbe o nome herdado em textos visíveis.
- **VB002** proíbe destinos herdados em links, imagens, formulários e outros
  pontos de navegação. Comparações de compatibilidade e bases de parsing
  verificadas continuam válidas.
- **VB003** identifica referências a arte descontinuada e verifica o conteúdo
  dos arquivos de compatibilidade com nome histórico.
- **VB004** aplica a verificação de texto a e-mails, respostas, notificações
  e saídas semelhantes do backend.
- **VB005** protege os contratos de transformação que deixam o conteúdo
  publicado com a marca atual.

As chaves de tradução, namespaces, cabeçalhos, identificadores do protocolo
e comandos de compatibilidade permanecem válidos em seus contextos. Passe
os textos de produto pelos formatadores que já atendem a superfície ou use
a marca Mexerica diretamente. A detecção estática consegue resolver
constantes simples, alguns imports e composição determinística. Valores
produzidos por serviços externos, entrada de usuários, código dinâmico e
logos reapresentados sob um nome novo dependem de validação de saída ou
revisão visual.

## Remoção da dívida

Cada item de `visible-brand-baseline.json` registra regra, caminho, contexto,
valor, quantidade, issue e motivo. Quando corrigir uma ocorrência, remova o
item ou reduza sua quantidade na mesma mudança. A checagem compara as
ocorrências no ponto de divergência e no commit do PR. A baseline da base
confiável limita o que pode permanecer. Mover uma ocorrência entre
arquivos ou pontos de apresentação exige corrigir o texto na mudança.

O job `format` executa a checagem a partir do checkout confiável da base.
Durante a instalação inicial, o job `scripts` audita a árvore do PR e
exercita as comparações em repositórios descartáveis. A checagem do job
`format` passa a usar a versão confiável assim que o scanner está na base.
