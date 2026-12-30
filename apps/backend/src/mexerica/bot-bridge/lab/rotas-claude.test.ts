import { randomUUID } from 'node:crypto'

import { expect, mock, test } from 'bun:test'

import { createOriginalMcp } from '../mcp'

type Project = keyof typeof sessions
type Trigger = { project: Project; routine: string; requestId: string }
type Receipt = Trigger & { sessionId: string }
type Delivery = { state: 'accepted'; receipt: Receipt } | { state: 'refused' | 'uncertain' }
type Work = Trigger & {
  state: 'triggering' | 'accepted' | 'refused' | 'uncertain' | 'claimed' | 'answered'
  sessionId?: string
  reply?: string
}

const sessions = {
  orchard: { id: 'session-orchard', credential: 'fixture-orchard'.padEnd(43, '0') },
  garden: { id: 'session-garden', credential: 'fixture-garden'.padEnd(43, '0') },
}

function testRoutines(trigger: (work: Trigger) => Promise<Delivery> | Delivery) {
  const projects = new Map<Project, { routine: string; paused: boolean }>()
  const requests = new Map<string, Work>()
  const active = (work: Work) => {
    const project = projects.get(work.project)

    return project?.routine === work.routine && !project.paused
  }
  const confirm = (receipt: Receipt) => {
    const work = requests.get(receipt.requestId)

    if (
      !work ||
      !active(work) ||
      !['triggering', 'uncertain'].includes(work.state) ||
      work.project !== receipt.project ||
      work.routine !== receipt.routine ||
      sessions[work.project].id !== receipt.sessionId
    )
      return false
    work.sessionId = receipt.sessionId
    work.state = 'accepted'

    return true
  }
  const mcp = createOriginalMcp((token) => {
    const binding = Object.entries(sessions).find(([, session]) => session.credential === token)

    if (!binding) return
    const [project, session] = binding
    const authenticated = [...requests.values()].filter(
      (work) => work.project === project && work.sessionId === session.id,
    )

    if (!authenticated.some(active)) return

    return {
      pull: () => null,
      checkIn() {
        const waiting = authenticated.filter((work) => active(work) && work.state === 'accepted')

        for (const work of waiting) work.state = 'claimed'

        return {
          waiting: waiting.map(({ requestId }) => ({
            request_id: requestId,
            text: 'Synthetic task',
          })),
        }
      },
      reply(requestId, text) {
        const work = authenticated.find((item) => item.requestId === requestId)

        if (!work || !active(work)) return 'rejected'
        if (work.state === 'answered') return work.reply === text ? 'duplicate' : 'conflict'
        if (work.state !== 'claimed') return 'rejected'
        work.state = 'answered'
        work.reply = text

        return 'applied'
      },
    }
  })

  return {
    bind(project: Project, routine: string) {
      if (
        projects.has(project) ||
        [...projects.values()].some((binding) => binding.routine === routine)
      )
        return false
      projects.set(project, { routine, paused: false })

      return true
    },
    pause(project: Project) {
      const current = projects.get(project)

      if (current) current.paused = true
    },
    async dispatch(project: Project, requestId: string) {
      const previously = requests.get(requestId)

      if (previously)
        return previously.project === project && active(previously) ? previously.state : 'rejected'
      const binding = projects.get(project)

      if (!binding || binding.paused) return 'rejected'
      const work: Work = {
        project,
        routine: binding.routine,
        requestId,
        state: 'triggering',
      }

      requests.set(requestId, work)
      let delivery: Delivery

      try {
        delivery = await trigger({ project, routine: binding.routine, requestId })
      } catch {
        // Losing the connection leaves the outcome unknown.
        delivery = { state: 'uncertain' }
      }

      if (!active(work)) return 'rejected'
      // MCP can confirm, claim or answer while the trigger call is still outstanding.
      if (work.state !== 'triggering') return work.state
      if (delivery.state === 'accepted') {
        if (delivery.receipt.requestId === requestId && confirm(delivery.receipt)) return 'accepted'
        work.state = 'uncertain'
      } else {
        work.state = delivery.state
      }

      return work.state
    },
    confirm,
    result: (requestId: string) => requests.get(requestId)?.reply,
    async rpc(credential: string, name: string, args: object = {}) {
      const response = await mcp(
        new Request('https://bridge.test/mcp', {
          method: 'POST',
          headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        }),
      )

      return { status: response.status, body: response.ok ? await response.json() : null }
    },
  }
}

