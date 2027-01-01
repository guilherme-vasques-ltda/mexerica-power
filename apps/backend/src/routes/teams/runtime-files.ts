import { z } from 'zod'

import {
  listRuntimeFiles,
  readRuntimeFile,
  shareRuntimeFile,
} from '@/lib/claude-code-preview/runtime-file'
import { zv } from '@/lib/validate'
import { isAgentCaller } from '@/mexerica/berga/guard'
import { cloudWorkDeps } from '@/mexerica/cloud-work/deps'
import { wakeForFiles } from '@/mexerica/cloud-work/open-files'
import { refuseAgentIntoReserved } from '@/routes/agent/reserved-guard'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

const runtimeFileSchema = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
  path: z.string().min(1).max(4096),
})

/** Mexerica: a person, never an agent, opening a file brings back a cloud computer asleep. */
async function wake(
  c: Context<{ Variables: TeamAuthVariables }>,
  runtimeId: string,
  sessionId: string,
) {
  if (isAgentCaller(c)) return
  await wakeForFiles(
    { teamId: c.get('teamId'), userId: c.get('userId'), runtimeId, sessionId },
    cloudWorkDeps(),
  )
}

export function registerRuntimeFileRoutes(teamScoped: Hono<{ Variables: TeamAuthVariables }>) {
  teamScoped.get(
    '/agent-runtimes/:runtimeId/files/content',
    zv('query', runtimeFileSchema),
    async (c) => {
      const { sessionId, path } = c.req.valid('query')

      await refuseAgentIntoReserved(c, sessionId)
      await wake(c, c.req.param('runtimeId'), sessionId)
      c.header('Cache-Control', 'no-store')

      return c.json(
        await readRuntimeFile(
          c.get('teamId'),
          c.get('userId'),
          c.req.param('runtimeId'),
          sessionId,
          path,
        ),
      )
    },
  )
  teamScoped.get('/agent-runtimes/:runtimeId/files', zv('query', runtimeFileSchema), async (c) => {
    const { sessionId, path } = c.req.valid('query')

    await refuseAgentIntoReserved(c, sessionId)
    await wake(c, c.req.param('runtimeId'), sessionId)
    c.header('Cache-Control', 'no-store')

    return c.json(
      await listRuntimeFiles(
        c.get('teamId'),
        c.get('userId'),
        c.req.param('runtimeId'),
        sessionId,
        path,
      ),
    )
  })
  // A file too large for the inline preview, moved through the transfer store.
  teamScoped.post(
    '/agent-runtimes/:runtimeId/files/transfer',
    zv('json', runtimeFileSchema),
    async (c) => {
      const { sessionId, path } = c.req.valid('json')

      await refuseAgentIntoReserved(c, sessionId)
      await wake(c, c.req.param('runtimeId'), sessionId)

      return c.json(
        await shareRuntimeFile(
          c.get('teamId'),
          c.get('userId'),
          c.req.param('runtimeId'),
          sessionId,
          path,
        ),
        201,
      )
    },
  )
}
