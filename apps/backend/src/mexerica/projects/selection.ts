import { bodyLimit } from 'hono/body-limit'
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { preview, selectionSchema } from '../wiki-source'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Hono } from 'hono'

export function registerSelection(app: Hono<{ Variables: TeamAuthVariables }>) {
  app.post(
    '/wiki-selection',
    bodyLimit({ maxSize: 1_600_000 }),
    zv('json', selectionSchema),
    async (c) => {
      if (!config.wikiReferences || !c.get('sessionId') || c.get('cliToken'))
        throw new AppError(404, 'not_found', 'Not found')

      return c.json(
        await preview({ teamId: c.get('teamId'), userId: c.get('userId') }, c.req.valid('json')),
      )
    },
  )
}

export function wikiCapabilities(
  notes: boolean,
  role: TeamAuthVariables['teamRole'],
  shared: boolean,
) {
  return {
    ...(config.wikiReferences && shared ? { wikiSelection: 1 } : {}),
    ...(config.wikiReferences && notes ? { projectWiki: 1, writeNotes: role !== 'VIEWER' } : {}),
  }
}
