import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'

const dom = new Window({ url: 'https://nuphos.ai/' })

Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  navigator: dom.navigator,
})

const { botChipOf, botMentionChip, sentBotMentions, setBotMentionMode } =
  await import('./composerBotMentions')
const { mentionedMembers, optionChip } = await import('./composerMentionChips')
const { insertTextIntoEditor, readEditorContent, readEditorText, restoreEditorText } =
  await import('./composerSerialize')

import type { AgentConversation } from '../../../api'

function editor(...nodes: (Node | string)[]) {
  const el = document.createElement('div')

  el.append(...nodes)

  return el as unknown as HTMLDivElement
}

const session = (sessionId: string, title: string) =>
  ({ kind: 'session', session: { sessionId, title } as AgentConversation }) as const

test('a chat Bot is a chip with its id and a mode only where the server takes modes', () => {
  const plain = optionChip(session('berga', 'Berga'), 'team', ['berga'])
  const chip = optionChip(session('berga', ' Berga '), 'team', ['berga'], 'reference')

  assert.equal(botChipOf(plain), null)
  assert.equal(plain.textContent, '@Berga')
  assert.deepEqual(botChipOf(chip), { id: 'berga', displayName: 'Berga', mode: 'reference' })
  assert.equal(chip.textContent, '@Berga')
  assert.equal(chip.getAttribute('aria-haspopup'), 'menu')
  // Another chat's Bot stays its link chip, whatever the mode.
  assert.equal(botChipOf(optionChip(session('other', 'Other'), 'team', ['berga'], 'wake')), null)
})

test('a chip changes mode in place, with its look and what it reads as', () => {
  const chip = botMentionChip('pesquisa', 'Pesquisa')

  assert.equal(chip.querySelector('svg'), null)
  setBotMentionMode(chip, 'reference')
  assert.equal(botChipOf(chip)?.mode, 'reference')
  assert.ok(chip.querySelector('svg'))
  assert.equal(chip.getAttribute('aria-label'), 'Mention Pesquisa as context only')
  setBotMentionMode(chip, 'wake')
  assert.equal(chip.querySelector('svg'), null)
  assert.equal(chip.getAttribute('aria-label'), 'Wake Pesquisa')
})

test('the editor reads its text and each chip’s place in it, as one walk', () => {
  const el = editor(
    document.createElement('div'),
    botMentionChip('berga', 'Berga'),
    ', revise o que o ',
    botMentionChip('pesquisa', 'Pesquisa', 'reference'),
    ' respondeu e o ',
    botMentionChip('pesquisa', 'Pesquisa'),
    ' 👋',
  )
  const content = readEditorContent(el)

  assert.equal(content.text, readEditorText(el))
  assert.equal(content.text, '@Berga, revise o que o @Pesquisa respondeu e o @Pesquisa 👋')
  assert.deepEqual(
    content.botMentions.map(({ id, start, end, mode }) => [id, start, end, mode]),
    [
      ['berga', 0, 6, 'wake'],
      ['pesquisa', 23, 32, 'reference'],
      ['pesquisa', 47, 56, 'wake'],
    ],
  )
  // People's chips are read as before, and Bot chips are none of them.
  assert.deepEqual(mentionedMembers(el), [])
})

test('a send carries chips against the trimmed text, and only the editor’s own message', () => {
  const el = editor('  ', botMentionChip('pesquisa', 'Pesquisa', 'reference'), ' ok  ')
  const content = readEditorContent(el)

  assert.deepEqual(sentBotMentions(content, '@Pesquisa ok'), [
    { id: 'pesquisa', displayName: 'Pesquisa', mode: 'reference', start: 0, end: 9 },
  ])
  // A seed sent outright is another message: the editor's chips are not its.
  assert.equal(sentBotMentions(content, 'something else'), null)
  assert.deepEqual(sentBotMentions(readEditorContent(editor('plain')), 'plain'), [])
})

test('a draft restores each chip in its mode and place, around links and plain words', () => {
  const el = editor()
  const text = 'see https://nuphos.ai/teams/t/agent/x and @Pesquisa\n@Berga'

  restoreEditorText(el, text, 0, [
    { id: 'pesquisa', displayName: 'Pesquisa', start: 42, end: 51, mode: 'reference' },
    { id: 'berga', displayName: 'Berga', start: 52, end: 58, mode: 'wake' },
    // Stale: no longer reads as its name there, so its words stay words.
    { id: 'ghost', displayName: 'Ghost', start: 0, end: 4, mode: 'reference' },
  ])
  const content = readEditorContent(el)

  assert.equal(content.text, text)
  assert.deepEqual(
    content.botMentions.map(({ id, mode }) => [id, mode]),
    [
      ['pesquisa', 'reference'],
      ['berga', 'wake'],
    ],
  )
  restoreEditorText(el, 'no chips here', 0)
  assert.deepEqual(readEditorContent(el), {
    text: 'no chips here',
    botMentions: [],
    memberMentions: [],
  })
})

test('a failed post comes back into the editor with its chips', () => {
  const el = editor('draft so far')

  insertTextIntoEditor(el, '@Pesquisa found it', {
    appendToEnd: true,
    botMentions: [{ id: 'pesquisa', displayName: 'Pesquisa', start: 0, end: 9, mode: 'reference' }],
  })
  const content = readEditorContent(el)

  assert.equal(content.text, 'draft so far @Pesquisa found it')
  assert.deepEqual(
    content.botMentions.map(({ start, end, mode }) => [start, end, mode]),
    [[13, 22, 'reference']],
  )
})

test('a mixed failed post restores human chips and keeps Bot modes at their new offsets', () => {
  const el = editor('new draft')

  insertTextIntoEditor(el, '@Ana and @Pesquisa', {
    appendToEnd: true,
    memberMentions: [{ id: 'u1', displayName: 'Ana', start: 0, end: 4 }],
    botMentions: [{ id: 'b1', displayName: 'Pesquisa', start: 9, end: 18, mode: 'reference' }],
  })
  assert.deepEqual(mentionedMembers(el), [{ id: 'u1', displayName: 'Ana' }])
  assert.deepEqual(readEditorContent(el), {
    text: 'new draft @Ana and @Pesquisa',
    memberMentions: [{ id: 'u1', displayName: 'Ana', start: 10, end: 14 }],
    botMentions: [{ id: 'b1', displayName: 'Pesquisa', start: 19, end: 28, mode: 'reference' }],
  })
})
