import { afterEach, expect, test } from 'bun:test'

import { appendLinearWorkspaceLines } from './credential-prompt-sections-saas'

const savedLinearFlag = process.env.MEXERICA_LINEAR

afterEach(() => {
  if (savedLinearFlag === undefined) delete process.env.MEXERICA_LINEAR
  else process.env.MEXERICA_LINEAR = savedLinearFlag
})

const workspace = [{ workspaceId: 'ws-1', label: 'Time', workspaceName: 'Org' }] as never

test('the Linear workspace prompt omits the proxy setup command while native Linear is on', () => {
  delete process.env.MEXERICA_LINEAR
  const lines: string[] = []

  appendLinearWorkspaceLines(lines, workspace, 'team-1')
  const text = lines.join('\n')

  expect(text).toContain('workspaceId=ws-1; label=Time; workspaceName=Org')
  expect(text).not.toContain('setupCommand')
  expect(text).not.toContain('skills/linear')
  process.env.MEXERICA_LINEAR = 'off'
  const proxyLines: string[] = []

  appendLinearWorkspaceLines(proxyLines, workspace, 'team-1')
  expect(proxyLines.join('\n')).toContain(
    'setupCommand="bash skills/linear/scripts/setup-credentials.sh team-1 ws-1"',
  )
})
