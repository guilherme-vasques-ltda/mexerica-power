import { expect, test } from 'bun:test'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { ownTerminal, useSharedTerminal } from '@/lib/test/doubles/shared-terminal'

import { previewSessionAccess } from '@/lib/claude-code-preview/credentials-mcp'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'

usePlanFirst(noPlanFirst)
useSharedTerminal(ownTerminal)

test('coordination bearer works only on the exact native tools mount, including renewal', async () => {
  const path = '/agent-sessions/session/teams/team/mcp-tools'

  for (const includeCustomMcp of [true, false]) {
    const access = await previewSessionAccess('session', 'team', 'owner', 'owner', {
      backendUrl: 'https://test.invalid',
      coordinationOnly: true,
      includeCustomMcp,
    })
    const bearer = access.runtimeEnv?.NUPHOS_TOKEN ?? ''

    expect(access.mcpServers.map((server) => server.name)).toEqual(['nuphos-tools'])
    expect(verifyPreviewMcpToken(bearer)).toBeNull()
    expect(verifyPreviewMcpToken(bearer, path)).toMatchObject({ sid: 'session', own: 'owner' })
    expect(verifyPreviewMcpToken(bearer, path.replace('mcp-tools', 'mcp'))).toBeNull()
    expect(verifyPreviewMcpToken(bearer, path.replace('session/', 'other/'))).toBeNull()
    expect(verifyPreviewMcpToken(bearer, path.replace('team/', 'another/'))).toBeNull()
    expect(access.runtimeEnv?.NUPHOS_BACKEND_URL).toBe('https://test.invalid')
    expect(access.runtimeEnv).not.toHaveProperty('NUPHOS_RUNTIME_SKILLS_TOKEN')
  }
})
