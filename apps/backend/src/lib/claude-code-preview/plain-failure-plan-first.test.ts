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
