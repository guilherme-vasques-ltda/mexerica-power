import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  linkChannelMentions,
  linkMentions,
  parseBotMentions,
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

test('a post’s Bot chips link by their stored id and mode, apart from names typed (MEP-792)', () => {
  const text = '@Berga, revise o que o @Pesquisa respondeu; @Pesquisa?'
  const linked = linkChannelMentions(
    text,
    [
      { id: 'berga', displayName: 'Berga', start: 0, end: 6, mode: 'wake' },
      { id: 'pesquisa', displayName: 'Pesquisa', start: 23, end: 32, mode: 'reference' },
    ],
    [{ id: 'agent:pesquisa-now', displayName: 'Pesquisa' }],
  )

  assert.equal(
    linked,
    '[@Berga](#mention:agent%3Aberga), revise o que o ' +
      '[@Pesquisa](#mention:agent-reference%3Apesquisa) respondeu; ' +
      '[@Pesquisa](#mention:agent%3Apesquisa-now)?',
  )
})

test('a chip that no longer reads in the text, or one in a fence, stays words', () => {
  const fenced = 'see\n```\n@Pesquisa\n```'

  assert.equal(
    linkChannelMentions(
      fenced,
      [{ id: 'pesquisa', displayName: 'Pesquisa', start: 8, end: 17, mode: 'reference' }],
      [],
    ),
    fenced,
  )
  assert.equal(
    linkChannelMentions(
      'hi @Ana',
      [{ id: 'x', displayName: 'Bob', start: 3, end: 7, mode: 'reference' }],
      [{ id: 'u-ana', displayName: 'Ana' }],
    ),
    'hi [@Ana](#mention:u-ana)',
  )
})

test('stored Bot chips parse with an absent mode a wake, and malformed ones dropped', () => {
  assert.deepEqual(
    parseBotMentions([
      { id: 'a', displayName: 'A', start: 0, end: 2 },
      { id: 'b', displayName: 'B', start: 3, end: 5, mode: 'reference' },
      { id: 'c', displayName: 'C', start: 'x', end: 5 },
      { id: 'd', displayName: 'D', start: 0, end: 2, mode: 'loud' },
    ]),
    [
      { id: 'a', displayName: 'A', start: 0, end: 2, mode: 'wake' },
      { id: 'b', displayName: 'B', start: 3, end: 5, mode: 'reference' },
    ],
  )
  assert.equal(parseBotMentions(undefined), undefined)
})
