// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-own.ts`. A person with a Pi they
// installed: it runs while the server's switch is off, the app's while it is on, and theirs again
// after, with one conversation throughout. Only the model provider is simulated.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import { keyModels, signInPi } from './pi-sign-in.ts'
import { until } from './processes.ts'
import { agentOn, pass, prove, startPi } from './run-pi-common.ts'
import { startProvider } from './run-pi-provider.ts'

import type { Json } from './run-pi-common.ts'

const VERSION = '1.10.0'
const env: Record<string, string> = { MEXERICA_PI: 'off' }
let ran = ''

/** The person's own Pi, which notes each time it is started. */
function install(home: string) {
  const bin = join(home, '.local', 'bin')
  const own = join(bin, 'pi')

  ran = join(home, 'own-pi.log')
  mkdirSync(bin, { recursive: true })
  execFileSync(
    'npm',
    [
      'install',
      '--global',
      '--prefix',
      join(home, '.local'),
      `@earendil-works/pi-coding-agent@${VERSION}`,
    ],
    { stdio: 'inherit' },
  )
  renameSync(own, join(bin, 'pi-installed'))
  writeFileSync(
    own,
    `#!/bin/sh\necho "$*" >>'${ran}'\nexec '${join(bin, 'pi-installed')}' "$@"\n`,
    {
      mode: 0o755,
    },
  )
}
const starts = () => (existsSync(ran) ? readFileSync(ran, 'utf8').split('\n').length - 1 : 0)

await prove(async () => {
  const { stack, computer, as } = await startPi({ env, prepare: install })
  const provider = await startProvider(
    { openai: ['e2e-own-pi-key'] },
    { openai: 'e2e-open', claude: 'e2e-claude', gemini: 'e2e-gemini' },
  )
  const added = await as('POST', `/agent/devices/${computer.deviceId}/agents`, {
    teamId: stack.teamId,
    provider: 'pi',
    label: 'My Pi',
  })

  must(added.status === 201, `Pi to be added, got ${added.text}`)
  const runtimeId = String((added.body as Json).runtimeId)

  await signInPi(as, stack.teamId, runtimeId, [
    'mexerica-new:openai-chat',
    provider.address.openai,
    'e2e-own-pi-key',
    'e2e-open',
  ])
  await until(
    'the model to be listed',
    async () => (await keyModels(as, stack.teamId, runtimeId)).length === 1,
  )
  const agent = await agentOn(stack, runtimeId, { title: 'Agent on my Pi' })
  const [value] = await keyModels(as, stack.teamId, runtimeId)
  const chosen = await as(
    'PATCH',
    `/agent/conversations/${agent.sessionId}/model-config?${agent.team}`,
    { configId: 'model', value },
  )

  must(chosen.status === 200, `the model to be chosen, got ${chosen.text}`)
  const said: string[] = []
  /** One command with its card, on the Pi expected, with everything said before in the request. */
  const work = async (when: string, mine: boolean) => {
    const before = starts()
    const turn = await agent.turn(`Work ${when}`, [
      { tool: 'bash', args: { command: `echo ${when} >> proof.txt` } },
    ])
    const sent = JSON.stringify(provider.asked.at(-1)?.body.messages)
    const missing = said.filter((marker) => !sent.includes(marker))

    must(turn.cards.length === 1, `${when}: one card, got ${String(turn.cards.length)}`)
    must(!missing.length, `${when}: what was said before, without ${missing.join()}`)
    must(starts() > before === mine, `${when}: ${mine ? 'the person’s own' : 'the app’s'} Pi`)
    said.push(turn.marker)
    pass(`${when}: ${mine ? 'the person’s own' : 'the app’s'} Pi, one card, the whole conversation`)
  }
  const position = async (to: string) => {
    env.MEXERICA_PI = to
    await stack.restartBackend()
    await new Promise((resolve) => setTimeout(resolve, 30_000))
  }
  const restart = async () => {
    await computer.stop()
    await computer.start()
    await new Promise((resolve) => setTimeout(resolve, 10_000))
  }

  await restart()
  await work('off', true)
  await position('everyone')
  await work('on', false)
  await position('off')
  await work('off-again', true)
  await restart()
  await work('after-a-restart', true)
})
