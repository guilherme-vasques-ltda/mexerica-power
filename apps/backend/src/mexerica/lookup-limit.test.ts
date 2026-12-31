// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, test } from 'bun:test'

import { mergeToolHandlers } from '@/lib/claude-code-preview/preview-tool-context'
import { toolResult } from '@/lib/mcp/protocol-rpc'

import { lookupLimit, outsideLookupLimit } from './lookup-limit'

for (const [input, allowed] of [
  [
    'Sem inferir mais nada e usando somente as notas, qual a quantidade? Se não estiver nas notas, diga isso.',
    'notes',
  ],
  ['Quais são as regras? Use só a Wiki.', 'wiki'],
  ['Quem revisa? Use somente a Wiki.', 'wiki'],
  ['Confira! Consulte apenas a Wiki.', 'wiki'],
  ['Responda em uma frase.\nUse apenas a Wiki.', 'wiki'],
  ['Qual é o limite?\nSó a Wiki.', 'wiki'],
  ['Confira; use somente a Wiki.', 'wiki'],
  ['Reescreva, sem consultar fontes, a frase: o evento mudou.', 'none'],
  ['Redija uma mensagem! Sem usar ferramentas.', 'none'],
  ['Sem consultar fontes externas, use a Wiki.', undefined],
  ['Confira? Use só a Wiki e as notas.', undefined],
  ['Confira! Use só a Wiki; consulte as tarefas.', undefined],
  ['Somente na Wiki, quem aprova o orçamento?', 'wiki'],
  ['Somente a memória da equipe, qual regra se aplica?', 'team'],
  ['Use apenas a memória do time.', 'team'],
  ['Consulte só minha memória pessoal.', 'personal'],
  ['Only team memory, what is the rule?', 'team'],
  ['Use only my personal memory.', 'personal'],
  ['Use apenas a memória da equipe e a Wiki.', undefined],
  ['Consulte só a memória pessoal e a da equipe.', undefined],
  ['Use somente a memória da equipe, a memória pessoal e a Wiki.', undefined],
  ['Use somente a Wiki e a memória da equipe.', undefined],
  ['Use só o CRM para conferir o acordo.', 'people'],
  ['Sem usar ferramentas ou pesquisar, escreva um recado.', 'none'],
  ['Não busque nada. Traduza este texto.', 'none'],
  ['Use apenas Notas e CRM.', undefined],
  ['Use somente notas, contatos e Wiki.', undefined],
  ['Consultando apenas as notas, qual o prazo?', 'notes'],
  ['Não use somente as notas.', undefined],
  ['Reescreva: use apenas as notas.', undefined],
  ['Consulte as notas e depois a Wiki.', undefined],
  ['Só hoje, quem vai trabalhar?', undefined],
  ['Corrigi a referência. Só pelas minhas notas, qual era a pendência?', 'notes'],
  ['Apenas pelo CRM, qual o valor?', 'people'],
  ['Apenas pela memória pessoal, qual é meu formato favorito?', 'personal'],
  ['Somente pelos contatos, quem atende a conta?', 'people'],
  ['Só pelas notas e pelo CRM, qual a pendência?', undefined],
  ['Só pelas notas, depois procure na equipe.', undefined],
  ['Não use só pelas minhas notas.', undefined],
  ['Use exclusivamente a agenda que anexei para ver a aula.', 'supplied'],
  ['Consulte somente o PDF anexado para dizer o prazo.', 'supplied'],
  ['Use exclusivamente as planilhas anexadas.', 'supplied'],
  ['Use apenas a foto que anexei e informe o valor.', 'supplied'],
  ['Por favor, baseie-se apenas no arquivo que anexei para calcular.', 'supplied'],
  ['Use exclusivamente a Wiki.', 'wiki'],
  ['Use exclusivamente a memória pessoal.', 'personal'],
  ['Reescreva: use somente o PDF anexado.', undefined],
  ['Use apenas a agenda do time.', undefined],
  ['Use apenas o anexo e minhas preferências.', undefined],
  ['Use apenas o anexo, as notas e a Wiki.', undefined],
  ['Use apenas a foto que anexei e consulte as notas.', undefined],
  ['Não use exclusivamente as notas.', undefined],
] as const)
  test(input, () => expect(lookupLimit(input)).toBe(allowed))

test('a source restriction blocks before the handler without changing subsequent turns', async () => {
  const ctx = { userId: 'owner', teamId: 'workspace', sessionId: 'chat', locale: 'pt-BR' }
  let reads = 0
  const handle = async () => toolResult({ reads: ++reads })
  const modules = [
    { definitions: [], handlers: () => ({ personal_notes_find: handle, notebook_search: handle }) },
  ]
  const first = mergeToolHandlers(modules, { ...ctx, lookupLimit: 'notes' })

  expect((await first.notebook_search!({})).isError).toBe(true)
  expect(reads).toBe(0)
  expect((await first.personal_notes_find!({})).isError).toBeFalsy()
  expect(reads).toBe(1)
  await mergeToolHandlers(modules, ctx).notebook_search!({})
  expect(reads).toBe(2)
  expect(outsideLookupLimit('none', 'memory_get')).toBe(true)
  expect(outsideLookupLimit('none', 'request_user_decision')).toBe(false)
})

