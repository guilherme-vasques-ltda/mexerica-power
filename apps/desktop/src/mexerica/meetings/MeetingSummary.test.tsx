// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { buildMeetingNote } from '../../../../../packages/personal-areas/src/meeting-note'

import type { MeetingSummary } from '../../../../../packages/personal-areas/src/meeting-summary'
import type { Note, NotesReply, NotesRequest, NotesScope } from '../personal-notes/contract'
import type { MeetingLink, Reply, Request } from '../personal-tasks/contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
notifyManager.setScheduler(queueMicrotask)

const scope: NotesScope = {
  server: 'https://lab.invalid',
  teamId: 'a'.repeat(24),
  userId: '1'.repeat(24),
}
const said = 'Fechamos o pedido de janeiro. Eu envio a planilha amanhã.'
const summary: MeetingSummary = {
  title: 'Pedido de janeiro',
  summary: ['O pedido de janeiro foi fechado.'],
  decisions: [{ text: 'Pedido fechado', quote: 'Fechamos o pedido de janeiro' }],
  nextSteps: [{ text: 'Enviar a planilha', quote: 'Eu envio a planilha amanhã' }],
}
const { body: recorded } = buildMeetingNote({
  title: 'Local meeting',
  dateLabel: '22 de dez. de 2026, 10:00',
  durationMs: 600_000,
  transcriptExcerpt: said,
  transcript: [{ speaker: 'Áudio', text: said }],
})
let note: Note
let supported = true
let shared: boolean | undefined
let answer: () => Promise<NotesReply>
let asked: string[] = []
let writes = 0
const tasks: Request[] = []
const opened: string[] = []
const links = new Map<string, MeetingLink>()
let linkTasks = false
let loseReply = false
let waitForLinks: Promise<void> | undefined
const ok = (value: unknown): NotesReply => ({ ok: true, value })

async function server(_: NotesScope, request: NotesRequest): Promise<NotesReply> {
  if (request.kind === 'capability')
    return ok({ personalNotes: true, version: 1, ...(supported ? { meetingSummary: 1 } : {}) })
  if (request.kind === 'summary-computer')
    return shared === undefined ? { ok: false, status: 404 } : ok({ sharedComputer: shared })
  if (request.kind === 'summarize') {
    asked.push(request.transcript)

    return answer()
  }
  if (request.kind === 'read') return ok(structuredClone(note))
  if (request.kind !== 'apply') return ok({ notes: [{ ...note, preview: '' }] })
  const op = request.operation

  if (op.kind !== 'note.edit' || op.baseRev !== note.rev)
    return { ok: false, status: 409, code: 'personal_notes_conflict' }
  writes += 1
  note = { ...note, ...op.fields, rev: note.rev + 1 }

  return ok({ id: note.id, rev: note.rev })
}

Object.assign(dom, {
  api: {
    apiUrlSync: () => scope.server,
    mexericaPersonalNotes: server,
    mexericaPersonalTasks: async (_: unknown, request: Request): Promise<Reply> => {
      if (request.kind === 'capability')
        return ok({ personalTasks: true, version: 1, features: linkTasks ? ['meetingTasks'] : [] })
      if (request.kind === 'meeting-links') {
        assert.equal(request.noteId, note.id)
        await waitForLinks

        return ok([...links.values()])
      }
      tasks.push(request)
      if (request.kind === 'apply' && request.operation.kind === 'item.create') {
        const step = request.operation.meetingStep

        if (step)
          links.set(step.stepId, {
            stepId: step.stepId,
            taskId: request.operation.id,
            deleted: false,
          })
      }
      if (loseReply) return { ok: false, status: 0 }

      return ok({ revision: 1 })
    },
  },
})
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { PersonalNotesPage } = await import('../personal-notes/PersonalNotesPage')
const { askNote } = await import('../personal-notes/openNote')
const { summarizeMeetingNote } = await import('./meetingSummaryStore')
const container = dom.document.createElement('div')

dom.document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined
let count = 0
const page = dom.document.body

