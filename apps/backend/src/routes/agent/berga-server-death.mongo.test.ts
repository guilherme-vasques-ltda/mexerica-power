// The server is killed in the middle of a turn that paid. Whoever goes on with the work, on the
// server that comes back or on another, pays nothing a second time without the person.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { bergaRequests } from '@/mexerica/berga/dispatch-store'

export type Work = Task & { bank: string; owner: string; team: string }

type Task = {
  sessionId: string
  tool?: string
  invoice?: string
  /** The server its tool call reaches, when it is not the one that runs the turn. */
  through?: string
  /** The turn, or the call itself once paid, goes on until its server dies. */
  hang?: true | 'call'
  /** The call, once paid, tells the outside that it is about to answer. */
  tells?: true
  /** The Agent outlived the server and is still in the turn it was in. */
  sameTurn?: true
  /** How the turn its server died in ends, on the one that took it. */
  carried?: 'end_turn' | 'max_tokens'
}

const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
/** What the outside saw, in order: each payment, each card, and each turn that waits to be killed. */
let seen: string[] = []
/** What the outside does before it answers one of them. */
let before: { what?: string; run: () => Promise<void> } = { run: async () => {} }
const bank = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: async (request) => {
    const what = new URL(request.url).pathname.slice(1)

    seen.push(what)
    if (what === before.what) await before.run()

    return new Response()
  },
})

async function serve() {
  let up: (port: unknown) => void
  const port = new Promise<unknown>((resolve) => {
    up = resolve
  })
  const child = Bun.spawn(
    [process.execPath, 'test', './src/routes/agent/berga-server-death.fixture.ts'],
    {
      cwd: new URL('../../..', import.meta.url).pathname,
      ipc: (said) => {
        up(said)
      },
      stdout: 'ignore',
      stderr: 'ignore',
    },
  )
  const at = `http://127.0.0.1:${String(await port)}`
  const server = {
    at,
    /** One tool call alone, straight to the server or by another way to it. */
    calls: (task: Task, way = at) =>
      fetch(`${way}/call`, {
        method: 'POST',
        body: JSON.stringify({ ...task, bank: bank.url.origin, owner: OWNER, team: TEAM }),
      }),
    does: (task: Task) => {
      const work: Work = { ...task, bank: bank.url.origin, owner: OWNER, team: TEAM }

      return fetch(at, { method: 'POST', body: JSON.stringify(work) })
    },
    /** Starts a turn and kills the server in the middle of it. */
    diesIn: async (work: Task) => {
      const hanging = seen.filter((what) => what === 'hanging').length

      server.does({ hang: true, ...work }).catch(() => {})
      while (seen.filter((what) => what === 'hanging').length === hanging) await Bun.sleep(10)
      await server.kill()
    },
    kill: async () => {
      child.kill('SIGKILL')
      await child.exited
    },
  }

  return server
}

/** What is between the Agent and its server: real connections, which it can drop. */
function connection(to: string) {
  const ends = new Set<{ terminate: () => void }>()
  const relay = Bun.listen<{ server: Promise<Bun.Socket> }>({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      open(agent) {
        const server = Bun.connect({
          hostname: '127.0.0.1',
          port: Number(new URL(to).port),
          socket: {
            data: (_, bytes) => {
              agent.write(bytes)
            },
            close: () => {
              agent.end()
            },
          },
        })

        agent.data = { server }
        ends.add(agent)
      },
      data: async (agent, bytes) => {
        ;(await agent.data.server).write(bytes)
      },
      close: async (agent) => {
        ;(await agent.data.server).end()
      },
    },
  })

  return {
    at: `http://127.0.0.1:${String(relay.port)}`,
    drop: async () => {
      for (const end of ends) end.terminate()
      await Bun.sleep(50)
    },
    stop: () => {
      relay.stop(true)
    },
  }
}

