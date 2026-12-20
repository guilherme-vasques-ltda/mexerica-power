import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  createMentionSegmenter,
  linkMentions,
  mentionSegments,
  parseMentions,
} from './messageMentionText.ts'

const mei = { id: 'u-mei', displayName: 'Mei Chen' }
const daniel = { id: 'u-daniel', displayName: 'daniel_t@example.com' }

test('a mentioned name becomes a link to that person', () => {
  assert.equal(
    linkMentions('@Mei Chen can you approve?', [mei]),
    '[@Mei Chen](#mention:u-mei) can you approve?',
  )
})

test('a name that is an email is escaped, so it is not italicized or autolinked', () => {
  assert.equal(
    linkMentions('@daniel_t@example.com Hi', [daniel]),
    String.raw`[@daniel\_t@example.com](#mention:u-daniel) Hi`,
  )
})

test('only the mentioned names, whole, and not inside an email address', () => {
  const text = 'mail mei@Mei Chen.dev or @Mei Chenko, but @Mei Chen yes'

  assert.equal(
    linkMentions(text, [mei]),
    'mail mei@Mei Chen.dev or @Mei Chenko, but [@Mei Chen](#mention:u-mei) yes',
  )
  assert.equal(linkMentions('@Someone else', [mei]), '@Someone else')
  assert.equal(linkMentions('@Mei Chen', undefined), '@Mei Chen')
})

test('the longest name wins when one name starts another', () => {
  const mei2 = { id: 'u-mei2', displayName: 'Mei' }

  assert.equal(
    linkMentions('@Mei and @Mei Chen', [mei2, mei]),
    '[@Mei](#mention:u-mei2) and [@Mei Chen](#mention:u-mei)',
  )
})

test('mentions keep only well-formed entries', () => {
  assert.deepEqual(parseMentions([mei, { id: 'x' }, null, 'u-1']), [mei])
  assert.equal(parseMentions('nope'), undefined)
  assert.equal(parseMentions([]), undefined)
})

test('a fenced code block keeps its @names as written', () => {
  const text = 'Ask @Mei Chen\n\n```nuphos-visualize\n<b>@Mei Chen</b>\n```\n\nthen @Mei Chen'

  assert.equal(
    linkMentions(text, [mei]),
    'Ask [@Mei Chen](#mention:u-mei)\n\n```nuphos-visualize\n<b>@Mei Chen</b>\n```\n\nthen [@Mei Chen](#mention:u-mei)',
  )
})

test('text around fences keeps every line, and an unclosed fence stays code', () => {
  const fenced = '```\n@Mei Chen\n```'

  assert.equal(linkMentions(fenced, [mei]), fenced)
  assert.equal(
    linkMentions('~~~~js\n@Mei Chen\n```\n~~~~\n\n@Mei Chen', [mei]),
    '~~~~js\n@Mei Chen\n```\n~~~~\n\n[@Mei Chen](#mention:u-mei)',
  )
  assert.equal(
    linkMentions('@Mei Chen\n```html\n@Mei Chen', [mei]),
    '[@Mei Chen](#mention:u-mei)\n```html\n@Mei Chen',
  )
})

test('mentionSegments splits prose mentions while preserving fenced code blocks', () => {
  assert.deepEqual(mentionSegments('Hi @Mei Chen\n```\n@Mei Chen\n```\nand @Mei Chen', [mei]), [
    { type: 'text', text: 'Hi ' },
    { type: 'mention', mention: mei },
    { type: 'text', text: '\n```\n@Mei Chen\n```\nand ' },
    { type: 'mention', mention: mei },
  ])
})

test('createMentionSegmenter preserves duplicate display name order across multiple segments', () => {
  const segment = createMentionSegmenter([
    { id: 'u-alex-1', displayName: 'Alex' },
    { id: 'u-alex-2', displayName: 'Alex' },
  ])

  assert.deepEqual(segment('Ask @Alex'), [
    { type: 'text', text: 'Ask ' },
    { type: 'mention', mention: { id: 'u-alex-1', displayName: 'Alex' } },
  ])
  assert.deepEqual(segment(' then @Alex'), [
    { type: 'text', text: ' then ' },
    { type: 'mention', mention: { id: 'u-alex-2', displayName: 'Alex' } },
  ])
})

test('createMentionSegmenter tracks open code fences across segments separated by pasted blocks', () => {
  const segment = createMentionSegmenter([
    { id: 'u-alex-1', displayName: 'Alex' },
    { id: 'u-alex-2', displayName: 'Alex' },
  ])

  assert.deepEqual(segment('Ask @Alex\n```ts'), [
    { type: 'text', text: 'Ask ' },
    { type: 'mention', mention: { id: 'u-alex-1', displayName: 'Alex' } },
    { type: 'text', text: '\n```ts' },
  ])
  assert.deepEqual(segment('@Alex\n```\nand @Alex'), [
    { type: 'text', text: '@Alex\n```\nand ' },
    { type: 'mention', mention: { id: 'u-alex-2', displayName: 'Alex' } },
  ])
})

test('linkMentions prefers a person mention over an earlier agent mention sharing the same name', () => {
  const linked = linkMentions('@測試助手 hi and @測試助手 again', [
    { id: 'agent:bot-1', displayName: '測試助手' },
    { id: 'u2', displayName: '測試助手' },
  ])

  assert.equal(linked, '[@測試助手](#mention:u2) hi and [@測試助手](#mention:u2) again')
})

test('a model @Name is plain text, never linked or sent as a teammate mention', () => {
  assert.equal(
    linkMentions('Use @Claude Sonnet 5 for this and @Mei Chen', [mei]),
    'Use @Claude Sonnet 5 for this and [@Mei Chen](#mention:u-mei)',
  )
  assert.deepEqual(parseMentions([{ model: 'sonnet', label: 'Claude Sonnet 5' }]), undefined)
})