async function settle() {
  for (let round = 0; round < 8; round += 1)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
}
async function open() {
  root = createRoot(container as unknown as Element)
  await act(() =>
    root?.render(<PersonalNotesPage scope={scope} onOpenTask={(id) => opened.push(id)} />),
  )
  await settle()
  await act(() => askNote(scope.teamId, note.id))
  await settle()
}
const fieldFor = (label: string) => {
  const field = [...page.querySelectorAll('textarea')].find(
    (input) => input.getAttribute('aria-label') === label,
  )

  assert.ok(field, `missing field ${label}`)

  return field
}
const text = () => fieldFor('Note text').value
const button = (label: string) =>
  [...page.querySelectorAll('button')].find(
    (el) => el.textContent?.trim() === label || el.getAttribute('aria-label') === label,
  )
const press = async (label: string) => {
  const found = button(label)

  assert.ok(found, `missing button ${label}`)
  await act(async () => {
    found.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  await settle()
}
const write = async (value: string) => {
  const area = fieldFor('Note text')
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(area), 'value')?.set

  await act(() => {
    setter?.call(area, value)
    area.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

function held() {
  let release = (_: NotesReply) => {}

  answer = () =>
    new Promise((resolve) => {
      release = resolve
    })

  return async (reply: NotesReply) => {
    release(reply)
    await settle()
  }
}

beforeEach(async () => {
  await act(() => root?.unmount())
  root = undefined
  queryClient.clear()
  const at = new Date().toISOString()

  count += 1
  note = {
    id: `note-${String(count)}`,
    rev: 1,
    title: 'Local meeting',
    body: recorded,
    category: 'meetings',
    createdAt: at,
    updatedAt: at,
  }
  supported = true
  shared = undefined
  asked = []
  writes = 0
  tasks.length = 0
  opened.length = 0
  links.clear()
  linkTasks = false
  loseReply = false
  waitForLinks = undefined
  answer = () => Promise.resolve(ok({ summary }))
})

test('fills the open note alone, above the transcript, and names it', async () => {
  const reply = held()
  const done = summarizeMeetingNote(scope, note)

  await open()
  assert.match(page.textContent ?? '', /Creating the summary…/)
  await reply(ok({ summary }))
  await done
  assert.equal(asked[0]?.includes(said), true)
  const transcript = page.querySelector('details')

  assert.equal(transcript?.querySelector('summary')?.textContent, 'Transcript')
  assert.equal(transcript?.hasAttribute('open'), false)
  assert.ok(transcript?.textContent?.includes(said))
  assert.match(page.textContent ?? '', /Summary\n- O pedido/)
  await press('Edit')
  assert.match(text(), /Summary\n- O pedido[\s\S]+Decisions\n- Pedido fechado\n {2}“Fechamos/)
  assert.ok(text().indexOf('Next steps') < text().indexOf('Transcript\n'))
  assert.doesNotMatch(text(), /Transcript excerpt/)
  assert.equal(fieldFor('Title').value, 'Pedido de janeiro')
})

test('text the person changed waits for their click and keeps every word', async () => {
  const reply = held()
  const done = summarizeMeetingNote(scope, note)

  await open()
  await press('Edit')
  await write(`${recorded}\nMinha observação`)
  await reply(ok({ summary }))
  await done
  assert.doesNotMatch(text(), /Decisions/)
  await press('Add summary')
  assert.match(text(), /Decisions/)
  assert.match(text(), /Minha observação$/)
})

test('a note nobody has open is filled on the server, once', async () => {
  await summarizeMeetingNote(scope, note)
  assert.equal(writes, 1)
  assert.match(note.body, /Next steps\n- Enviar a planilha/)
})

test('a note changed elsewhere is not written over; it offers the summary when opened', async () => {
  const before = { ...note }

  note = { ...note, rev: 2, body: `${recorded}\nMudou no celular` }
  await summarizeMeetingNote(scope, before)
  assert.equal(writes, 0)
  await open()
  assert.ok(button('Add summary'))
})

test('without an AI it says what to connect, and asks again only on a click', async () => {
  answer = () => Promise.resolve({ ok: false, status: 409, code: 'meeting_summary_no_model' })
  await summarizeMeetingNote(scope, note)
  await open()
  assert.match(page.textContent ?? '', /connect Mexerica AI, Claude or an API key/)
  assert.equal(asked.length, 1)
  answer = () => Promise.resolve(ok({ summary }))
  await press('Try again')
  await press('Edit')
  assert.match(text(), /Decisions/)
})

test('a recording with nothing to summarize leaves the note as it was', async () => {
  answer = () =>
    Promise.resolve(ok({ summary: { title: '', summary: [], decisions: [], nextSteps: [] } }))
  await summarizeMeetingNote(scope, note)
  await open()
  assert.match(page.textContent ?? '', /nothing to summarize/)
  await press('Edit')
  assert.equal(text(), recorded)
})

test('an older server shows no summary button, and a plain note never does', async () => {
  supported = false
  await open()
  assert.equal(button('Create summary'), undefined)
  await act(() => root?.unmount())
  queryClient.clear()
  supported = true
  note = { ...note, id: `${note.id}-b`, body: 'Lista de compras' }
  await open()
  assert.equal(button('Create summary'), undefined)
})

test('says before anything is sent that a shared computer may read it, and only then', async () => {
  const line = /may go to Claude on a shared computer/

  for (const [value, said] of [
    [true, true],
    [false, false],
    [undefined, false],
  ] as const) {
    shared = value
    await open()
    assert.ok(button('Create summary'))
    assert.equal(line.test(page.textContent ?? ''), said)
    assert.equal(asked.length, 0)
    await act(() => root?.unmount())
    queryClient.clear()
  }
})

test('an older server can still create a task from a step without sending a link', async () => {
  await open()
  await press('Create summary')
  assert.equal(tasks.length, 0)
  assert.match(
    page.querySelector('section[aria-label="Next steps"]')?.textContent ?? '',
    /“Eu envio a planilha amanhã”/,
  )
  await press('Create task')
  assert.equal(tasks.length, 1)
  const [request] = tasks

  assert.ok(request?.kind === 'apply' && request.operation.kind === 'item.create')
  assert.equal(request.operation.meetingStep, undefined)
  assert.equal(request.operation.fields.title, 'Enviar a planilha')
  assert.match(request.operation.fields.notes ?? '', /Eu envio a planilha amanhã/)
  assert.equal(button('Task created')?.disabled, true)
})

test('checks a lost creation reply and opens the exact tasks after reopening', async () => {
  linkTasks = true
  note.body = `${recorded}\n\nNext steps\n- Enviar proposta\n  “Cliente A”\n- Enviar proposta\n  “Cliente B”`
  await open()
  const held = Promise.withResolvers<void>()

  waitForLinks = held.promise
  loseReply = true
  await press('Create task: Enviar proposta “Cliente A”')
  assert.equal(button('Checking task creation…')?.disabled, true)
  assert.equal(tasks.length, 1)
  await act(() => held.resolve())
  await settle()
  await press('Open task: Enviar proposta “Cliente A”')
  await press('Create task: Enviar proposta “Cliente B”')
  await act(() => root?.unmount())
  queryClient.clear()
  await open()
  await press('Open task: Enviar proposta “Cliente B”')
  assert.deepEqual(
    opened,
    [...links.values()].map(({ taskId }) => taskId),
  )
  assert.equal(tasks.length, 2)
  assert.equal(links.size, 2)
})

test('a deleted task is recreated only after explicit confirmation', async () => {
  linkTasks = true
  note.body = `${recorded}\n\nNext steps\n- Enviar proposta\n  “Cliente A”`
  await open()
  await press('Create task')
  const [old] = links.values()

  assert.ok(old)
  links.set(old.stepId, { ...old, deleted: true })
  await act(() => root?.unmount())
  queryClient.clear()
  await open()
  assert.equal(button('Create task'), undefined)
  await press('Recreate task')
  await press('Cancel')
  assert.equal(tasks.length, 1)
  await press('Recreate task')
  await act(async () => {
    const confirm = page.querySelector<HTMLButtonElement>('[role="alertdialog"] button:last-child')

    assert.ok(confirm)
    confirm.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  await settle()
  assert.equal(tasks.length, 2)
  const recreated = tasks[1]

  assert.ok(recreated?.kind === 'apply' && recreated.operation.kind === 'item.create')
  assert.equal(recreated.operation.meetingStep?.replaceTaskId, old.taskId)
  assert.notEqual(recreated.operation.id, old.taskId)
})