/** A Task, the thread it opened and the one that thread opened. */
async function family() {
  const now = new Date()
  const line = [randomUUID(), randomUUID(), randomUUID()] as const

  await agentConversations().insertMany(
    line.map((sessionId, index) => ({
      sessionId,
      userId: OWNER,
      teamId: TEAM,
      title: 'Fixture',
      firstMessage: 'hi',
      messageCount: 2,
      agentRuntime: 'claude-code',
      createdAt: now,
      lastActiveAt: now,
      ...(index ? { parentSessionId: line[index - 1] } : {}),
    })) as never,
  )
  await bergaRequests().insertOne({
    _id: randomUUID(),
    userId: OWNER,
    teamId: TEAM,
    originSessionId: 'berga',
    turnKey: 'turn',
    stepsHash: '',
    locale: 'en',
    title: 'Shop',
    status: 'running',
    createdAt: now,
    updatedAt: now,
    deadlineAt: new Date(now.getTime() + 600_000),
    steps: [
      {
        index: 0,
        botId: 'shop',
        title: 'Shop',
        prompt: 'x',
        dependsOn: [],
        key: `key-${line[0]}`,
        sessionId: line[0],
        status: 'running',
      },
    ],
  })

  return line
}

const tool = 'pay_invoice'
const outside = () => seen.filter((what) => what !== 'hanging' && what !== 'answering')

