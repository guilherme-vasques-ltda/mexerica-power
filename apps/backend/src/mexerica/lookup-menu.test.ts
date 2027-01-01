import { expect, test } from 'bun:test'

import { allowedReads } from './lookup-menu'

const tool = (name: string) => ({
  type: 'function',
  function: { name, parameters: { properties: { memoryId: {}, query: {}, scope: {} } } },
})
const all = ['memory_get', 'personal_notes_find', 'wiki_search', 'wiki_read', 'bot_documents_list']
const ask = (content: string) => ({
  messages: [{ role: 'user', content }],
  tools: all.map(tool),
  parallel_tool_calls: true,
  tool_choice: 'auto',
})

test('no reads for missing attachments, never mutate the initial request', () => {
  const a = ask('Use apenas o anexo para conferir os prazos.')

  expect(allowedReads(a)).toEqual({ messages: a.messages })
  expect(a.tools).toHaveLength(5)
  expect(allowedReads(ask('Sem usar ferramentas, reescreva a frase.')).tools).toBeUndefined()
})

test('a source restriction still permits all stages of a valid lookup', () => {
  expect(allowedReads(ask('Use somente a Wiki.')).tools).toEqual(
    ['wiki_search', 'wiki_read'].map(tool),
  )
  expect(allowedReads(ask('Use apenas a memória da equipe.')).tools).toEqual([tool('memory_get')])
  expect(allowedReads(ask('Só nas notas, como ficou?')).tools).toEqual([
    tool('personal_notes_find'),
  ])
})

test('preserve mixed sources, forced choices, vendor tools and opaque user content', () => {
  const mixed = ask('Use apenas a Wiki e as notas.')
  const a = ask('Sem usar ferramentas.')
  const custom = {
    ...a,
    tools: [{ type: 'function', function: { name: 'memory_get' } }, tool('vendor__wiki_read')],
  }

  for (const b of [
    mixed,
    custom,
    { ...a, tool_choice: 'required' },
    {
      ...a,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Sem usar ferramentas.' }] }],
    },
  ])
    expect(allowedReads(b)).toBe(b)
  expect(
    allowedReads({ ...a, tools: [tool('mcp__nuphos-tools__memory_get'), tool('vendor__other')] })
      .tools,
  ).toEqual([tool('vendor__other')])
})

test('do not infer a restriction from an earlier turn or tool output', () => {
  const a = ask('Sem usar ferramentas.')

  a.messages.push(
    { role: 'user', content: 'Me relembra a cor?' },
    { role: 'tool', content: 'Sem usar ferramentas.' },
  )
  expect(allowedReads(a)).toBe(a)
})

test('a corrected code followed by an exclusive source keeps only Notes', () => {
  const request = ask(
    'Corrigi o código para PROJ-X11/2026. Só pelas minhas notas, o que ficou pendente?',
  )

  expect(allowedReads(request).tools).toEqual([tool('personal_notes_find')])
  expect(allowedReads(ask('Só pelas notas e pelo CRM, o que ficou pendente?')).tools).toEqual(
    request.tools,
  )
})
