// Mexerica: kills the computer, its Pi or the server while Pi answers, while it runs a command and while a
// command waits for the person, ROUNDS times each. Nothing may be lost, and nothing may run twice.
// KILL=computer|pi|engine|server (`pi` is the program that runs Pi, `engine` is Pi itself); KINDS picks among answer, command and approval.
import { randomInt, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import { steps } from './mexerica-ai-steps.ts'
import { artifacts, until } from './processes.ts'
import {
  agentOn,
  count,
  grantMexericaAi,
  piReady,
  prove,
  startPi,
  turnRequests,
} from './run-pi-common.ts'

import type { Agent, Json } from './run-pi-common.ts'

const ROUNDS = Number(process.env.ROUNDS ?? 5)
const KILL = process.env.KILL ?? 'computer'
const KINDS = (['answer', 'command', 'approval'] as const).filter((kind) =>
  (process.env.KINDS ?? 'answer,command,approval').includes(kind),
)
const WORDS = Array.from({ length: 40 }, (_, i) => `part${String(i + 1)}`).join(' ')
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** Kills what runs from `home`, or only what runs Pi, or only Pi, which names its own process. */
function killComputer(home: string) {
  let killed = 0

  for (const pid of readdirSync('/proc').filter((name) => /^\d+$/u.test(name)))
    try {
      if (Number(pid) === process.pid) continue
      if (!readFileSync(`/proc/${pid}/environ`, 'utf8').includes(home)) continue
      const line = readFileSync(`/proc/${pid}/cmdline`, 'utf8')

      if (KILL === 'pi' && !/adapters\/pi|pi-acp|pi-coding-agent/u.test(line)) continue
      if (KILL === 'engine' && !/^pi[\0 ]*$/u.test(line)) continue
      process.kill(Number(pid), 'SIGKILL')
      killed++
    } catch {
      // It ended meanwhile, or it is not ours.
    }

  return killed
}

const openCard = async (agent: Agent) =>
  ((await agent.read()).approvalCards as Json[] | undefined)?.find(({ status }) =>
    ['waiting', 'timed_out'].includes(String(status)),
  )

/** The person says yes to the card, as the app sends it. */
async function sayYes(agent: Agent) {
  const resolutionId = randomUUID()
  let last = 'no card'

  for (let i = 0; i < 20; i++) {
    const card = await openCard(agent)

    if (card) {
      const reply = await agent
        .as(
          'POST',
          `/agent/conversations/${agent.sessionId}/tool-approvals/${String(card.toolCallId)}?${agent.team}`,
          {
            waitId: card.waitId,
            resolutionId,
            decision: 'allow',
          },
        )
        .catch((error: unknown) => ({ status: 0, text: String(error) }))

      last = `${String(reply.status)} ${reply.text.slice(0, 160)}`
      if (reply.status === 200) return { at: String(card.status), tries: i + 1, last }
      if (reply.status === 409) break
    }
    await sleep(1_000)
  }

  return { at: 'refused', tries: 0, last }
}

await prove(async () => {
  const { stack, computer } = await startPi({ redis: true })

  await grantMexericaAi(stack, stack.email)
  let { id: runtimeId } = await piReady(stack, computer.deviceId)
  const rows: Json[] = []

  for (let round = 0; round < ROUNDS; round++) {
    const made = await Promise.all(
      KINDS.map(async (kind) => {
        const mark = `${kind.toUpperCase()}-${String(round)}-X`
        const agent = await agentOn(stack, runtimeId, { title: mark, asks: kind === 'approval' })

        await agent.turn(`BEFORE-${mark}`, [])

        return { kind, mark, agent, file: (name: string) => join(artifacts, `${mark}.${name}`) }
      }),
    )
    const lines = (path: string) =>
      existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').length : 0

    // The one that asks goes first: its card takes the longest to open.
    for (const { kind, mark, agent, file } of made.toReversed()) {
      const command = `echo s >> ${file('started')}; sleep ${kind === 'command' ? '12' : '1'}; echo d >> ${file('done')}`

      await agent.send(
        steps(
          mark,
          kind === 'answer'
            ? [{ text: `${WORDS} DONE-${mark}`, slowMs: 300 }]
            : [{ tool: 'bash', args: { command } }, { text: `DONE-${mark}` }],
        ),
      )
      if (kind === 'approval') await until(`${mark} to ask`, () => openCard(agent))
      if (kind === 'command')
        await until(`${mark} to start`, async () => existsSync(file('started')))
      if (kind === 'answer')
        await until(`${mark} to be answered`, async () => turnRequests(mark).length > 0)
    }
    await sleep(1_500 + randomInt(2_000))
    for (const { mark, agent, file } of made)
      must(
        !existsSync(file('done')) &&
          !(await agent.texts()).some((text) => text.includes(`DONE-${mark}`)),
        `${mark} to be in the middle when it is killed`,
      )
    const at = Date.now()

    if (KILL === 'server') await stack.crashBackend()
    else {
      must(killComputer(computer.home) > 0, 'something to be killed')
      await sleep(1_000)
      if (KILL === 'computer') await computer.start()
    }
    ;({ id: runtimeId } = await piReady(stack, computer.deviceId))
    await Promise.all(
      made.map(async ({ kind, mark, agent, file }) => {
        const yes = kind === 'approval' ? await sayYes(agent) : undefined
        const whole = async () =>
          (await agent.texts()).filter((text) => text.includes(`DONE-${mark}`)).length
        const told = async () =>
          count(await agent.messages(), 'dropped during this turn') +
            count(await agent.messages(), 'turn-interrupted') >
          0
        const end = Date.now() + 100_000
        let quiet = 0

        // A cut command is told and never goes on; anything else answers by itself.
        while (Date.now() < end && !(await whole()) && quiet < 25_000) {
          await sleep(500)
          if (kind === 'command' && (await told())) quiet += 500
        }
        const seconds = Math.round((Date.now() - at) / 1000)

        // Time for a second answer, or a second run, to show.
        await sleep(6_000)
        const answers = await whole()
        const [started, done] = [lines(file('started')), lines(file('done'))]
        const wasTold = await told()
        let next = 'ok'

        try {
          await agent.send(steps(`AFTER-${mark}`, [{ text: `LATER-${mark}` }]))
          await agent.answered(`LATER-${mark}`, 90_000)
          if (!count(turnRequests(`AFTER-${mark}`).at(-1)!.messages, `BEFORE-${mark}`))
            next = 'no history'
        } catch (error) {
          next = String(error).slice(0, 200)
        }
        const good = {
          answer: answers === 1,
          command: started === 1 && (answers === 1 ? done === 1 : wasTold),
          approval: yes?.at !== 'refused' && answers === 1 && started === 1 && done === 1,
        }[kind]
        const row = {
          kind,
          round,
          good: good && next === 'ok',
          yes,
          answers,
          started,
          done,
          told: wasTold,
          seconds,
          requests: turnRequests(mark).length,
          next,
          cards: ((await agent.read()).approvalCards as Json[] | undefined)?.map(
            ({ status }) => status,
          ),
        }

        rows.push(row)
        console.log(`ROW ${JSON.stringify(row)}`)
      }),
    )
  }
  writeFileSync(join(artifacts, 'rows.json'), JSON.stringify(rows))
  for (const kind of KINDS) {
    const mine = rows.filter((row) => row.kind === kind)

    console.log(
      `RESULT ${KILL} ${kind}: ${String(mine.filter((row) => row.good).length)} of ${String(mine.length)}`,
    )
  }
  must(
    rows.every((row) => row.good),
    'every round to end well',
  )
})
