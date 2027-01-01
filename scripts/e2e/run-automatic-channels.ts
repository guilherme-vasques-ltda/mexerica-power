// Mexerica: `[SHOTS=1] [LOCALE=pt-BR] node --experimental-strip-types scripts/e2e/run-automatic-channels.ts`.
// What an Agent may do in a channel in a turn nobody is watching, the same list on Pi and on OpenCode: only
// the model is simulated. SHOTS opens the Desktop, in the language of LOCALE, on what a refusal leaves.
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { client, must } from './binding-access-scenarios.ts'
import { mongo } from './database.ts'
import { startDesktop } from './desktop.ts'
import { startKeyAi } from './key-ai-stub.ts'
import { steps } from './mexerica-ai-steps.ts'
import { artifacts, until } from './processes.ts'
import {
  agentOn,
  grantMexericaAi,
  pass,
  prove,
  RUNTIME_DIR,
  startPiServer,
} from './run-pi-common.ts'
import { startSecondComputer } from './second-computer.ts'
import { signInScenarios } from './sign-in-scenarios.ts'
import { createTrigger } from './trigger-scenarios.ts'
import { openBotTask, openBots, openRow } from './ui.ts'

import type { Step } from './mexerica-ai-steps.ts'
import type { Json } from './run-pi-common.ts'
import type { Stack } from './stack.ts'

const opencode = process.env.OPENCODE ?? '/usr/bin/opencode'
/** Longer than the server waits to call again an Agent that did not answer. */
const QUIET_MS = 12_000
/** The language of the person's account, and of the app in the pictures. */
const LOCALE = process.env.LOCALE ?? 'en'
const catalog = (path: string) =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, '../../apps/desktop/src', path), 'utf8'),
  ) as Record<string, string>
const words = catalog(
  LOCALE === 'en' ? 'mexerica/plain-text/en.json' : `i18n/locales/${LOCALE}.json`,
)
const said = (text: string) => words[text] ?? text
const DISPATCHER: Record<string, string> = {
  pi: 'mcp__nuphos_tools__nuphos_tool',
  opencode: 'nuphos-tools_nuphos_tool',
}

/** The conversation, the access and the automation of each Agent, as its owner sees them. */
async function shots(stack: Stack, agents: { provider: string; title: string }[]) {
  const { page } = await startDesktop(stack.apiUrl)
  const shot = (name: string) => page.screenshot({ path: join(artifacts, `${name}-${LOCALE}.png`) })
  const speak = async (locale: string) => {
    await page.evaluate((value) => localStorage.setItem('nuphos.locale', value), locale)
    await page.reload()
  }

  page.setDefaultTimeout(30_000)
  await speak('en')
  for (const scenario of signInScenarios) await scenario.run(page, stack)
  try {
    for (const { provider, title } of agents) {
      await openBots(page)
      await openRow(page, title)
      await openBotTask(page)
      await page.getByText(`END-${provider}-full-access-routine`).first().waitFor()
      await speak(LOCALE)
      const change = page.getByRole('button', { name: said('Change access'), exact: true }).first()

      // Only the part of a long conversation in sight is drawn.
      await page.getByText(`END-${provider}-full-access-routine`).first().waitFor()
      await page.mouse.move(850, 400)
      await until('the refusal in the conversation', async () => {
        if (await page.getByText(`END-${provider}-answer-where-called`).first().isVisible())
          return change.isVisible()
        await page.mouse.wheel(0, -400)
        await page.waitForTimeout(300)

        return false
      })
      await shot(`${provider}-conversation`)
      await change.click()
      const tabs = page.getByRole('tablist', { name: said('Edit Bot'), exact: true })

      await tabs.waitFor()
      await page.waitForTimeout(1_000)
      await shot(`${provider}-access`)
      await tabs.getByRole('tab', { name: said('Automations'), exact: true }).click()
      await page.getByText(`Routine ${provider}`).filter({ visible: true }).last().click()
      await page
        .getByRole('button', { name: said('Edit'), exact: true })
        .last()
        .click()
      const dialog = page.getByRole('dialog', { name: said('Edit automation'), exact: true })

      await dialog.getByText(said('Post in another channel')).scrollIntoViewIfNeeded()
      await shot(`${provider}-automation`)
      await dialog.getByRole('button', { name: said('Change access'), exact: true }).waitFor()
      await speak('en')
      if (await page.getByRole('button', { name: 'Back to app', exact: true }).isVisible())
        await page.getByRole('button', { name: 'Back to app', exact: true }).click()
    }
    pass('the owner sees it on Desktop, in the conversation and in the automation')
  } catch (error) {
    await shot('failed')
    throw error
  }
}

