// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { expect, test } from 'bun:test'

import { BERGA_SOURCE } from '../../berga/marker'
import { TICKET_TTL_MS } from '../../bot-storage/ticket'

import { consulta } from './consulta-fixture'

import type { Live } from './consulta-scope-fixture'

const SENT = Date.parse('2026-12-28T21:05:00Z') // 18:05 in São Paulo
const CHECK_IN = Date.parse('2026-12-29T12:06:00Z') // next day, 09:06 in São Paulo
const QUEUED_UNTIL = Date.parse('2026-12-29T13:30:00Z')
const EXPIRES = Date.parse('2026-12-29T15:00:00Z')
const QUESTION =
  'Revise só o critério de retirada da feira de sábado. O texto assume que a banca recebe 20 cestas até as 9h.'
const PURPOSE = 'Encontrar uma suposição que o cronograma da feira precisa confirmar.'
const SELECTION = 'Confirme o horário de entrega com a equipe da banca.'
const ANSWER = `A disponibilidade da equipe é a principal premissa. ${SELECTION}`

function fixture() {
  let now = SENT
  const scope = {
    userId: randomUUID(),
    teamId: randomUUID(),
    projectId: randomUUID(),
    originId: randomUUID(),
    stepId: randomUUID(),
    recipientId: randomUUID(),
    linkId: randomUUID(),
    channel: randomUUID(),
    epoch: randomUUID(),
  }
  const file = {
    id: randomUUID(),
    version: 'segunda-revisao',
    audience: scope.recipientId,
    bytes: 412,
    operation: 'get' as const,
    expiresAt: EXPIRES,
  }
  const state: Live = {
    scope,
    origin: {
      userId: scope.userId,
      teamId: scope.teamId,
      sessionId: scope.originId,
      title: 'Revisão da feira',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(SENT),
      lastActiveAt: new Date(SENT),
      metadata: { source: BERGA_SOURCE },
    },
    member: true,
    insideBoundary: true,
    authorizedRoom: true,
    paused: false,
    revoked: false,
    linkExpiresAt: EXPIRES,
    stage: 'running',
    file,
  }
  const lab = consulta(
    () => now,
    () => state,
    SENT,
  )
  const advance = (at: number) => {
    now = at
  }
  const person = { userId: scope.userId, human: true }
  const recipient = scope.recipientId
  const approve = (withFile = false) => {
    const preview = lab.preview(QUESTION, PURPOSE, EXPIRES, withFile ? file : undefined)

    if (!preview) throw new Error('Fixture preview refused')
    const approved = lab.approve(preview.id, person)

    if (!approved) throw new Error('Fixture approval refused')

    return approved.requestId
  }

  return { lab, state, person, recipient, file, advance, approve }
}

test('Dots fetches the approved excerpt the next morning and returns one late answer to its original step', () => {
  const { lab, state, approve, person, recipient, advance } = fixture()
  const requestId = approve()

  expect(lab.queuedUntil()).toBe(QUEUED_UNTIL)
  advance(CHECK_IN)
  state.stage = 'done'
  expect(lab.pickup(requestId, randomUUID())).toBeUndefined()
  expect(lab.pickup(requestId, recipient)).toEqual({ requestId, text: QUESTION, purpose: PURPOSE })
  expect(lab.respond(requestId, recipient, 'x'.repeat(8_001))).toBe('refused')
  expect(lab.respond(requestId, recipient, ANSWER)).toBe('late')
  expect(lab.respond(requestId, recipient, ANSWER)).toBe('duplicate')
  expect(lab.respond(requestId, recipient, 'Outra resposta')).toBe('conflict')
  expect(lab.history()).toEqual([
    {
      requestId,
      originId: state.scope.originId,
      stepId: state.scope.stepId,
      arrivedAt: CHECK_IN,
      kind: 'late',
      text: ANSWER,
    },
  ])
  expect(lab.proposeMemory(requestId, 'Outra informação')).toBeUndefined()
  expect(lab.proposeMemory(requestId, SELECTION)).toEqual({
    state: 'proposal',
    requestId,
    originId: state.scope.originId,
    source: recipient,
    selected: SELECTION,
    receivedAt: new Date(CHECK_IN).toISOString(),
  })
  expect(lab.resume(requestId, { ...person, human: false })).toBe(false)
  expect(lab.resume(requestId, person)).toBe(true)
  expect(lab.resume(requestId, person)).toBe(false)
  expect(state.stage).toBe('done')
})

