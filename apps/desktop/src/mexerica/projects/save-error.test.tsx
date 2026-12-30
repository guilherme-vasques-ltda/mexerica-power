// What a failed project save says, through the real toast and the messages the main process sends.
import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'

import { buildAtlasError } from '../../../electron/atlas/error.ts'

import { addNote, dropNote, editNote, ProjectError } from './client'
import { projectSaveFailed } from './save-error'

const { toast, toastManager } = await import('../../components/ui/toast')
const shown: string[] = []

toastManager.add = (options) => {
  shown.push([options.title, options.description].filter(Boolean).join(' / '))

  return ''
}
beforeEach(() => {
  shown.length = 0
})

/** A refusal as the main process hands it over: the server's code and words inside the message. */
const refusal = (status: number, code: string, words: string) =>
  new ProjectError(buildAtlasError(words, code).message, status, code)

test('a save nobody answered says so, once', () => {
  projectSaveFailed(new ProjectError('Projects unavailable', 0))
  assert.deepEqual(shown, ['Could not save the project / Try again in a moment.'])
})

test('a refusal keeps the reason the server gave, alone', () => {
  projectSaveFailed(refusal(400, 'project_member_unknown', 'Everyone listed must be in the team'))
  projectSaveFailed(refusal(404, 'project_not_found', 'Project not found'))
  assert.deepEqual(shown, [
    'Could not save the project / Everyone listed must be in the team',
    'Could not save the project / This project is no longer available.',
  ])
})

test('a note that is gone comes with the code of a missing project, and is not told as one', () => {
  toast.apiError(
    'Could not remove the note',
    refusal(404, 'project_not_found', 'Project not found'),
  )
  assert.deepEqual(shown, ['Could not remove the note / Project not found'])
})

test('a project changed elsewhere still says to open it again, once', () => {
  projectSaveFailed(refusal(409, 'project_changed', 'The project changed elsewhere'))
  assert.deepEqual(shown, [
    'Someone else changed this project. Open it again to see the changes before saving.',
  ])
})

test('a note with a repeated text, or changed first, says what to do, not the server words', async () => {
  const words = 'Duplicate, forgotten or changed project note'
  const answer = {
    ok: false,
    status: 409,
    code: 'conflict',
    message: refusal(409, 'conflict', words).message,
  }
  const saved = { id: 'n', version: 1, kind: 'note', text: 'x' } as Parameters<typeof editNote>[2]
  const before = globalThis.window

  globalThis.window = { api: { mexericaProjects: () => Promise.resolve(answer) } } as never
  try {
    for (const write of [
      () => addNote('t', 'p', { kind: 'note', text: 'x' }),
      () => editNote('t', 'p', saved, { kind: 'note', text: 'y' }),
      () => dropNote('t', 'p', saved),
    ])
      await write().catch((error: unknown) => toast.apiError('Not saved', error))
  } finally {
    globalThis.window = before
  }
  const changed =
    'Not saved / This note changed, or this text is already in the project. Check the list and try again.'

  assert.deepEqual(shown, [
    'Not saved / This text was already saved or forgotten in this project. Change it to save it again.',
    changed,
    changed,
  ])
})
