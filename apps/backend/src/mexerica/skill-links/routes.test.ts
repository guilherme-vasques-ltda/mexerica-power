import { describe, expect, test } from 'bun:test'

import { errorHandler } from '@/lib/errors'

import { createSkillLinkRoutes, skillLinkCapabilities } from './routes'

describe('skill link routes', () => {
  test('announce links only when on, so an old app or a server without them reads nothing', () => {
    expect(skillLinkCapabilities(true)).toEqual({ skillLinks: 1 })
    expect(skillLinkCapabilities(false)).toEqual({})
  })

  test('answer 404 for everything but capabilities when off', async () => {
    const app = createSkillLinkRoutes(() => false)

    app.onError(errorHandler)
    const caps = await app.request('/capabilities')
    const list = await app.request('/')

    expect(await caps.json()).toEqual({})
    expect(list.status).toBe(404)
  })
})
