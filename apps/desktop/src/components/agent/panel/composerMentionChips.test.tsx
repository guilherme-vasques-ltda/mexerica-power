// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'

import { mentionedModelHint, MODEL_HINT_ATTR, modelChip } from '../../../mexerica/mention/modelHint'
import { readReviewDraft, restoreReviewDraft } from '../../../mexerica/mention/reviewerDraft'

import {
  claimComposerDrafts,
  clearComposerDrafts,
  loadComposerDraft,
  saveComposerDraft,
} from './composerDrafts'
import { nameChip, optionChip } from './composerMentionChips'
import { insertTextIntoEditor, readEditorText, restoreEditorText } from './composerSerialize'
import { mentionedChipOffsets } from './draftMentionSpans'
import { mentionedChips, mentionedMembers } from './messageMentionText'

import type { AgentConversation } from '../../../api'

const dom = new Window({ url: 'https://nuphos.ai/' })

Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  NodeFilter: dom.NodeFilter,
})

const session = (sessionId: string, title: string) =>
  ({ kind: 'session', session: { sessionId, title } as AgentConversation }) as const

test("a chat's own agent is named, as a person is", () => {
  const chip = optionChip(session('bot-a', 'Release notes'), 'team', ['bot-a'])

  assert.equal(chip.textContent, '@Release notes')
})

test('another Bot is its link chip, not a raw URL or a bare name', () => {
  const chip = optionChip(session('bot-b', 'Sign-in helper'), 'team', ['bot-a'])

  assert.notEqual(chip.textContent, '@Sign-in helper')
  assert.ok(!chip.textContent?.includes('https://'))
  assert.ok(chip.outerHTML.includes('/teams/team/agent/bot-b'))
})

test('restoring a draft with mentions recreates teammate mention chips', () => {
  const editor = dom.document.createElement('div') as unknown as HTMLDivElement
  const mentions = [{ id: 'u-mei', displayName: 'Mei Chen' }]

  insertTextIntoEditor(editor, 'Oi @Mei Chen, veja isso', { appendToEnd: true, mentions })
  assert.equal(readEditorText(editor), 'Oi @Mei Chen, veja isso')
  assert.deepEqual(mentionedMembers(editor), mentions)
})

test('reopening a group draft preserves call and reference for Agents with the same name', () => {
  const mentions = [
    { id: 'agent:wake:first', displayName: 'Review' },
    { id: 'agent:reference:second', displayName: 'Review' },
  ]
  const editor = dom.document.createElement('div') as unknown as HTMLDivElement
  const key = 'group:agent-modes'
  const storage = dom.localStorage

  claimComposerDrafts('user', storage)
  saveComposerDraft(
    key,
    {
      text: 'Ask @Review then cite @Review',
      filePaths: [],
      folderPaths: [],
      mentions,
      mentionSpans: [
        { ...mentions[0]!, offset: 4 },
        { ...mentions[1]!, offset: 22 },
      ],
    },
    storage,
  )
  const reopened = loadComposerDraft(key, storage)

  restoreEditorText(editor, reopened?.text ?? '', 0, reopened?.mentions, reopened?.mentionSpans)
  assert.deepEqual(mentionedChips(editor), mentions)
  assert.equal(
    editor.querySelector('[data-mention-user-id="agent:reference:second"]')?.getAttribute('title'),
    'Mention only',
  )
})

