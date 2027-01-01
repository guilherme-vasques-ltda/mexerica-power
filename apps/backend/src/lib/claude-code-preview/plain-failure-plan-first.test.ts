import { expect, test } from 'bun:test'

import { OpenAbRpcError } from './openab-acp-errors'
import { plainTurnFailure } from './plain-failure'

test("a plan refused for the project's own OpenCode settings says what to do instead", () => {
  const refused = new OpenAbRpcError(
    'The plan did not start: this project has its own OpenCode settings or plugins, which can run before you approve.',
    -32603,
  )

  expect(plainTurnFailure(refused)).toContain('Choose Claude Code or Codex')
})

test('a project OpenCode 1 does not open says how to go on', () => {
  const message =
    'OpenCode 1 does not open this project in Mexerica, because the project has its own plugins. Move this computer to OpenCode 2 and send your message again, or choose another AI for the Agent.'

  expect(plainTurnFailure(new OpenAbRpcError(`Internal error: ${message}`, -32603))).toBe(message)
})