test('a Claude routine identifies a session, waits for the MCP reply, and never retries an uncertain trigger', async () => {
  const orchard = 'orchard'
  const garden = 'garden'
  const refused = randomUUID()
  const first = randomUUID()
  const uncertain = randomUUID()
  const trigger = mock((work: Trigger): Delivery => {
    if (work.requestId === refused) return { state: 'refused' }
    if (work.requestId === uncertain) return { state: 'uncertain' }

    return { state: 'accepted', receipt: { ...work, sessionId: sessions[work.project].id } }
  })
  const lab = testRoutines(trigger)

  expect(lab.bind(orchard, 'orchard-routine')).toBe(true)
  expect(lab.bind(orchard, 'alternate-routine')).toBe(false)
  expect(lab.bind(garden, 'orchard-routine')).toBe(false)
  expect(lab.bind(garden, 'garden-routine')).toBe(true)
  expect(await lab.dispatch(orchard, refused)).toBe('refused')
  expect(await lab.dispatch(orchard, refused)).toBe('refused')
  expect(await lab.dispatch(orchard, first)).toBe('accepted')
  expect(lab.result(first)).toBeUndefined()
  expect((await lab.rpc(sessions.garden.credential, 'check_in')).status).toBe(401)
  const answer = (request_id: string, text = 'Synthetic reply') =>
    lab.rpc(sessions.orchard.credential, 'return_directed_reply', { request_id, text })

  expect(await answer(first)).toMatchObject({
    body: { result: { structuredContent: { status: 'rejected' } } },
  })
  expect(await lab.rpc(sessions.orchard.credential, 'check_in')).toMatchObject({
    body: { result: { structuredContent: { waiting: [{ request_id: first }] } } },
  })
  await answer(first) // Pretend the client did not receive this acknowledgement.
  expect(await answer(first)).toMatchObject({
    body: { result: { structuredContent: { status: 'duplicate' } } },
  })
  expect(await answer(first, 'Different')).toMatchObject({
    body: { result: { structuredContent: { status: 'conflict' } } },
  })
  expect(lab.result(first)).toBe('Synthetic reply')

  expect(await lab.dispatch(orchard, uncertain)).toBe('uncertain')
  expect(await lab.dispatch(orchard, uncertain)).toBe('uncertain')
  expect(await lab.dispatch(garden, uncertain)).toBe('rejected')
  expect(
    lab.confirm({
      project: garden,
      routine: 'garden-routine',
      requestId: uncertain,
      sessionId: sessions.garden.id,
    }),
  ).toBe(false)
  expect(
    lab.confirm({
      project: orchard,
      routine: 'orchard-routine',
      requestId: uncertain,
      sessionId: sessions.orchard.id,
    }),
  ).toBe(true)
  expect(lab.result(uncertain)).toBeUndefined()
  expect(await lab.rpc(sessions.orchard.credential, 'check_in')).toMatchObject({
    body: { result: { structuredContent: { waiting: [{ request_id: uncertain }] } } },
  })
  lab.pause(orchard)
  expect((await answer(uncertain)).status).toBe(401)
  expect(await lab.dispatch(orchard, randomUUID())).toBe('rejected')
  expect(trigger.mock.calls).toEqual([
    [{ project: orchard, routine: 'orchard-routine', requestId: refused }],
    [{ project: orchard, routine: 'orchard-routine', requestId: first }],
    [{ project: orchard, routine: 'orchard-routine', requestId: uncertain }],
  ])
})

test('a Claude routine rejects another project’s session on both trigger and late confirmation', async () => {
  const orchardRequest = randomUUID()
  const wrongSession = randomUUID()
  const gardenRequest = randomUUID()
  const uncertain = randomUUID()
  const trigger = mock((work: Trigger): Delivery => {
    if (work.requestId === uncertain) return { state: 'uncertain' }
    const sessionId =
      work.requestId === wrongSession ? sessions.orchard.id : sessions[work.project].id

    return { state: 'accepted', receipt: { ...work, sessionId } }
  })
  const lab = testRoutines(trigger)

  expect(lab.bind('orchard', 'orchard-routine')).toBe(true)
  expect(lab.bind('garden', 'garden-routine')).toBe(true)
  expect(await lab.dispatch('orchard', orchardRequest)).toBe('accepted')
  expect(await lab.dispatch('garden', wrongSession)).toBe('uncertain')
  expect(await lab.dispatch('garden', uncertain)).toBe('uncertain')

  const gardenReceipt = {
    project: 'garden',
    routine: 'garden-routine',
    requestId: uncertain,
  } as const

  expect(lab.confirm({ ...gardenReceipt, sessionId: sessions.orchard.id })).toBe(false)
  expect(await lab.rpc(sessions.orchard.credential, 'check_in')).toMatchObject({
    body: { result: { structuredContent: { waiting: [{ request_id: orchardRequest }] } } },
  })
  expect((await lab.rpc(sessions.garden.credential, 'check_in')).status).toBe(401)

  expect(await lab.dispatch('garden', gardenRequest)).toBe('accepted')
  expect(lab.confirm({ ...gardenReceipt, sessionId: sessions.garden.id })).toBe(true)
  expect(await lab.rpc(sessions.garden.credential, 'check_in')).toMatchObject({
    body: {
      result: {
        structuredContent: { waiting: [{ request_id: uncertain }, { request_id: gardenRequest }] },
      },
    },
  })
  expect(await lab.rpc(sessions.orchard.credential, 'check_in')).toMatchObject({
    body: { result: { structuredContent: { waiting: [] } } },
  })
  expect(trigger).toHaveBeenCalledTimes(4)
})

