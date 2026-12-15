// MEP-796: runs the live computer-wait scenarios with Redis Sentinel, and with lost-ack-stub.ts,
// which drops one runtime acknowledgement when asked to.
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { checkComputerWaitReplicas } from './computer-wait-replicas.ts'
import { computerWaitScenarios } from './computer-wait-scenarios.ts'
import { check, dropAck, outcome, results } from './computer-wait-steps.ts'
import { startDesktop } from './desktop.ts'
import { artifacts, stopAll } from './processes.ts'
import { signInScenarios } from './sign-in-scenarios.ts'
import { startStack } from './stack.ts'

import type { Desktop } from './desktop.ts'

let desktop: Desktop | undefined

try {
  console.log(`Artifacts: ${artifacts}`)
  const stack = await startStack({
    redis: true,
    backendStub: {
      preload: resolve(import.meta.dirname, 'lost-ack-stub.ts'),
      // An ordinary send for an offline computer is given up after this grace; long enough
      // here for the app to show it and its sender to choose to wait.
      env: { E2E_DROP_ACK: dropAck, NUPHOS_TURN_OFFLINE_GRACE_MS: '120000' },
    },
  })

  desktop = await startDesktop(stack.apiUrl)
  const { page } = desktop

  page.setDefaultTimeout(30_000)
  for (const scenario of signInScenarios) await scenario.run(page, stack, desktop)
  for (const scenario of computerWaitScenarios) {
    console.log(`\n# ${scenario.name}`)
    try {
      await scenario.run(page, stack)
    } catch (error) {
      check(scenario.name, false, error instanceof Error ? error.message : String(error))
      await page
        .screenshot({ path: join(artifacts, `computer-wait-failed-${String(results.length)}.png`) })
        .catch(() => {})
    }
  }
  console.log('\n# Fifty holds across two replicas, with a lost Redis queue')
  await checkComputerWaitReplicas(stack)
} catch (error) {
  console.error(error)
  outcome.failed = true
} finally {
  writeFileSync(join(artifacts, 'computer-wait-results.txt'), `${results.join('\n')}\n`)
  await desktop?.close(outcome.failed)
  await stopAll()
}

console.log(
  `\n${outcome.failed ? 'FAILED' : 'PASSED'}: ${String(results.filter((line) => line.startsWith('PASS')).length)} checks passed, ${String(results.filter((line) => line.startsWith('FAIL')).length)} failed`,
)
process.exit(outcome.failed ? 1 : 0)