test('the human approval names one immutable preview, exact excerpt, recipient, and request', () => {
  const { lab, state, file, person } = fixture()
  const original = lab.preview(QUESTION, PURPOSE, EXPIRES, file)

  if (!original) throw new Error('Fixture preview refused')
  expect(Object.isFrozen(original)).toBe(true)
  expect(Object.isFrozen(original.scope)).toBe(true)
  expect(Object.isFrozen(original.file)).toBe(true)
  expect(lab.preview('x'.repeat(4_001), PURPOSE, EXPIRES)).toBeUndefined()
  expect(lab.approve(original.id, { ...person, human: false })).toBeUndefined()
  expect(lab.approve(original.id, { userId: randomUUID(), human: true })).toBeUndefined()
  expect(lab.approve(randomUUID(), person)).toBeUndefined()
  state.scope = { ...state.scope, recipientId: randomUUID(), linkId: randomUUID() }
  expect(lab.approve(original.id, person)).toBeUndefined()
  const revised = lab.preview(QUESTION + ' Confira também a chuva.', PURPOSE, EXPIRES)

  if (!revised) throw new Error('Fixture revision refused')
  const approved = lab.approve(revised.id, person)

  if (!approved) throw new Error('Fixture approval refused')
  expect(revised.id).not.toBe(original.id)
  expect(lab.approve(revised.id, person)).toEqual(approved)
  const changedAgain = lab.preview(QUESTION, PURPOSE, EXPIRES)

  if (!changedAgain) throw new Error('Fixture revision refused')
  expect(lab.approve(changedAgain.id, person)).toBeUndefined()
  expect(lab.pickup(approved.requestId, state.scope.recipientId)?.text).toBe(revised.text)
})

test('a pending review only receives evidence', () => {
  const running = fixture()
  const first = running.approve()

  expect(running.lab.pickup(first, running.recipient)?.requestId).toBe(first)
  running.state.stage = 'review'
  expect(running.lab.respond(first, running.recipient, ANSWER)).toBe('evidence-only')
  expect(running.state.stage).toBe('review')
  expect(running.lab.resume(first, running.person)).toBe(false)
})

test('a stopped stage refuses a new pickup and a reply to previously collected work', () => {
  const stopped = fixture()
  const pending = stopped.approve()
  const pickedUp = fixture()
  const claimed = pickedUp.approve()

  expect(pickedUp.lab.pickup(claimed, pickedUp.recipient)?.requestId).toBe(claimed)
  stopped.state.stage = 'stopped'
  pickedUp.state.stage = 'stopped'
  expect(stopped.lab.pickup(pending, stopped.recipient)).toBeUndefined()
  expect(pickedUp.lab.respond(claimed, pickedUp.recipient, ANSWER)).toBe('refused')
  expect(stopped.lab.history()).toEqual([])
  expect(pickedUp.lab.history()).toEqual([])
})

test.each([
  [
    'removed membership',
    (state: Live) => {
      state.member = false
    },
  ],
  [
    'another team',
    (state: Live) => {
      state.scope = { ...state.scope, teamId: randomUUID() }
    },
  ],
  [
    'expired connection',
    (state: Live) => {
      state.linkExpiresAt = SENT
    },
  ],
  [
    'another project',
    (state: Live) => {
      state.scope = { ...state.scope, projectId: randomUUID() }
    },
  ],
  [
    'another step',
    (state: Live) => {
      state.scope = { ...state.scope, stepId: randomUUID() }
    },
  ],
  [
    'archived origin',
    (state: Live) => {
      state.origin.archivedAt = new Date(CHECK_IN)
    },
  ],
  [
    'reserved boundary',
    (state: Live) => {
      state.insideBoundary = false
    },
  ],
  [
    'removed room permission',
    (state: Live) => {
      state.authorizedRoom = false
    },
  ],
  [
    'another room grant',
    (state: Live) => {
      state.scope = { ...state.scope, epoch: randomUUID() }
    },
  ],
  [
    'paused',
    (state: Live) => {
      state.paused = true
    },
  ],
  [
    'revoked',
    (state: Live) => {
      state.revoked = true
    },
  ],
] as const)('%s refuses both pickup and delivery without changing the work', (_label, change) => {
  const waiting = fixture()
  const replying = fixture()
  const first = waiting.approve()
  const second = replying.approve()

  replying.lab.pickup(second, replying.recipient)
  change(waiting.state)
  change(replying.state)
  expect(waiting.lab.pickup(first, waiting.recipient)).toBeUndefined()
  expect(replying.lab.respond(second, replying.recipient, ANSWER)).toBe('refused')
  expect(replying.lab.history()).toEqual([])
})

