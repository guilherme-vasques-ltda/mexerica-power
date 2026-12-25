import { Hono } from 'hono'

import type { AgentZeaburVars } from '@/routes/agent-sessions/shared'
import type { Context } from 'hono'

import { agentSubjectId } from '@/lib/agents/identity'
import { canMintCredentials } from '@/lib/byos/credential-role'
import { decryptZeaburToken } from '@/lib/byos/secrets'
import { listZeaburProjects, listZeaburServers } from '@/lib/byos/zeabur'
import { AppError } from '@/lib/errors'
import { requireZeaburProvider } from '@/middleware/auth'
import { agentPrincipals, requireSelectedBinding } from '@/routes/agent-sessions/shared'

export const zeaburScoped = new Hono<{ Variables: AgentZeaburVars }>()

zeaburScoped.use('*', requireZeaburProvider())
zeaburScoped.use('*', requireSelectedBinding('zeaburId', 'Zeabur provider'))

// Credential use is editor-level; connector management remains administrator-only.
zeaburScoped.get('/credentials', async (c) => {
  if (!(await canMintCredentials(c.get('teamId'), agentPrincipals(c)))) {
    throw new AppError(403, 'forbidden', 'Requires one of: ADMINISTRATOR, EDITOR')
  }
  const agent = c.get('agent')

  c.header('X-Atlas-Agent', agentSubjectId(agent))
  c.header('Cache-Control', 'no-store')
  c.header('Pragma', 'no-cache')

  return c.json({
    zeaburId: c.get('zeaburId'),
    kind: c.get('zeaburKind'),
    name: c.get('zeaburName'),
    token: decryptZeaburToken(c.get('zeaburEncryptedToken')),
    authType: 'personal_access_token',
  })
})

function handle(c: Context<{ Variables: AgentZeaburVars }>) {
  return {
    token: decryptZeaburToken(c.get('zeaburEncryptedToken')),
    zeaburId: c.get('zeaburId'),
    kind: c.get('zeaburKind'),
  }
}

zeaburScoped.get('/projects', async (c) => {
  const projects = await listZeaburProjects(handle(c))

  return c.json({ projects })
})

zeaburScoped.get('/servers', async (c) => {
  const servers = await listZeaburServers(handle(c))

  return c.json({ servers })
})
