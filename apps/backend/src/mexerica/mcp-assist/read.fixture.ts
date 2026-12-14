import { z } from 'zod'

const page = z.strictObject({
  limit: z.number().int().min(1).max(20).default(10),
  order: z.enum(['asc', 'desc']).default('asc'),
  cursor: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,80}$/u)
    .optional(),
})
const rows = z.object({ items: z.array(z.object({ title: z.string().max(120) })).max(20) })

export const pageProfile = (fingerprint: string) => ({
  profile: 'page-v1',
  issuer: 'https://example.com',
  resource: 'https://example.com/mcp',
  scopes: ['catalog:read'],
  name: 'list',
  fingerprint,
  arguments: (value: unknown) => page.parse(value),
  project: (value: unknown) => rows.parse(value),
})
