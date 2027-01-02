// Analyze all, mounted at /teams/:teamId/mexerica-skill-checkup: what is wrong with the skills that
// are already here, and the repairs a person confirms in the app. An old server answers 404 and the
// Skills page shows nothing new.
import { Hono } from 'hono'
import { z } from 'zod'

import { zv } from '@/lib/validate'

import { appSessionGate, isAppSession, requireRole, scopeOf } from '../skill-packs/scope-gates'
import { holdLocalSkillEdit } from '../skill-packs/stored-origins'
import { QUOTED } from '../skill-validation/notes'

import { checkUpSkills } from './checkup'
import { describeSkill, findPassages, removePassages } from './fixes'

import type { ScopeContext, ScopeVariables } from '../skill-packs/scope-gates'

const name = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/u)
const passage = z.object({
  name,
  code: z.enum([...QUOTED]),
  path: z.string().min(1).max(1024),
})
const removal = passage.extend({ digest: z.string().regex(/^[0-9a-f]{64}$/u) })
const described = z.object({ name, description: z.string().trim().min(1).max(1000) })

const gates = [requireRole('ADMINISTRATOR', 'EDITOR'), appSessionGate('skills')] as const
const contextOf = (c: ScopeContext) => ({
  mutationId: c.get('requestId'),
  actor: {
    userId: c.get('userId'),
    source: 'desktop' as const,
    requestId: c.get('requestId'),
    appSession: isAppSession(c),
  },
})

export function createSkillCheckupRoutes() {
  const app = new Hono<{ Variables: ScopeVariables }>()

  app.get('/capabilities', (c) => c.json({ skillCheckup: 1 }))
  app.get('/', async (c) => c.json({ skills: await checkUpSkills(scopeOf(c)) }))
  app.post('/passages', ...gates, zv('json', passage), async (c) =>
    c.json(await findPassages(scopeOf(c), c.req.valid('json'))),
  )
  app.post('/remove-passages', ...gates, zv('json', removal), async (c) => {
    const input = c.req.valid('json')
    const scope = scopeOf(c)

    await using _hold = await holdLocalSkillEdit(scope, {
      key: `skills/${input.name}/${input.path}`,
    })

    return c.json(await removePassages(scope, input, contextOf(c)))
  })
  app.post('/description', ...gates, zv('json', described), async (c) => {
    const input = c.req.valid('json')
    const scope = scopeOf(c)

    await using _hold = await holdLocalSkillEdit(scope, { key: `skills/${input.name}/SKILL.md` })

    return c.json(await describeSkill(scope, input, contextOf(c)))
  })

  return app
}
