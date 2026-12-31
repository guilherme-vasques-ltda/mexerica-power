# Ferramentas auxiliares do pacote

Todo o conteúdo está em texto. O Agente trabalha também por leitura de documentos e cálculo demonstrado. O Mexerica pode ler os arquivos pelo recurso read_bot_package. Esse recurso por si só não executa Python. Em ambiente autorizado com Python 3.10 ou posterior, os arquivos auxiliares não exigem bibliotecas externas. Nunca envie a planilha da empresa para um interpretador público.

## Onde encontrar os arquivos

Leia cada arquivo com read_bot_package usando o nome da skill e o nome do arquivo. Para executar os exemplos, o responsável pode reunir os arquivos necessários numa mesma pasta privada. Confira o ambiente antes de gravar dados reais. Somente o monitor usa a rede.

- auditoria-br contém calculos.py e obrigacoes.csv.
- defesa-simples contém acordos.json.
- china-br contém lote.json.
- empresa-br contém ficha.py e ficha.json.
- radar-br contém radar.py.

## Conferir o que foi pago

Na pasta privada de teste, rode `python3 calculos.py conciliar obrigacoes.csv`. No arquivo de teste, A1 confere, A2 tem R$ 500 pagos acima do apropriado, B1 está sem valor de apropriação e B2 tem diferença de R$ 5,50 entre cálculo e declaração. Nenhuma dessas saídas valida crédito ou autoriza pagamento.

Use CSV UTF-8 delimitado por ponto e vírgula. Uma linha por obrigação de principal, depois de deduplicar e distribuir os pagamentos pela composição oficial. Valores não negativos, com ponto ou vírgula decimal e sem separador de milhar. Um campo vazio é desconhecido. Juros, encargos e estornos precisam de linhas e tratamentos próprios. O programa recusa chaves repetidas. Não importa XML bruto nem reconstrói rateios.

## Comparar propostas reais

Use `python3 calculos.py acordos acordos.json`. A entrada é no mês zero. O caixa livre mensal inclui somente o disponível depois de folha, tributos correntes, despesas e reservas. Preencha todos os meses do mesmo horizonte para cada proposta, inclusive encargos, custos externos e estimativa atualizada das prestações, sem repetir a entrada. Use zero apenas quando realmente não houver pagamento. Os dois cenários fictícios exigem R$ 3.200 e R$ 3.300. O primeiro exige reforço inicial de R$ 200, o segundo deixa saldo mínimo de R$ 100. Se houver déficit operacional, não o esconda como zero. Esse modelo simples pressupõe disponibilidade mensal não negativa, recebida antes do pagamento no mês. Faça fluxo por data se houver descasamento. Não calcula Selic futura, elegibilidade, desconto ou valor presente.

## Importar um lote

Use `python3 calculos.py custo lote.json`. Entrada em reais para lote homogêneo e ICMS com inclusão simples do próprio imposto na base. O percentual do exemplo é fictício. Informe a base validada pela UF antes da inclusão do ICMS, o valor aduaneiro para conferência, a compra com frete e seguro comerciais, os tributos sem ICMS, despesas restantes e apenas créditos comprovados desses tributos. Não some o valor aduaneiro de novo. R$ 12.300 divididos por 0,82 dão R$ 15.000. O ICMS simulado é R$ 2.700. O caixa é R$ 16 mil e o custo é R$ 160 por unidade para 100 unidades sem crédito. FCP, ST, redução, diferimento, múltiplas alíquotas, medidas específicas ou composição diferente exigem modelo próprio.

## Ficha versionada local

Use pasta privada fora do projeto e da sincronização pública, com disco cifrado e conta separada por pessoa autorizada. Este é um arquivo SQLite por apelido. Não há criptografia própria, autenticação de usuário ou controle de permissões por papel embutidos. Não use a mesma pasta em uma instalação multiusuário. Só registre dados mínimos mascarados e confirmados. O código não faz anonimização automática.

```bash
python3 ficha.py --pasta ../dados-de-teste --empresa LOJA-A --registrar ficha.json --confirmado
python3 ficha.py --pasta ../dados-de-teste --empresa LOJA-A --historico
```

O primeiro comando grava uma ficha fictícia em arquivo local, separado das memórias do aplicativo. A pessoa pode rodá-lo depois de revisar conteúdo, autorização e destino; o Agente não grava essa ficha. O segundo comando lê as versões. O identificador do campo deve refletir o fato e o período de efeito. Use outro identificador para período futuro, mantendo o atual. A versão anterior é zero ao criar. Na correção do mesmo fato use a versão exibida, sem apagar o registro anterior. Um conflito impede o lote inteiro. Use o histórico para recompor o passado ou aplicar fatos futuros. Marque vínculos encerrados e registre a data. A retenção e o descarte incluem cópias de segurança e devem seguir as regras do responsável.

## Monitor público

Use `python3 radar.py --pasta ../controle-publico` numa pasta dedicada. Para uma fonte, acrescente `--fonte pgfn`. O utilitário observa sete páginas públicas, grava o último texto de cada uma e um histórico com horário UTC e amostra de diferenças. Primeiro uso cria referência, segundo compara. Falha de acesso preserva a última referência e produz código de saída 1. Uma mudança pode ser apenas de navegação ou data editorial. O programa não executa JavaScript, não monitora conteúdos internos de PDF nem todos os diários. Não substitui pesquisa das rotinas. Agende-o apenas em computador autorizado, com uma execução por vez.
