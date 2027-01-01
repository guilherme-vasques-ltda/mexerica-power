// The steps a swap bench takes while people use the servers (MEP-2656): swap, kill-new, kill-old,
// kill-proxy, kill-one, hold-N, and add or drop, which change how many servers there are.
import { resolve } from 'node:path'

import { signalGroup } from './processes.ts'
import { nextServer, retire, sleep } from './swap-steps.ts'
import { watchMemory } from './swap-tasks.ts'

import type { Stack } from './stack.ts'

const HERE = resolve(import.meta.dirname, '../../apps/backend')
/** The apps/backend of another version; swaps alternate between it and this one. */
const OTHER = process.env.SWAP_OTHER ?? HERE

/** kill-one kills one of several servers and starts it again; hold-N waits N minutes. */
export const PLAN = (
  process.env.SWAP_PLAN ?? 'swap,swap,kill-new,swap,kill-old,kill-proxy,swap'
).split(',')

/** Runs PLAN, starting from the stack's own server. */
export async function runPlan(stack: Stack, open: () => number) {
  // Oldest first: a swap replaces that one.
  const servers = [stack.firstBackend]
  const mostMemoryMb = watchMemory(() => servers)
  let version = process.env.E2E_FIRST_BACKEND ?? HERE
  let proxyDowns = 0

  for (const step of PLAN) {
    const next = version === HERE ? OTHER : HERE
    const at = Date.now()

    if (step === 'kill-proxy') {
      proxyDowns++
      await stack.restartProxy(500)
    } else if (step === 'kill-old') {
      // The server in use dies without a word; the next one is started after it.
      signalGroup(servers.shift()!, 'SIGKILL')
      servers.push(await nextServer(stack, next))
      version = next
    } else if (step === 'add') servers.push(await nextServer(stack, version))
    else if (step === 'drop') await retire(servers.shift()!)
    else if (step === 'kill-one') {
      signalGroup(servers.shift()!, 'SIGKILL')
      await sleep(30_000)
      servers.push(await nextServer(stack, version))
    } else if (step.startsWith('hold-')) {
      await sleep(Number(step.slice(5)) * 60_000)
    } else {
      const server = await nextServer(stack, next)

      await sleep(2_500)
      // Killed as it takes its first requests, the new server leaves the old one going on.
      if (step === 'kill-new') signalGroup(server, 'SIGKILL')
      else {
        servers.push(server)
        version = next
        await retire(servers.shift()!)
      }
    }
    console.log(
      `STEP ${step} ${String(Math.round((Date.now() - at) / 1000))}s servers=${String(servers.length)} open=${String(open())}`,
    )
    await sleep(15_000)
  }

  return { proxyDowns, mostMemoryMb: mostMemoryMb() }
}
