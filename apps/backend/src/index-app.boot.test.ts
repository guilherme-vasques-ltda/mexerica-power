// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

const BOOT = `
await import('@/index-app')
await Bun.sleep(200)
console.log('index-app imported')
const { slackDecisionCardHooks } = await import('@/mexerica/slack-decision-hooks')
slackDecisionCardHooks()
console.log('slack decision card hooks registered')
process.exit(0)
`

describe('index-app at import', () => {
  test('builds the app without a connected database and leaves no rejection behind', async () => {
    const child = Bun.spawn([process.execPath, '-e', BOOT], {
      cwd: `${import.meta.dir}/..`,
      env: process.env,
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [stdout, stderr] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])

    expect(stderr).not.toContain('Database not connected')
    expect(stdout).toContain('index-app imported')
    // lib/agent/db reaches the Slack decision cards only through these hooks.
    expect(stdout).toContain('slack decision card hooks registered')
  }, 60_000)
})
