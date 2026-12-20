// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { createIdleReplay } from './replay'

test('leaves small and oversized replays as they were', async () => {
  const small = createIdleReplay()
  const large = createIdleReplay()
  const highlyEscaped = createIdleReplay()

  for (const replay of [small, large, highlyEscaped]) replay.persisted = true
  small.read().push('small')
  large.read().push('L'.repeat(4 * 1024 * 1024 + 1))
  highlyEscaped.read().push('\n'.repeat(3 * 1024 * 1024))
  for (const replay of [small, large, highlyEscaped]) {
    const original = replay.read()

    expect(await replay.prepare()).toBeUndefined()
    expect(replay.read()).toBe(original)
  }
})
