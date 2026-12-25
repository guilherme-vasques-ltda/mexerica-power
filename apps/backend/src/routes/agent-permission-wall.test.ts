import { expect, test } from 'bun:test'

import { renderPermissionWallPrompt } from './agent/permission-wall'

test('permission failures explain the gap and support a locally authenticated CLI', () => {
  const prompt = renderPermissionWallPrompt()

  expect(prompt).toContain('Verify its account/project/subscription and identity')
  expect(prompt).not.toContain('permission-admin')
})
