import { expect, test } from 'bun:test'

import { connectorTitle, namingConnectors } from './connector-title'

const servers = [{ name: 'my' }, { name: 'my_crm' }, { name: 'DeepWiki' }]

test('a call OpenCode titles with its connector is told apart from it', () => {
  expect(connectorTitle('DeepWiki_read_wiki_structure', servers)).toBe(
    'mcp__DeepWiki__read_wiki_structure',
  )
  expect(connectorTitle('my_crm_list', servers)).toBe('mcp__my_crm__list')
})

test('any other title is left as it came', () => {
  for (const title of [
    'external_directory',
    'DeepWiki_',
    'DeepWiki',
    'DeepWiki_x and more',
    'mcp__my__x',
  ])
    expect(connectorTitle(title, servers)).toBeUndefined()
})

test('the request itself reaches the rules unchanged', async () => {
  const seen: unknown[] = []
  const handler = namingConnectors((request) => {
    seen.push(request)

    return Promise.resolve({ outcome: { outcome: 'cancelled' } })
  }, servers)
  const request = { toolCall: { toolCallId: 'c', title: 'DeepWiki_ask' }, options: [] } as never

  await handler?.(request)
  expect(seen).toEqual([
    {
      toolCall: { toolCallId: 'c', title: 'DeepWiki_ask' },
      options: [],
      cardTitle: 'mcp__DeepWiki__ask',
    },
  ])
})
