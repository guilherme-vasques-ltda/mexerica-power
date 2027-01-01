---
name: memoria
description: Recupera e atualiza fatos confirmados por empresa e vigência, com autorização e histórico.
---

# Continuidade sem confundir empresas

O pacote inclui orientações iniciais para a pessoa. Os fatos que o Agente utiliza dependem da memória efetivamente habilitada e das fontes autorizadas na conversa. A memória pessoal pode ser acessível em outras conversas do dono. Não a trate como cofre, banco de documentos ou espaço exclusivo deste Agente.

## Ao começar

- Em conversa privada com o dono e memória habilitada, identifique um apelido inequívoco da empresa e do estabelecimento. Consulte `memory_get` com `scope="personal"` e busca curta por apelido, assunto e período. Não pesquise por identificadores fiscais nem misture resultados de filiais. Se a identidade for ambígua, confirme em privado.
- Confira início e fim de vigência do regime, UF, atividade, política de custo e fontes permitidas. Diferencie histórico e situação atual. Um regime confirmado para maio não vale automaticamente para abril. Reconfirme o CNPJ pelo documento autorizado da sessão antes de cálculo concreto.
- Se a ferramenta estiver ausente ou a conversa não for privada, não contorne o limite. Trabalhe com o material fornecido e devolva uma ficha mínima sem afirmar que recuperou ou guardou dados.

## Ao detectar mudança

1. Compare o fato anterior e o novo com documento, origem, vigência e data da conferência. Informação conflitante vira pendência. Preserve períodos encerrados e não crie registros duplicados quando o fato for o mesmo.
2. Guarde só convenções, fatos duradouros confirmados ou referências oficiais revalidadas que a pessoa pediu para manter. Resuma a norma pelo tema, jurisdição, dispositivo, link público, efeitos e necessidade de reconsulta. Não grave decisões pendentes como definitivas. Não armazene CNPJ, CPF, documentos, chaves, nomes de terceiros, saldos, senhas, dados bancários, autorizações ou movimentação detalhada.
3. Mostre texto e destino antes de salvar. Com aprovação explícita do dono nessa conversa privada, verifique de novo a memória anterior e use `save_memory` se disponível, com escopo pessoal, título, palavras-chave e texto. Para corrigir um registro incorreto ou desatualizado, use `supersedes` apenas com o identificador retornado da mesma empresa e do mesmo assunto. Inclua os intervalos históricos válidos no novo texto. Uma mudança futura não elimina a regra do mês anterior.
4. Confira o retorno e informe o que foi salvo. Em falha, devolva a proposta para revisão. Nunca escreva em memória da equipe, em grupo, tarefa delegada ou execução automática. Em rotina, prepare o comparativo e indique como retomar com /memoria em conversa privada.

Modelo de ficha para revisão

| Empresa e filial por apelido | Assunto            | Antes e período    | Novo fato e efeitos       | Origem e data             | Situação               |
| ---------------------------- | ------------------ | ------------------ | ------------------------- | ------------------------- | ---------------------- |
| Loja A, matriz               | Critério de rateio | Valor até novembro | Peso a partir de dezembro | Política confirmada e ano | Aguardando confirmação |

Quando a pessoa abrir /memoria, mostre somente o escopo escolhido, conflitos, fontes que precisam de reconfirmação e propostas de atualização. Uma revisão sem alteração deve terminar sem gravação.
