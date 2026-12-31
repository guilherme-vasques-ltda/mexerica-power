import { Hono } from 'hono'
import { z } from 'zod'

import { zv } from '@/lib/validate'

import { councilId } from '../council/types'

import { readJournal, updateJournal } from './journal'
import { decisionChange } from './policy'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }
const scope = (c: Context<Env>) => ({ teamId: c.get('teamId'), userId: c.get('userId') })
const id = zv('param', z.object({ id: councilId }))

export function decisionRoutes() {
  const app = new Hono<Env>()

  app.get('/:id', id, async (c) => c.json(await readJournal(scope(c), c.req.valid('param').id)))
  app.post('/:id', id, zv('json', decisionChange), async (c) =>
    c.json(
      await updateJournal(
        { ...scope(c), role: c.get('teamRole') },
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
    ),
  )

  return app
}
