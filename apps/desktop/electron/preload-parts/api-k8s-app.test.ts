import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// The preload is bundled and its imports are extensionless, so it cannot load under the test
// runner: the channel pairing is read from the sources instead.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('the agent focus deep link is subscribed where main queues it', () => {
  assert.match(
    read('./api-k8s-app.ts'),
    /onAgentFocusDeepLink:[^]*?subscribeDeepLink\('deep-link:agent-focus', cb\)/,
  )
  assert.match(
    read('../main/deep-links.ts'),
    /queueDeepLink\('deep-link:agent-focus', payload, stillValid\)/,
  )
})
