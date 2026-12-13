import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readableRefText, scheduleText } from './text.ts'

test('a post copied or quoted reads as its labels, with no object address', () => {
  assert.equal(
    readableRefText(
      'Closed [Launch notes](nuphos://todo/65a1) and [the task](mexerica://thread/1-2). See nuphos://todo/65a2 .',
    ),
    'Closed Launch notes and the task. See.',
  )
  assert.equal(
    readableRefText('Open [the docs](https://example.com/a).'),
    'Open [the docs](https://example.com/a).',
  )
  assert.equal(
    readableRefText('```\n[a](nuphos://todo/t1)\n```'),
    '```\n[a](nuphos://todo/t1)\n```',
  )
})

test('a schedule speaks the app’s language: its next run, or nothing it could only say in English', () => {
  const trigger = {
    kind: 'trigger',
    id: 'g',
    accessible: true,
    title: 'Digest',
    target: {},
    scheduleLabel: 'Every Friday at 16:00 UTC',
  } as const
  const nextRunAt = new Date(2030, 0, 11, 16).toISOString()

  assert.equal(
    scheduleText({ ...trigger, status: 'active', nextRunAt }, 'en'),
    trigger.scheduleLabel,
  )
  assert.match(
    scheduleText({ ...trigger, status: 'active', nextRunAt }, 'pt-BR') ?? '',
    /^Next: .*11/,
  )
  assert.equal(scheduleText({ ...trigger, status: 'paused' }, 'pt-BR'), undefined)
})
