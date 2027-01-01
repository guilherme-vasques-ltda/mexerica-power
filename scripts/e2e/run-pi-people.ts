// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-people.ts`. Two people on the Pi of
// one computer, each with nothing of the other's, and a Pi that ends when its conversation is idle.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { client, must } from './binding-access-scenarios.ts'
import { joinTeam } from './dashboard-scenarios.ts'
import { dispatched } from './mexerica-ai-steps.ts'
import { artifacts, until } from './processes.ts'
import {
  agentOn,
  count,
  grantMexericaAi,
  pass,
  piReady,
  prove,
  RUNTIME_DIR,
  startPi,
} from './run-pi-common.ts'

const IDLE_S = 20

/** The package whose OpenAB ends an idle agent after `IDLE_S` instead of half an hour. */
function quickToIdle(): string {
  const root = join(artifacts, 'idle-runtime')

  cpSync(RUNTIME_DIR, root, { recursive: true, verbatimSymlinks: true })
  renameSync(join(root, 'openab'), join(root, 'openab-real'))
  writeFileSync(
    join(root, 'openab'),
    `#!/bin/sh\nOPENAB_IDLE_HIBERNATE_SECS=${String(IDLE_S)} exec '${join(root, 'openab-real')}' "$@"\n`,
    { mode: 0o755 },
  )

  return root
}

await prove(async () => {
  const runtimeDir = quickToIdle()
  const { stack, computer, as } = await startPi({ runtimeDir })
  /** The Pi processes of this computer, each one a conversation's. */
  const pis = () => {
    try {
      return execFileSync('pgrep', ['-f', `${runtimeDir}/adapters/pi/`])
        .toString()
        .trim()
        .split('\n')
    } catch {
      return []
    }
  }

  grantMexericaAi(stack, stack.email)
  const runtime = await piReady(stack, computer.deviceId)
  const mate = await joinTeam(stack, 'pi-mate')

  grantMexericaAi(stack, mate.email)
  const shared = await as(
    'PUT',
    `/agent/devices/${computer.deviceId}/share?teamId=${stack.teamId}`,
    { level: 'full', everyone: false, userIds: [mate.id] },
  )

  must(shared.status < 300, `the computer to be shared, got ${shared.text}`)
  await piReady(stack, computer.deviceId, mate.token)

  const mine = await agentOn(stack, runtime.id, { title: 'Mine', asks: false })
  const theirs = await agentOn(stack, runtime.id, {
    title: 'Theirs',
    asks: false,
    token: mate.token,
  })

  const [first, second] = await Promise.all([
    mine.turn('OWNER-SECRET', [
      {
        tool: 'mcp__nuphos_tools__save_memory',
        args: {
          label: 'Save',
          scope: 'personal',
          title: 'Code',
          text: 'The code is OWNER-CODE',
          keywords: ['code'],
        },
      },
      { tool: 'bash', args: { command: 'echo OWNER-FILE > mine.txt; pwd; echo "$HOME"' } },
    ]),
    theirs.turn('MATE-SECRET', [
      { tool: 'bash', args: { command: 'echo MATE-FILE > theirs.txt; pwd; echo "$HOME"' } },
    ]),
  ])
  const looked = await theirs.turn('Look for it', [
    { tool: 'mcp__nuphos_tools__memory_get', args: { label: 'Look', query: 'code' } },
    dispatched('read_conversation', { label: 'Read', session_id: mine.sessionId }),
    { tool: 'bash', args: { command: 'ls -a; cat mine.txt' } },
  ])
  const back = await mine.turn('And me', [
    { tool: 'mcp__nuphos_tools__memory_get', args: { label: 'Look', query: 'code' } },
  ])

  const homeOf = (turn: typeof first) =>
    /session-homes\/[0-9a-f]+/u.exec(JSON.stringify(turn.last.messages.at(-1)))?.[0]

  must(
    Boolean(homeOf(first) && homeOf(second)) && homeOf(first) !== homeOf(second),
    `a home for each, got ${String(homeOf(first))} and ${String(homeOf(second))}`,
  )
  // The folder is the computer’s, and whoever has it in full has its files, on every engine.
  for (const secret of ['OWNER-SECRET', 'OWNER-CODE'])
    must(!JSON.stringify(looked.last.messages).includes(secret), `${secret} not in their model`)
  must(
    count(back.last.messages.at(-1), 'OWNER-CODE') > 0,
    'the owner to find the memory the other person does not',
  )
  must(
    !JSON.stringify(back.last.messages).includes('MATE-SECRET'),
    'MATE-SECRET not in the owner’s',
  )
  const peek = await client(stack.apiUrl, mate.token)(
    'GET',
    `/agent/conversations/${mine.sessionId}?${mine.team}`,
  )

  must(peek.status === 404 || peek.status === 403, `no reading it, got ${String(peek.status)}`)
  pass(
    'two people on one computer’s Pi see none of each other’s messages or memories, and each Pi has a home of its own',
  )

  must(pis().length > 0, 'Pi to be running')
  const before = pis().length

  // OpenAB also keeps a conversation for two minutes after the last thing its agent sent.
  await until('every idle Pi to end', async () => pis().length === 0, (IDLE_S + 200) * 1000)
  pass(`the ${String(before)} processes of idle conversations end by themselves`)
  const again = await mine.turn('Back again', [])

  must(
    JSON.stringify(again.last.messages).includes('OWNER-SECRET'),
    'the history to reach the model again',
  )
  must(existsSync(computer.home), 'the computer to be there')
  pass('the next message starts Pi again with the history')
})