describe.skipIf(!process.env.TEST_MONGODB_URI)('a server killed after paying', () => {
  /** The one that is never killed, and the one that is. */
  let other: Awaited<ReturnType<typeof serve>>
  let server: Awaited<ReturnType<typeof serve>>

  beforeAll(async () => {
    await connectDb()
    other = await serve()
  }, 60_000)
  beforeEach(async () => {
    server = await serve()
  }, 60_000)
  afterEach(async () => {
    await server.kill()
    seen = []
    before = { run: async () => {} }
    await bergaRequests().deleteMany({ userId: OWNER })
    await agentConversations().deleteMany({ userId: OWNER })
    await agentMessages().deleteMany({ userId: OWNER })
  })
  afterAll(async () => {
    await other.kill()
    await bank.stop(true)
    await closeDb()
  })

  // Who pays as the server dies, and who pays again on the one that comes back: 0 is the Task.
  for (const [pays, again, sameTurn] of [
    [1, 0, undefined],
    [1, 1, undefined],
    [1, 1, true],
    [2, 0, undefined],
    [0, 0, undefined],
  ] as const)
    test(`chat ${String(pays)} paid and chat ${String(again)} goes on${sameTurn ? ' in the same turn' : ''}`, async () => {
      const line = await family()

      await server.diesIn({ sessionId: line[pays], tool, hang: sameTurn ? 'call' : true })
      await other.does({ sessionId: line[again], tool, sameTurn })
      expect(outside()).toEqual(['paid', 'asked'])
    }, 120_000)

  test('the chat between the one that paid and the Task died before telling it', async () => {
    const line = await family()

    await other.does({ sessionId: line[2], tool })
    await server.diesIn({ sessionId: line[1] })
    await other.does({ sessionId: line[0], tool })
    expect(outside()).toEqual(['paid', 'asked'])
  }, 120_000)

  // Who paid, and who answers something else, in turns that end well, before the last pays again.
  for (const [pays, carried, ...then] of [
    [1, 'end_turn', 1, 1],
    [0, 'end_turn', 0, 0],
    [2, 'end_turn', 1, 0],
    [1, 'end_turn', 1, 0, 0],
    [1, 'max_tokens', 1, 0],
  ] as const)
    test(`chat ${String(pays)} outlived the server, ended in ${carried}, then ${then.join(', ')}`, async () => {
      const line = await family()
      const ended = async (sessionId: string) =>
        (await agentConversations().findOne({ sessionId }))?.mexericaLastTurn?.ended === 'normal'

      await server.diesIn({ sessionId: line[pays], tool })
      await other.does({ sessionId: line[pays], carried })
      for (const index of then.slice(0, -1)) {
        await other.does({ sessionId: line[index]! })
        while (!(await ended(line[index]!))) await Bun.sleep(10)
      }
      await other.does({ sessionId: line[then.at(-1)!]!, tool })
      expect(outside()).toEqual(['paid', 'asked'])
    }, 120_000)

  // The turn runs on a server that stays up; only the one its payment went through dies.
  for (const copies of [2, 4])
    for (const again of [1, 0] as const)
      test(`${String(copies)} servers: the payment's one dies, the turn ends well, chat ${String(again)} goes on`, async () => {
        const line = await family()
        const more = await Promise.all(Array.from({ length: copies - 2 }, serve))
        const turn = other.does({ sessionId: line[1], tool, hang: 'call', through: server.at })

        while (!seen.includes('hanging')) await Bun.sleep(10)
        await server.kill()
        await turn
        const [runs = other, pays] = more

        await runs.does({ sessionId: line[again], tool, through: pays?.at })
        await Promise.all(more.map((one) => one.kill()))
        expect(outside()).toEqual(['paid', 'asked'])
      }, 120_000)

  // The server stays up. What drops is the connection the payment came by: while the service works,
  // once it answered, or never.
  for (const dropped of ['paid', 'answering', undefined])
    for (const sameTurn of [true, undefined] as const)
      test(`the connection drops at ${String(dropped)} and the chat pays again in ${sameTurn ? 'the same' : 'a new'} turn`, async () => {
        const line = await family()
        const sessionId = line[1]
        const agent = connection(server.at)

        before = { what: dropped, run: agent.drop }
        const turn = server
          .does({ sessionId, tool, tells: true, through: agent.at, hang: sameTurn })
          .catch(() => {})

        if (sameTurn) while (!seen.includes('hanging')) await Bun.sleep(10)
        else await turn
        before = { run: async () => {} }
        await server.does({ sessionId, tool, sameTurn })
        agent.stop()
        // The same payment twice in a turn asks even so: its answer may be lost past the server.
        expect(outside()).toEqual(['paid', dropped || sameTurn ? 'asked' : 'paid'])
      }, 120_000)

  test('sixty payments asked again as the connection drops go out once each', async () => {
    const rounds: string[][] = []

    for (let round = 0; round < 60; round++) {
      const line = await family()
      const agent = connection(server.at)
      const call = { sessionId: line[1], tool }
      let again: Promise<unknown> | undefined

      seen = []
      before = {
        what: 'paid',
        run: async () => {
          before = { run: async () => {} }
          // The server learns of the drop at once, or up to 5 ms after the second one reached it.
          again = server.calls(call)
          await Bun.sleep(round % 6)
          await agent.drop()
        },
      }
      await server.calls(call, agent.at).catch(() => {})
      await again
      agent.stop()
      rounds.push(outside())
    }
    expect(rounds).toEqual(Array.from({ length: 60 }, () => ['paid', 'asked']))
  }, 120_000)

  test('a message is not sent again either in the turn that outlived its server', async () => {
    const line = await family()

    await server.diesIn({ sessionId: line[1], tool: 'send_email', hang: 'call' })
    await other.does({ sessionId: line[1], tool: 'send_email', sameTurn: true })
    expect(outside()).toEqual(['paid', 'asked'])
  }, 120_000)

  test('nothing is asked when one turn pays through two servers and both answer', async () => {
    const line = await family()
    const turn = server.does({ sessionId: line[1], tool, hang: true }).catch(() => {})

    while (!seen.includes('hanging')) await Bun.sleep(10)
    await other.does({ sessionId: line[1], tool, invoice: '4513', sameTurn: true })
    expect(outside()).toEqual(['paid', 'paid'])
    await server.kill()
    await turn
  }, 120_000)

  test('a message is not sent again either, once the chat that sent it starts over', async () => {
    const line = await family()

    await server.diesIn({ sessionId: line[1], tool: 'send_email' })
    await other.does({ sessionId: line[1] })
    await other.does({ sessionId: line[0], tool: 'send_email' })
    expect(outside()).toEqual(['paid', 'asked'])
  }, 120_000)

  test('nothing is asked when every turn that paid had ended, though its server died later', async () => {
    const line = await family()

    await server.does({ sessionId: line[1], tool })
    await server.does({ sessionId: line[0], tool })
    await server.kill()
    await other.does({ sessionId: line[1], tool })
    await other.does({ sessionId: line[0], tool })
    expect(outside()).toEqual(['paid', 'paid', 'paid', 'paid'])
  }, 120_000)
})
