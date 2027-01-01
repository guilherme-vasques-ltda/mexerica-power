import { expect, test } from 'bun:test'

import { redactRepeated } from './repeated'

test('a secret is hidden every time, and repeated plain text stays as it is', () => {
  const key = 'password=hunter2hunter2'

  for (let time = 0; time < 3; time++) {
    expect(redactRepeated('GET')).toBe('GET')
    expect(redactRepeated(key)).not.toContain('hunter2')
  }
})
