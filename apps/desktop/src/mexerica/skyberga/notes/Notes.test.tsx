// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type {
  AppNote,
  NotesCommand,
  NotesReply,
  NotesState,
} from '../../../../shared/mexerica/skyberga-notes.ts'

const dom = new Window({
  settings: { navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } },
})
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { createNotesBridge } = await import('../../../../electron/preload-parts/skyberga-notes.ts')
const { NotesList } = await import('./NotesList')

const MAIL = { bundleId: 'com.apple.mail', name: 'Mail' }
const SLACK = { bundleId: 'com.tinyspeck.slackmacgap', name: 'Slack' }
const NOTE: AppNote = { app: MAIL, text: 'Sign it: Best, Ana.' }
const HINT = 'The AI only gets the note of the app being used.'
const SECRET = 'It has a password or a code. Take that part out to save.'
const roots: ReturnType<typeof createRoot>[] = []

afterEach(async () => {
  for (const root of roots.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

const settle = async () => {
  for (let turn = 0; turn < 12; turn++) await Promise.resolve()
}

/** The screen over the real preload, with main answering from `answer`. */
async function mount(
  first: Partial<NotesState>,
  answer: (command: NotesCommand) => NotesReply | undefined = () => undefined,
) {
  const state: NotesState = { vault: 'ready', list: [], removed: null, ...first }
  const asked: NotesCommand[] = []
  const bridge = createNotesBridge({
    async invoke(_channel, command) {
      const said = command as NotesCommand

      if (said.type !== 'state') asked.push(said)

      return answer(said) ?? { ok: true, state }
    },
  })
  const el = dom.document.createElement('div')

  dom.document.body.append(el)
  const root = createRoot(el as unknown as HTMLElement)

  roots.push(root)
  await act(async () => {
    root.render(createElement(NotesList, { bridge }))
    await settle()
  })
  const body = dom.document.body as unknown as HTMLElement
  const button = (name: string) =>
    [...body.querySelectorAll('button')].find(
      (one) => one.textContent.trim() === name || one.getAttribute('aria-label') === name,
    )

  return {
    asked,
    body,
    button,
    click: (name: string) =>
      act(async () => {
        const found =
          button(name) ??
          [...body.querySelectorAll<HTMLElement>('[role=menuitem]')].find(
            (one) => one.textContent.trim() === name,
          )

        assert.ok(found, `no button ${name}`)
        found.click()
        await settle()
      }),
    type: (text: string) =>
      act(async () => {
        const field = body.querySelector('textarea')!

        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field) as object, 'value')!.set!.call(
          field,
          text,
        )
        field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
        await settle()
      }),
  }
}

test('with no note it says what one is for, and a new one needs an app and a text', async () => {
  const { body, button, click, type, asked } = await mount({}, (command) =>
    command.type === 'pick'
      ? { ok: true, state: { vault: 'ready', list: [], removed: null }, picked: MAIL }
      : undefined,
  )

  assert.match(body.textContent, /No notes.*Tell Skyberga how to do things in an app/)
  assert.ok(!body.textContent.includes(HINT))
  await click('New note')
  assert.match(body.textContent, /A note does not change what I ask you before doing something\./)
  await type('Sign it: Best, Ana.')
  assert.equal(button('Save')?.disabled, true)
  await click('Choose app')
  assert.equal(button('Save')?.disabled, false)
  await click('Save')
  assert.deepEqual(asked, [
    { type: 'pick' },
    { type: 'save', app: MAIL, text: 'Sign it: Best, Ana.' },
  ])
  assert.equal(body.querySelector('textarea'), null)
})

test('a password is refused under the text, and nothing is saved until it changes', async () => {
  const { body, button, click, type } = await mount({ list: [NOTE] }, (command) =>
    command.type === 'save' ? { ok: false, problem: 'secret' } : undefined,
  )

  assert.ok(body.textContent.includes(HINT))
  await click('More options: Mail')
  await click('Edit')
  assert.equal(body.querySelector('textarea')?.value, NOTE.text)
  await type('The password is Moon#4827')
  await click('Save')
  assert.equal(body.querySelector('[role=alert]')?.textContent, SECRET)
  assert.equal(body.querySelector('textarea')?.getAttribute('aria-invalid'), 'true')
  assert.equal(button('Save')?.disabled, true)
  await type('Sign it: Ana')
  assert.equal(body.querySelector('[role=alert]'), null)
  assert.equal(button('Save')?.disabled, false)
})

test('an app that has a note, or that Skyberga leaves alone, is not taken', async () => {
  let next: NotesReply | undefined
  const state = { vault: 'ready' as const, list: [NOTE], removed: null }
  const { body, click, type, button } = await mount(state, (command) =>
    command.type === 'pick' ? next : undefined,
  )
  const alert = () => body.querySelector('[role=alert]')?.textContent

  await click('New note')
  await type('Be brief')
  next = { ok: true, state, picked: MAIL }
  await click('Choose app')
  assert.equal(alert(), 'There is already a note for Mail. Edit that one.')
  next = { ok: false, problem: 'protected', app: 'Passwords' }
  await click('Choose app')
  assert.equal(alert(), 'I never read or act in Passwords, so it takes no note.')
  assert.equal(button('Save')?.disabled, true)
  next = { ok: true, state, picked: SLACK }
  await click('Choose app')
  assert.equal(alert(), undefined)
  assert.equal(button('Save')?.disabled, false)
})

test('an erased note can be put back, from the list and from the editor', async () => {
  const removed = { vault: 'ready' as const, list: [], removed: NOTE }
  const { body, click, asked } = await mount({ list: [NOTE] }, (command) =>
    command.type === 'remove' ? { ok: true, state: removed } : undefined,
  )

  await click('More options: Mail')
  await click('Delete')
  assert.match(
    body.querySelector('[role=status]')?.textContent ?? '',
    /I deleted the note for Mail/,
  )
  await click('Undo')
  assert.equal(body.querySelector('[role=status]'), null)
  await click('More options: Mail')
  await click('Edit')
  await click('Delete note')
  assert.equal(body.querySelector('textarea'), null)
  assert.deepEqual(asked, [
    { type: 'remove', bundleId: MAIL.bundleId },
    { type: 'restore' },
    { type: 'remove', bundleId: MAIL.bundleId },
  ])
})

test('a file that was changed is not used, and a computer with no notes shows nothing', async () => {
  const broken = await mount({ vault: 'unreadable' })

  assert.match(broken.body.textContent, /I could not open your notes/)
  await broken.click('Delete all and start over')
  assert.deepEqual(broken.asked, [{ type: 'startOver' }])
  dom.document.body.innerHTML = ''
  const el = dom.document.createElement('div')
  const root = createRoot(el as unknown as HTMLElement)

  roots.push(root)
  await act(async () => {
    root.render(createElement(NotesList, { bridge: async () => null }))
    await settle()
  })
  assert.equal(el.innerHTML, '')
})
