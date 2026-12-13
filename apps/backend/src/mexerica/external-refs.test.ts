import { expect, test } from 'bun:test'

import { toSlackMrkdwn } from '@/lib/slack/mrkdwn/convert'

import { brandPayload } from './brand'
import { withoutObjectLinks } from './external-refs'

test('an object link leaves for another chat as its label, a bare address not at all', () => {
  expect(
    withoutObjectLinks(
      'Closed [Launch notes](nuphos://todo/65a1) and [the task](mexerica://thread/1-2). See nuphos://todo/65a2',
    ),
  ).toBe('Closed Launch notes and the task. See ')
  expect(withoutObjectLinks('Open [the docs](https://example.com/a).')).toBe(
    'Open [the docs](https://example.com/a).',
  )
})

test('every outgoing payload drops object addresses, also after Slack’s conversion', () => {
  const text = toSlackMrkdwn('Closed [Launch notes](nuphos://todo/65a1) in Nuphos.')
  const sent = brandPayload({ channel: 'C1', text, blocks: [{ text: { text } }] })

  expect(JSON.stringify(sent)).not.toMatch(/nuphos|65a1/i)
  expect(sent.text).toContain('Launch notes')
  expect(sent.text).toContain('Mexerica')
})
