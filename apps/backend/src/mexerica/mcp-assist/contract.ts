import { z } from 'zod'

export const ASSISTED_MCP = false

export const grantSchema = z.strictObject({
  profile: z.string().regex(/^[a-z0-9-]{1,64}-v[1-9]\d{0,5}$/u),
  id: z.string().uuid(),
  serverId: z.string().min(1),
  userId: z.string().min(1),
  teamId: z.string().min(1),
  deviceId: z.string().min(1),
  revision: z.string().min(1),
  botId: z.string().min(1),
  sessionId: z.string().min(1),
  requestId: z.string().min(1),
  issuer: z.string().url(),
  resource: z.string().url(),
  scopes: z
    .array(z.string().regex(/^(?:[\w.-]+:)*read$/u))
    .min(1)
    .max(100)
    .refine((scopes) => new Set(scopes).size === scopes.length),
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/u),
})
export type Grant = z.infer<typeof grantSchema>
