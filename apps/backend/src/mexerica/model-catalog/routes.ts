import { Hono } from 'hono'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { catalogView } from './catalog'
import { mongoModelCatalogStore } from './store'

import type { ModelCatalogStore } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const enabled = () => config.mexericaModelCatalog

/** Announced in the Bots capabilities: an app reads the catalog only where the server has it. */
export const modelCatalogCapabilities = (on = enabled) => (on() ? { modelCatalog: 1 } : {})

/** The public model catalog, read by any member. It holds nothing about the team or a person. */
export function createModelCatalogRoutes(
  store: Pick<ModelCatalogStore, 'read'> = mongoModelCatalogStore(),
  on = enabled,
  now = () => new Date(),
) {
  return new Hono<{ Variables: TeamAuthVariables }>().get('/', async (c) => {
    if (!on()) throw new AppError(404, 'not_found', 'The model catalog is not available')
    const state = await store.read()

    return c.json({ catalog: state && catalogView(state, now()) })
  })
}