test('exclusive memory requires the requested scope before reading a record or the Wiki', async () => {
  const ctx = { userId: 'owner', teamId: 'workspace', sessionId: 'chat', locale: 'pt-BR' }
  let reads = 0
  const handle = async () => toolResult({ reads: ++reads })
  const modules = [
    {
      definitions: [],
      handlers: () => ({
        memory_get: handle,
        memory_search: handle,
        wiki_search: handle,
        wiki_read: handle,
      }),
    },
  ]

  for (const [source, scope] of [
    ['memória da equipe', 'team'],
    ['memória pessoal', 'personal'],
  ] as const) {
    const tools = mergeToolHandlers(modules, {
      ...ctx,
      lookupLimit: lookupLimit(`Use somente a ${source}`),
    })
    const before = reads

    expect((await tools.wiki_search!({ query: 'Cedro' })).isError).toBe(true)
    expect((await tools.wiki_read!({ id: 'doc' })).isError).toBe(true)
    expect((await tools.memory_search!({ query: 'Cedro' })).isError).toBe(true)
    expect((await tools.memory_get!({ query: 'Cedro' })).isError).toBe(true)
    expect(
      (await tools.memory_get!({ memoryId: 'id', scope: scope === 'team' ? 'personal' : 'team' }))
        .isError,
    ).toBe(true)
    expect(reads).toBe(before)
    expect((await tools.memory_get!({ query: 'Cedro', scope })).isError).toBeFalsy()
    expect(reads).toBe(before + 1)
  }
})

test('a restriction after a question or inline in a rewrite runs before any read', async () => {
  const ctx = { userId: 'owner', teamId: 'workspace', sessionId: 'chat', locale: 'pt-BR' }
  const read = mock(async () => toolResult({}))
  const modules = [{ definitions: [], handlers: () => ({ wiki_search: read, memory_get: read }) }]

  for (const question of ['Quanto custa? Use só a Wiki.', 'Qual o limite? Use somente a Wiki.']) {
    const tools = mergeToolHandlers(modules, { ...ctx, lookupLimit: lookupLimit(question) })

    expect((await tools.memory_get!({ scope: 'team', query: 'Custo' })).isError).toBe(true)
    expect((await tools.wiki_search!({ query: 'Custo' })).isError).toBeFalsy()
  }
  const tools = mergeToolHandlers(modules, {
    ...ctx,
    lookupLimit: lookupLimit('Reescreva, sem consultar fontes, a frase: adiei o evento.'),
  })

  expect((await tools.memory_get!({ query: 'evento' })).isError).toBe(true)
  expect((await tools.wiki_search!({ query: 'evento' })).isError).toBe(true)
  expect(read).toHaveBeenCalledTimes(2)
})

test('a missing exclusive attachment cannot be replaced by a workspace search', async () => {
  const ctx = { userId: 'owner', teamId: 'workspace', sessionId: 'chat', locale: 'pt-BR' }
  const names = [
    'bot_documents_list',
    'bot_documents_read',
    'personal_people_find',
    'personal_notes_find',
    'personal_tasks_list',
    'memory_get',
    'wiki_search',
    'project_wiki_search',
    'notebook_search',
  ]
  let calls = 0
  const handlers = () =>
    Object.fromEntries(names.map((n) => [n, async () => toolResult({ calls: ++calls })]))
  const restricted = mergeToolHandlers([{ definitions: [], handlers }], {
    ...ctx,
    lookupLimit: lookupLimit('Use exclusivamente a agenda que anexei para localizar a reunião.'),
  })

  for (const name of names) expect((await restricted[name]!({})).isError).toBe(true)
  expect(calls).toBe(0)
  const next = mergeToolHandlers([{ definitions: [], handlers }], ctx)

  await next.personal_tasks_list!({})
  expect(calls).toBe(1)
})

for (const prompt of [
  'Qual o prazo? Use apenas o anexo.',
  'Baseie-se apenas no contrato que anexei.',
  'Use apenas o PDF em anexo.',
  'Considerando somente a planilha anexada, some os itens.',
  'Use only the attached file.',
  'Please use only the attached spreadsheet to check the total.',
])
  test('honor the explicit attachment restriction: ' + prompt, () => {
    expect(lookupLimit(prompt)).toBe('supplied')
  })

for (const prompt of [
  'Qual o prazo? Não use apenas o anexo.',
  'Use apenas o PDF em anexo e minhas notas.',
  'Consulte a Wiki e depois use apenas o anexo.',
  'Ele escreveu “Use apenas o anexo.” O que tenho na agenda?',
  'Use only the attached file and the team Wiki.',
  'Consulte as notas. Depois use apenas o anexo.',
])
  test('avoid inferring a single source from a quote or mixed request: ' + prompt, () => {
    expect(lookupLimit(prompt)).not.toBe('supplied')
  })