test('draft restoration preserves distinct IDs for teammates sharing a display name and across reload', () => {
  const dupes = [
    { id: 'u-alex-1', displayName: 'Alex' },
    { id: 'u-alex-2', displayName: 'Alex' },
  ]
  const editor = dom.document.createElement('div') as unknown as HTMLDivElement

  insertTextIntoEditor(editor, 'Ask @Alex then @Alex', { appendToEnd: true, mentions: dupes })
  assert.deepEqual(mentionedMembers(editor), dupes)

  const storage = new Map<string, string>()
  const fakeStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
    removeItem: (key: string) => {
      storage.delete(key)
    },
  }

  claimComposerDrafts('user', fakeStorage)
  saveComposerDraft(
    'team:session',
    {
      text: readEditorText(editor),
      filePaths: [],
      folderPaths: [],
      mentions: mentionedMembers(editor),
    },
    fakeStorage,
  )
  const reloaded = loadComposerDraft('team:session', fakeStorage)

  assert.deepEqual(reloaded?.mentions, dupes)
  const restoredEditor = dom.document.createElement('div') as unknown as HTMLDivElement

  restoreEditorText(restoredEditor, reloaded?.text ?? '', 0, reloaded?.mentions)
  assert.equal(readEditorText(restoredEditor), 'Ask @Alex then @Alex')
  assert.deepEqual(mentionedMembers(restoredEditor), dupes)

  const pastedDraft = 'Ask @Alex\n```pasted-text\nblock\n```\nand @Alex'
  const pastedEditor = dom.document.createElement('div') as unknown as HTMLDivElement

  restoreEditorText(pastedEditor, pastedDraft, 0, dupes)
  assert.deepEqual(mentionedMembers(pastedEditor), dupes)

  const fencedPastedDraft = 'Ask @Alex\n```ts\n```pasted-text\nblock\n```\n@Alex\n```\nand @Alex'
  const fencedPastedEditor = dom.document.createElement('div') as unknown as HTMLDivElement

  restoreEditorText(fencedPastedEditor, fencedPastedDraft, 0, dupes)
  assert.deepEqual(mentionedMembers(fencedPastedEditor), dupes)

  const repeatedOrder = [
    { id: 'u-sam-a', displayName: 'Sam' },
    { id: 'u-sam-b', displayName: 'Sam' },
    { id: 'u-sam-a', displayName: 'Sam' },
  ]
  const abaEditor = dom.document.createElement('div') as unknown as HTMLDivElement

  insertTextIntoEditor(abaEditor, '@Sam, @Sam, and @Sam', {
    appendToEnd: true,
    mentions: repeatedOrder,
  })
  assert.deepEqual(mentionedChips(abaEditor), repeatedOrder)
  assert.deepEqual(mentionedMembers(abaEditor), [
    { id: 'u-sam-a', displayName: 'Sam' },
    { id: 'u-sam-b', displayName: 'Sam' },
  ])
  saveComposerDraft(
    'team:aba',
    {
      text: readEditorText(abaEditor),
      filePaths: [],
      folderPaths: [],
      mentions: mentionedChips(abaEditor),
    },
    fakeStorage,
  )
  const reloadedAba = loadComposerDraft('team:aba', fakeStorage)
  const restoredAba = dom.document.createElement('div') as unknown as HTMLDivElement

  restoreEditorText(restoredAba, reloadedAba?.text ?? '', 0, reloadedAba?.mentions)
  assert.deepEqual(mentionedChips(restoredAba), repeatedOrder)

  // Preceding plain-text @Sam before selected Sam chips A, B, A stays plain text and never shifts chips.
  const plainPrefixEditor = dom.document.createElement('div') as unknown as HTMLDivElement

  plainPrefixEditor.append(
    dom.document.createTextNode('Hi @Sam please ask '),
    nameChip('Sam', 'u-sam-a'),
    dom.document.createTextNode(', '),
    nameChip('Sam', 'u-sam-b'),
    dom.document.createTextNode(' and '),
    nameChip('Sam', 'u-sam-a'),
  )
  saveComposerDraft(
    'team:aba-plain',
    {
      text: readEditorText(plainPrefixEditor),
      filePaths: [],
      folderPaths: [],
      mentions: mentionedChips(plainPrefixEditor),
      mentionSpans: mentionedChipOffsets(plainPrefixEditor),
    },
    fakeStorage,
  )
  const reloadedPlain = loadComposerDraft('team:aba-plain', fakeStorage)
  const restoredPlain = dom.document.createElement('div') as unknown as HTMLDivElement

  restoreEditorText(
    restoredPlain,
    reloadedPlain?.text ?? '',
    0,
    reloadedPlain?.mentions,
    reloadedPlain?.mentionSpans,
  )
  assert.equal(readEditorText(restoredPlain), 'Hi @Sam please ask @Sam, @Sam and @Sam')
  assert.deepEqual(mentionedChips(restoredPlain), repeatedOrder)
  assert.equal(restoredPlain.querySelectorAll('[data-mention-user-id]').length, 3)
  clearComposerDrafts(fakeStorage)
})

