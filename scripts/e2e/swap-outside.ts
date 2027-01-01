// The swap bench on a test server someone else runs and swaps (MEP-2656), until the file `stop` is
// in the artifacts. E2E_OUTSIDE names a JSON file with apiUrl, tokenFile, teamId, mongoUri and db,
// for an invented account; E2E_BUILT_HOST runs a computer host built elsewhere.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { artifacts } from './processes.ts'
import { fixtureBundle, signedInAgent, startSecondComputer } from './second-computer.ts'
import { sleep } from './swap-steps.ts'

import type { Stack } from './stack.ts'

type Outside = { apiUrl: string; tokenFile: string; teamId: string; mongoUri: string; db: string }

const PROBE_MS = 200
/** A wait between two answers longer than this is reported with its time. */
const QUIET_MS = 1_000

export const OUTSIDE = process.env.E2E_OUTSIDE
  ? (JSON.parse(readFileSync(process.env.E2E_OUTSIDE, 'utf8')) as Outside)
  : undefined

/** Connects a computer with the fixture agent to that server. */
export async function outsideStack({ apiUrl, tokenFile, teamId, mongoUri }: Outside) {
  const token = readFileSync(tokenFile, 'utf8').trim()
  const acpLog = join(artifacts, 'acp.jsonl')
  const stack = { apiUrl, mongoUri, token, teamId, acpLog, outside: true } as Stack
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }
  const answer = await fetch(`${apiUrl}/auth/me`, { headers })

  if (!answer.ok) throw new Error(`/auth/me answered ${String(answer.status)}`)
  const me = (await answer.json()) as { user?: { id: string }; id?: string }

  writeFileSync(acpLog, '')
  const { deviceId } = await startSecondComputer(stack, 'E2E fixture agent', {
    runtimeDir: fixtureBundle(stack, 'first', join(artifacts, 'release')),
    builtHost: process.env.E2E_BUILT_HOST,
    ...signedInAgent(me.user?.id ?? me.id ?? ''),
  })
  const share = await fetch(`${apiUrl}/agent/devices/${deviceId}/share?teamId=${teamId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ level: 'full', everyone: true, userIds: [] }),
  })

  if (!share.ok) throw new Error(`Sharing the agent answered ${String(share.status)}`)

  return stack
}

/** Asks the server for something five times a second until told to stop, and says when it was quiet. */
export async function untilTold(stack: Stack, open: () => number) {
  const stop = join(artifacts, 'stop')
  const failures: Record<string, number> = {}
  const quiet: { at: string; ms: number }[] = []

  let probes = 0
  let longestQuietMs = 0
  let last = Date.now()

  const probe = async () => {
    probes++
    const status = await fetch(`${stack.apiUrl}/auth/me`, {
      headers: { authorization: `Bearer ${stack.token}` },
      signal: AbortSignal.timeout(30_000),
    }).then(
      async (response) => {
        await response.arrayBuffer()

        return String(response.status)
      },
      () => 'network',
    )

    if (status !== '200') {
      failures[status] = (failures[status] ?? 0) + 1

      return
    }
    const ms = Date.now() - last

    if (ms > QUIET_MS) quiet.push({ at: new Date(last).toISOString(), ms })
    longestQuietMs = Math.max(longestQuietMs, ms)
    last = Date.now()
  }

  console.log(`READY people are writing; create ${stop} to end`)
  while (!existsSync(stop)) {
    void probe()
    if (probes % 300 === 1) console.log(`OPEN ${new Date().toISOString()} ${String(open())}`)
    await sleep(PROBE_MS)
  }

  return { probes, failures, longestQuietMs, quiet }
}
