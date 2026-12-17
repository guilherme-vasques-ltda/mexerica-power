import { z } from 'zod'

import { config } from '@/config'
import { composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'

import { pluginsBrandText } from './brand'

/**
 * The project's own toolkits at the catalog provider (custom MCP servers), listed beside the
 * catalog and connected like any other service. Only toolkits shared with every user of the
 * project are listed (no `user_id` is sent), and only those that sign in through OAuth: a
 * no-auth or key toolkit is not offered here.
 */

const ttlMs = 5 * 60 * 1000
const limit = 200
const signIn = new Set(['DCR_OAUTH', 'OAUTH2'])

/** Our category id for them; apps that do not know it file them under "More services". */
export const CUSTOM_CATEGORY = 'yours'

export const isCustomSlug = (slug: string) => /^custom_[a-z0-9_-]+$/u.test(slug)

const schemeName = (scheme: unknown) =>
  typeof scheme === 'string'
    ? scheme
    : scheme && typeof scheme === 'object' && 'mode' in scheme
      ? String(scheme.mode)
      : ''

const customSchema = z.object({
  slug: z.string().min(1).max(100),
  name: z.string().max(200),
  type: z.literal('custom'),
  auth_schemes: z.array(z.unknown()).optional().catch([]),
  composio_managed_auth_schemes: z.array(z.unknown()).optional().catch([]),
  meta: z
    .object({ logo: z.string().optional().catch(undefined) })
    .passthrough()
    .optional(),
})

export function customService(raw: unknown) {
  const row = customSchema.safeParse(raw)

  if (!row.success) return []
  const slug = row.data.slug.toLowerCase()
  const schemes = [
    ...(row.data.auth_schemes ?? []),
    ...(row.data.composio_managed_auth_schemes ?? []),
  ].map((scheme) => schemeName(scheme).toUpperCase())

  if (!isCustomSlug(slug) || !schemes.some((scheme) => signIn.has(scheme))) return []
  const logo = URL.parse(row.data.meta?.logo ?? '')

  return [
    {
      slug,
      name: pluginsBrandText(row.data.name),
      description: '',
      logoUrl: logo?.protocol === 'https:' && !logo.username && !logo.password ? logo.href : null,
      authState: 'composio_managed' as const,
      category: CUSTOM_CATEGORY,
    },
  ]
}

export type CustomService = ReturnType<typeof customService>[number]

export function createCustomToolkits(
  request = composioRequest<unknown>,
  options: { enabled?: () => boolean; now?: () => number } = {},
) {
  const enabled = options.enabled ?? (() => config.byos.mexericaComposioCustomToolkits)
  const now = options.now ?? Date.now
  let kept: { items: CustomService[]; expires: number } | null = null
  let reading: Promise<CustomService[]> | null = null

  async function read() {
    const raw = await request('GET', `/toolkits?type=custom&limit=${String(limit)}`)
    const items = (raw as { items?: unknown } | null)?.items

    return Array.isArray(items) ? items.flatMap(customService) : []
  }

  /** The shared custom toolkits, kept 5 minutes; none when the switch is off. */
  async function list(): Promise<CustomService[]> {
    if (!enabled()) return []
    if (kept && kept.expires > now()) return kept.items
    reading ??= read()
      .then((items) => {
        kept = { items, expires: now() + ttlMs }

        return items
      })
      .finally(() => {
        reading = null
      })

    return reading
  }

  return {
    list,
    async find(slug: string) {
      const found = isCustomSlug(slug)
        ? (
            await list().catch(() => {
              throw new AppError(
                503,
                'composio_catalog_unavailable',
                'Could not read the Composio catalog',
              )
            })
          ).find((item) => item.slug === slug)
        : undefined

      if (!found) {
        throw new AppError(404, 'composio_catalog_service_not_found', 'Catalog service not found')
      }

      return found
    },
  }
}

type AuthConfig = { id: string; created_at?: string; auth_scheme?: string }

const authConfigIds = new Map<string, Promise<string>>()

/**
 * The auth config the provider made for a custom toolkit: the oldest one that signs in. Nothing
 * is created here; a toolkit without one cannot be connected.
 */
export function customAuthConfigId(toolkit: string, request = composioRequest<unknown>) {
  let id = authConfigIds.get(toolkit)

  if (!id) {
    id = request('GET', `/auth_configs?toolkit_slug=${encodeURIComponent(toolkit)}&limit=200`).then(
      (raw) => {
        const items = ((raw as { items?: AuthConfig[] } | null)?.items ?? []).filter(
          (item) =>
            typeof item.id === 'string' &&
            item.id !== '' &&
            signIn.has((item.auth_scheme ?? '').toUpperCase()),
        )
        const oldest = items.toSorted(
          (a, b) =>
            (a.created_at ?? '').localeCompare(b.created_at ?? '') || a.id.localeCompare(b.id),
        )[0]

        if (!oldest) {
          throw new AppError(
            503,
            'composio_auth_config_missing',
            `The Composio project has no sign-in auth config for ${toolkit}`,
          )
        }

        return oldest.id
      },
    )
    id.catch(() => authConfigIds.delete(toolkit))
    authConfigIds.set(toolkit, id)
  }

  return id
}