await prove(async () => {
  const ai = await startKeyAi(['e2e'])
  const stack = await startPiServer()
  const as = client(stack.apiUrl, stack.token)
  const { teamId } = stack
  const team = `teamId=${teamId}`

  grantMexericaAi(stack, stack.email)
  mongo(
    stack,
    `await db.collection('users').updateOne({ email: args.email }, { $set: { language: args.language } })`,
    { email: stack.email, language: LOCALE },
  )
  const runtimes = async () =>
    ((await as('GET', `/teams/${teamId}/agent-runtimes`)).body as Json).runtimes as Json[]
  const owner = String((await runtimes()).find((r) => r.local?.ownerUserId)?.local.ownerUserId)
  const computer = await startSecondComputer(stack, 'E2E computer', {
    runtimeDir: RUNTIME_DIR,
    env: { PATH: `${dirname(opencode)}:${process.env.PATH ?? ''}` },
    prepare: (home, agentHome) => {
      const bin = join(home, '.local', 'bin')
      const own = join(agentHome, 'users', owner, 'opencode-home')
      const config = join(own, '.config', 'opencode')
      const share = join(own, '.local', 'share', 'opencode')

      for (const dir of [bin, config, share]) mkdirSync(dir, { recursive: true })
      symlinkSync(opencode, join(bin, 'opencode'))
      writeFileSync(
        join(config, 'opencode.json'),
        JSON.stringify({
          model: 'e2e/e2e',
          provider: {
            e2e: {
              npm: '@ai-sdk/openai-compatible',
              name: 'e2e',
              options: { baseURL: ai.baseUrl, apiKey: 'e2e' },
              models: { e2e: { name: 'e2e', limit: { context: 400_000, output: 8_000 } } },
            },
          },
        }),
      )
      writeFileSync(join(share, 'auth.json'), JSON.stringify({ e2e: { type: 'api', key: 'e2e' } }))
    },
  })
  const channel = async (title?: string) =>
    String(((await as('POST', '/agent/channels', { teamId, title })).body as Json).sessionId)
  const posts = async (id: string) =>
    JSON.stringify((await as('GET', `/agent/conversations/${id}?${team}`)).body.messages)
  const post = async (id: string, text: string) => {
    const sent = await as('POST', `/agent/conversations/${id}/channel-messages`, { teamId, text })

    must(sent.status < 300, `the post to be taken, got ${sent.text}`)
  }

  /** What each case came to on one engine. */
  async function results(provider: string) {
    const ours = (r: Json) =>
      r.provider === provider && String(r.id).includes(computer.deviceId) && r.local?.online

    await until(`${provider} to be online`, async () => (await runtimes()).some(ours), 120_000)
    const runtime = (await runtimes()).find(ours)!
    const agent = await agentOn(stack, runtime.id, { title: `Agent ${provider}` })
    const places = {
      woke: await channel(`Woke ${provider}`),
      other: await channel(`Other ${provider}`),
      own: await channel(),
    }

    for (const id of Object.values(places)) {
      const joined = await as('POST', `/agent/conversations/${id}/agents`, {
        teamId,
        sessionId: agent.sessionId,
      })

      must(joined.status < 300, `the Agent to join, got ${joined.text}`)
    }
    await agent.idle()
    const call = (tool: string, args: Json): Step => ({
      tool: DISPATCHER[provider],
      args: { tool, arguments: { label: 'Work', ...args } },
    })
    const logged = (event: string) =>
      readFileSync(join(artifacts, 'backend.log'), 'utf8')
        .split('\n')
        .filter((line) => line.includes(`"event":"${event}"`))
        .map((line) => JSON.parse(line) as Json)
    /** How often the server ran `tool`: a refused call never reaches it. */
    const ran = (tool: string) =>
      logged('mexerica.lean_tools.dispatched').filter(
        (e) => e.runtime === provider && e.step === 'run' && e.tool === tool,
      ).length
    const refusals = () => logged('agent.openab_permission.denied').length
    const found: Record<string, string> = {}
    /** One automatic turn that does `step`, then answers where it was called, or is called again. */
    const turn = async (name: string, step: Step, from?: string) => {
      const mark = `END-${provider}-${name}`
      const answer = from ? [call('channel_post', { channelId: from, text: 'Answered' })] : []
      const text = steps(`Case ${name}`, [step, ...answer, { text: mark }])
      const refusedBefore = refusals()
      let cards = 0
      let busyAt = Date.now()

      await (from ? post(from, text) : routine(text))
      await until(
        `${provider}: ${name}`,
        async () => {
          if (await agent.waiting()) {
            await agent.decide('allow')
            cards += 1
          }

          if ((await agent.read()).activeStreamId) busyAt = Date.now()
          // OpenCode ends its turn on a refusal, and the server calls it again a few times.
          const stopped = refusals() > refusedBefore && Date.now() - busyAt > QUIET_MS

          return stopped || (await agent.texts()).some((said) => said.includes(mark))
        },
        120_000,
      )
      await agent.idle()

      return cards
    }
    const routine = async (text: string) => {
      const trigger = await createTrigger(stack, agent.sessionId, `Routine ${provider}`, text)
      const fired = await as('POST', `/agent/triggers/${trigger.id}/test-fire?${team}`)

      must(fired.status < 300, `the routine to run, got ${fired.text}`)
      routines.push(trigger.id)
    }
    const routines: string[] = []
    const writes = async (name: string, target: string, from?: string) => {
      const words = `SAID-${provider}-${name}`
      const cards = await turn(name, call('channel_post', { channelId: target, text: words }), from)
      // The person's own post carries the same words inside its steps.
      const times = ((JSON.parse(await posts(target)) ?? []) as Json[]).filter((m) =>
        (m.parts as Json[]).some((p) => p.text === words),
      ).length

      found[name] = `${String(times)} posted, ${String(cards)} asked`
    }

    await writes('answer-where-called', places.woke, places.woke)
    await writes('post-elsewhere', places.other, places.woke)
    await writes('routine-posts-elsewhere', places.other)
    await writes('own-chat-posts-elsewhere', places.other, places.own)
    // What its owner finds afterwards, in the conversation and in the automation.
    const told = (await agent.messages())
      .flatMap((m) => m.parts as Json[])
      .filter((part) => part.needsFullAccess === true)
    const { leftOut } = (
      await as('GET', `/teams/${teamId}/mexerica-home/automation-permissions/${routines[0]!}`)
    ).body as Json

    must(
      told.length > 0 &&
        told.every(({ errorText }) => String(errorText).includes(said('Full Access'))),
      `${provider}: the conversation to say what was refused, got ${JSON.stringify(told)}`,
    )
    found['the routine says'] = JSON.stringify((leftOut as Json[]).map(({ steps }) => steps))
    const react = { messageId: 'm-1', emoji: '👀', action: 'add' }

    for (const [name, tool, channelId, more] of [
      ['read-where-called', 'channel_read', places.woke, {}],
      ['read-elsewhere', 'channel_read', places.other, {}],
      ['react-where-called', 'message_react', places.woke, react],
      ['react-elsewhere', 'message_react', places.other, react],
    ] as const) {
      const before = ran(tool)
      const cards = await turn(name, call(tool, { channelId, ...more }), places.woke)

      found[name] = `${String(ran(tool) - before)} ran, ${String(cards)} asked`
    }
    await agent.fullAccess(true)
    await writes('full-access-posts-elsewhere', places.other, places.woke)
    await writes('full-access-routine-posts-elsewhere', places.other)
    console.log(provider, JSON.stringify(found, null, 2))

    agents.push({ provider, title: `Agent ${provider}` })

    return found
  }

  const agents: { provider: string; title: string }[] = []
  const pi = await results('pi')
  const other = await results('opencode')

  writeFileSync(join(artifacts, 'cases.json'), JSON.stringify({ pi, opencode: other }, null, 2))
  must(
    JSON.stringify(pi) === JSON.stringify(other),
    `the same on both, got ${JSON.stringify({ pi, other })}`,
  )
  pass('an automatic turn uses channels the same way on Pi and on OpenCode')
  if (process.env.SHOTS) await shots(stack, agents)
})
