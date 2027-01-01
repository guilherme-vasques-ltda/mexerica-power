import { afterEach, beforeEach, expect, test } from 'bun:test'

import {
  answer,
  body,
  click,
  find,
  refusal,
  render,
  resetServer,
  server,
  text,
  type,
  unmount,
  written,
} from './testing/dom'

// Run with: cd apps/desktop && bun test src/mexerica/saved-answers/SavedAnswers.test.tsx

const { SavedAnswers } = await import('./SavedAnswers')

const team = 't'.repeat(24)
const tab = () => render(<SavedAnswers teamId={team} />)
const search = () => body.querySelector<HTMLInputElement>('input[type=search]')!

beforeEach(resetServer)
afterEach(unmount)

test('lists each answer with its place and who kept it, read only where it must be', async () => {
  server.list = () => ({
    items: [
      answer(),
      answer({
        id: 'a2',
        question: 'How do I greet?',
        options: [],
        answer: { text: 'By first name' },
        scope: 'team',
        canManage: false,
        keptBy: { userId: 'other', name: 'Marina' },
      }),
    ],
    paused: false,
  })
  await tab()
  expect(text()).toContain('Nina · Kept by you on')
  expect(text()).toContain('Team · Kept by Marina on')
  expect(text()).toContain('Read only')
  expect(body.querySelectorAll('[aria-label^="Delete:"]')).toHaveLength(1)
})

test('shows what the question explained, and who rewrote the answer when it was someone else', async () => {
  const marina = { userId: 'other', name: 'Marina' }

  server.list = () => ({
    items: [
      answer({ body: 'For the blue shirt.', editedBy: marina }),
      answer({ id: 'a2', keptBy: marina, editedBy: { userId: 'me', name: 'Me' } }),
      answer({ id: 'a3', editedBy: { userId: '' } }),
      answer({ id: 'a4', keptBy: marina, editedBy: marina }),
    ],
    paused: false,
  })
  await tab()
  const rows = [...body.querySelectorAll('li')].map((row) => row.textContent ?? '')

  expect(rows[0]).toContain('Details: For the blue shirt.')
  expect(rows[0]).toContain('· Changed by Marina')
  expect(rows[1]).toContain('· Changed by you')
  expect(rows[2]).toContain('· Changed by someone else')
  expect(rows[3]).not.toContain('Changed by')
  await type(search(), 'blue shirt')
  expect(body.querySelectorAll('li')).toHaveLength(1)
})

test('loading, failed with retry, empty and an older server are different', async () => {
  server.list = () => new Promise(() => {})
  await tab()
  expect(body.querySelector('[aria-busy=true]')).not.toBeNull()
  await unmount()

  let fail = true

  server.list = () => {
    if (fail) throw refusal('internal')

    return { items: [], paused: false }
  }
  await tab()
  expect(body.querySelector('[role=alert]')?.textContent).toContain('Could not load saved answers.')
  fail = false
  await click('Retry')
  expect(text()).toContain('No saved answers')
  await unmount()

  server.offered = () => false
  await tab()
  expect(text()).toBe('')
})

test('a search with no match says so, and clearing it brings the list back', async () => {
  await tab()
  await type(search(), 'zzz')
  expect(text()).toContain('Nothing found')
  await click('Clear filter')
  expect(text()).toContain('Show the chart')
})

test('paused memory says so and leaves only deleting', async () => {
  server.list = () => ({ items: [answer()], paused: true })
  await tab()
  expect(text()).toContain('Memory is paused')
  expect(body.querySelector('[aria-label^="Change:"]')).toBeNull()
  find('Delete: What size do I ask for?')
})

test('deleting asks first and says the Agent asks again', async () => {
  await tab()
  await click('Delete: What size do I ask for?')
  expect(text()).toContain(
    '“Show the chart” stops applying. Nina asks again: What size do I ask for?',
  )
  expect(written()).toEqual([])
  await click('Delete answer')
  expect(written()).toEqual([['remove', team, 'a1']])
})

test('changing an option and moving it to the team sends both with the version', async () => {
  await tab()
  await click('Change: What size do I ask for?')
  await click('Ask the size')
  await click('Team')
  await click('Save answer')
  expect(written()).toEqual([
    [
      'change',
      team,
      'a1',
      { version: 1, answer: { choices: ['Ask the size'] }, where: { scope: 'team' } },
    ],
  ])
})

test('a written answer is changed as text, up to 280 characters', async () => {
  server.list = () => ({
    items: [answer({ options: [], answer: { text: 'By first name' } })],
    paused: false,
  })
  await tab()
  await click('Change: What size do I ask for?')
  const field = body.querySelector('textarea')!

  expect(field.getAttribute('maxlength')).toBe('280')
  await type(field, 'With the full name')
  await click('Save answer')
  expect(written()[0]?.[3]).toEqual({ version: 1, answer: { text: 'With the full name' } })
})
