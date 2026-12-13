import { expect, test } from 'bun:test'

import { clientShown } from './access'

test("a session's client shows only when it looks like an app's name and version", () => {
  for (const ok of ['mexerica-desktop/0.168.0', 'mexerica-ios/1.2.3', 'cli/0.36.4-beta.1'])
    expect(clientShown(ok)).toBe(ok)
  for (const bad of [
    undefined,
    null,
    7,
    '',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    '<img src=x onerror=alert(1)>/1.0.0',
    'ana@example.com/1.0.0',
    `app/${'9'.repeat(20)}.0.0`,
    'x'.repeat(300),
  ])
    expect(clientShown(bad)).toBeNull()
})