test('a model chip reads as @Name, keeps its model in data and removes as one node', () => {
  const editor = dom.document.createElement('div') as unknown as HTMLDivElement
  const chip = optionChip(
    {
      kind: 'model',
      model: {
        value: 'anthropic/claude-sonnet-5',
        label: 'Claude Sonnet 5',
        provider: 'Anthropic',
        runtimeId: 'rt-1',
      },
    },
    'team',
  )

  assert.equal(chip.textContent, '@Claude Sonnet 5')
  assert.equal(chip.getAttribute(MODEL_HINT_ATTR), 'anthropic/claude-sonnet-5')
  editor.replaceChildren(document.createTextNode('Use '), chip, document.createTextNode(' '))
  assert.equal(readEditorText(editor), 'Use @Claude Sonnet 5 ')
  assert.deepEqual(mentionedModelHint(editor, 'Use @Claude Sonnet 5 '), {
    model: 'anthropic/claude-sonnet-5',
    label: 'Claude Sonnet 5',
    runtimeId: 'rt-1',
  })
  assert.equal(mentionedModelHint(editor, 'Use another model '), undefined)
  assert.deepEqual(mentionedMembers(editor), [])

  // Backspace removes the contentEditable=false chip in one step.
  chip.remove()
  assert.equal(readEditorText(editor), 'Use  ')
  assert.equal(mentionedModelHint(editor), undefined)
})

test('a model chip has no runtime or engine word in its visible text', () => {
  const chip = modelChip({
    value: 'anthropic/claude-sonnet-5',
    label: 'Claude Sonnet 5',
    provider: 'Anthropic',
    runtimeId: 'rt-1',
  })

  assert.equal(chip.textContent, '@Claude Sonnet 5')
  assert.doesNotMatch(chip.textContent ?? '', /runtime|engine/i)
})

test('a cited deliverable is a link chip that sends its ids and never its title or content', () => {
  const editor = dom.document.createElement('div') as unknown as HTMLDivElement
  const project = '11111111-1111-4111-8111-111111111111'
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const chip = optionChip(
    {
      kind: 'deliverable',
      deliverable: { id, projectId: project, title: 'Plano aprovado', kind: 'plan', folder: '' },
    },
    'team',
  )

  assert.ok(!chip.textContent?.includes('https://'))
  assert.ok(!chip.textContent?.includes('Plano aprovado'))
  editor.replaceChildren(document.createTextNode('Siga '), chip, document.createTextNode(' '))
  assert.equal(
    readEditorText(editor),
    `Siga https://web.mexerica.app/teams/team/projects/${project}/deliverables/${id} `,
  )
  assert.deepEqual(mentionedMembers(editor), [])
})

test('a required review chip stays required after its draft is restored', () => {
  const editor = dom.document.createElement('div') as unknown as HTMLDivElement
  const model = {
    value: 'reviewer-b',
    label: 'Reviewer B',
    runtimeId: 'computer-b',
    provider: 'Provider',
  }

  editor.append('Review this with ', modelChip({ ...model, required: true }))
  const draft = readReviewDraft(editor)

  assert.deepEqual(draft, { model: 'reviewer-b', label: 'Reviewer B', runtimeId: 'computer-b' })
  if (!draft) throw new Error('Review pick missing')
  restoreEditorText(editor, readEditorText(editor))
  assert.equal(mentionedModelHint(editor), undefined, 'text alone carries no model')
  restoreReviewDraft(editor, draft)
  assert.deepEqual(mentionedModelHint(editor), { ...draft, required: true })
})