test.each(['throws', 'rejects'] as const)(
  'when the trigger %s before confirmation, dispatch records uncertainty and does not trigger again',
  async (failure) => {
    const trigger = mock(() => {
      const error = new Error('Synthetic connection lost')

      if (failure === 'throws') throw error

      return Promise.reject(error)
    })
    const lab = testRoutines(trigger)
    const requestId = randomUUID()
    const receipt = {
      project: 'orchard',
      routine: 'orchard-routine',
      requestId,
      sessionId: sessions.orchard.id,
    } as const

    expect(lab.bind(receipt.project, receipt.routine)).toBe(true)
    expect(await lab.dispatch(receipt.project, requestId)).toBe('uncertain')
    expect(await lab.dispatch(receipt.project, requestId)).toBe('uncertain')
    expect((await lab.rpc(sessions.orchard.credential, 'check_in')).status).toBe(401)
    expect(lab.confirm(receipt)).toBe(true)
    expect(await lab.dispatch(receipt.project, requestId)).toBe('accepted')
    expect(trigger).toHaveBeenCalledTimes(1)
  },
)

test.each([
  ['uncertain', 'accepted'],
  ['same receipt', 'accepted'],
  ['connection loss', 'accepted'],
  ['uncertain', 'answered'],
  ['same receipt', 'answered'],
  ['connection loss', 'answered'],
] as const)(
  'trigger return %s preserves %s work confirmed while the trigger is pending',
  async (outcome, state) => {
    const requestId = randomUUID()
    const receipt = {
      project: 'orchard',
      routine: 'orchard-routine',
      requestId,
      sessionId: sessions.orchard.id,
    } as const
    const delivery = Promise.withResolvers<Delivery>()
    const trigger = mock(() => delivery.promise)
    const lab = testRoutines(trigger)

    expect(lab.bind(receipt.project, receipt.routine)).toBe(true)
    const dispatch = lab.dispatch(receipt.project, requestId)

    expect(trigger).toHaveBeenCalledTimes(1)
    expect(lab.confirm(receipt)).toBe(true)
    const checkIn = () => lab.rpc(sessions.orchard.credential, 'check_in')
    const reply = () =>
      lab.rpc(sessions.orchard.credential, 'return_directed_reply', {
        request_id: requestId,
        text: 'Synthetic reply',
      })

    if (state === 'answered') {
      expect(await checkIn()).toMatchObject({
        body: { result: { structuredContent: { waiting: [{ request_id: requestId }] } } },
      })
      expect(await reply()).toMatchObject({
        body: { result: { structuredContent: { status: 'applied' } } },
      })
    }
    if (outcome === 'connection loss') delivery.reject(new Error('Synthetic connection lost'))
    else
      delivery.resolve(
        outcome === 'uncertain' ? { state: 'uncertain' } : { state: 'accepted', receipt },
      )
    expect(await dispatch).toBe(state)
    expect(await lab.dispatch(receipt.project, requestId)).toBe(state)
    expect(trigger).toHaveBeenCalledTimes(1)
    if (state === 'accepted') {
      expect(await checkIn()).toMatchObject({
        body: { result: { structuredContent: { waiting: [{ request_id: requestId }] } } },
      })
    } else {
      expect(lab.result(requestId)).toBe('Synthetic reply')
      expect(await checkIn()).toMatchObject({
        body: { result: { structuredContent: { waiting: [] } } },
      })
      expect(await reply()).toMatchObject({
        body: { result: { structuredContent: { status: 'duplicate' } } },
      })
    }
  },
)