test('a fictitious read ticket is minted at pickup and cannot outlive its authorization', () => {
  const { lab, state, file, approve, recipient, advance } = fixture()
  const requestId = approve(true)

  expect(lab.readFile(randomUUID(), recipient)).toBeUndefined()
  advance(CHECK_IN)
  state.file = undefined
  expect(lab.pickup(requestId, recipient)).toBeUndefined()
  state.file = file
  const ticket = lab.pickup(requestId, recipient)?.ticket

  if (!ticket) throw new Error('Fixture ticket refused')
  expect(ticket.expiresAt - CHECK_IN).toBe(TICKET_TTL_MS)
  expect(lab.readFile(ticket.id, randomUUID())).toBeUndefined()
  expect(lab.readFile(ticket.id, recipient)).toEqual({
    file: file.id,
    version: file.version,
    bytes: file.bytes,
  })
  expect(lab.readFile(ticket.id, recipient)).toBeDefined()

  for (const altered of [
    undefined,
    { ...file, id: randomUUID() },
    { ...file, version: 'v3' },
    { ...file, audience: randomUUID() },
    { ...file, bytes: 415 },
  ]) {
    state.file = altered
    expect(lab.readFile(ticket.id, recipient)).toBeUndefined()
  }
  state.file = file
  state.paused = true
  expect(lab.readFile(ticket.id, recipient)).toBeUndefined()
  state.paused = false
  const scope = state.scope

  state.scope = { ...scope, teamId: randomUUID() }
  expect(lab.readFile(ticket.id, recipient)).toBeUndefined()
  state.scope = scope
  state.revoked = true
  expect(lab.readFile(ticket.id, recipient)).toBeUndefined()
  state.revoked = false
  advance(ticket.expiresAt)
  expect(lab.readFile(ticket.id, recipient)).toBeUndefined()
})

test('the original queue and the file permission impose separate deadlines', () => {
  const missed = fixture()
  const missedRequest = missed.approve()

  missed.advance(QUEUED_UNTIL)
  expect(missed.lab.pickup(missedRequest, missed.recipient)).toBeUndefined()

  const { lab, state, file, person, recipient, advance } = fixture()
  const briefFile = { ...file, expiresAt: CHECK_IN + 60_000 }

  state.file = briefFile
  const preview = lab.preview(QUESTION, PURPOSE, EXPIRES, briefFile)

  if (!preview) throw new Error('Fixture preview refused')
  const approved = lab.approve(preview.id, person)

  if (!approved) throw new Error('Fixture approval refused')
  advance(CHECK_IN)
  const ticket = lab.pickup(approved.requestId, recipient)?.ticket

  if (!ticket) throw new Error('Fixture ticket refused')
  expect(ticket.expiresAt).toBe(briefFile.expiresAt)
  advance(briefFile.expiresAt)
  expect(lab.readFile(ticket.id, recipient)).toBeUndefined()
})

test('a consultation can be picked up only once more when the first pickup goes unanswered', () => {
  const { lab, approve, recipient, advance } = fixture()
  const request = approve()

  advance(CHECK_IN)
  expect(lab.pickup(request, recipient)).toBeDefined()
  advance(CHECK_IN + 10 * 60_000 - 1)
  expect(lab.pickup(request, recipient)).toBeUndefined()
  advance(CHECK_IN + 10 * 60_000)
  expect(lab.pickup(request, recipient)).toBeDefined()
  expect(lab.pickup(request, recipient)).toBeUndefined()
  expect(lab.respond(request, recipient, ANSWER)).toBe('late')
})

test.each(['file', 'link'] as const)(
  'a shortened %s authorization also shortens the issued ticket',
  (which) => {
    const { lab, state, advance, approve, recipient, file } = fixture()
    const request = approve(true)
    const shorter = CHECK_IN + 60_000

    advance(CHECK_IN)
    if (which === 'file') state.file = { ...file, expiresAt: shorter }
    else state.linkExpiresAt = shorter
    const ticket = lab.pickup(request, recipient)?.ticket

    if (!ticket) throw new Error('Fixture ticket refused')
    expect(ticket.expiresAt).toBe(shorter)
    advance(shorter)
    expect(lab.readFile(ticket.id, recipient)).toBeUndefined()
  },
)
