// The proof that ties a sign-in session to a Vault device it holds the key of (MEP-539): the
// device asks for a challenge, answers it with its key, and the session counts as that device for
// approving and removing others. Not found unless MEXERICA_VAULT_APPROVAL_V2 is on.
import { Hono } from 'hono'
import { z } from 'zod'

import { zv } from '@/lib/validate'

import { challengeDevice, proveDevice } from './approval'

import type { AuthVariables } from '@/middleware/auth'

const id = z.string().uuid()
const answer = z.string().regex(/^[A-Za-z0-9+/]{43}=$/)

export function vaultApprovalRoutes() {
  return new Hono<{ Variables: AuthVariables }>()
    .post('/devices/:id/challenge', async (c) => {
      const deviceId = c.req.param('id')

      if (!id.safeParse(deviceId).success) return c.json({ error: 'not_found' }, 404)

      return c.json(await challengeDevice(c.get('userId'), c.get('sessionId'), deviceId))
    })
    .post('/devices/proof', zv('json', z.object({ challengeId: id, answer })), async (c) => {
      const { challengeId, answer: given } = c.req.valid('json')

      return c.json(await proveDevice(c.get('userId'), c.get('sessionId'), challengeId, given))
    })
}
