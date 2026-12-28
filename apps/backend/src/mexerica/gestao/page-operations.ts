// Published pages, for whoever answers a report: whose page an address is and the month in
// numbers. Never a title or what the page says. Suspending an account is one of the actions on a
// person, confirmed like the others.
import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { callPages } from '../pages/gateway'

import { PAGES_READ } from './contract'

import type { Operation, OperationResult } from './operations'

const OFF: OperationResult = { status: 409, body: { error: { code: 'pages_off' } } }

/** No page there: nobody took the address, or it is one nobody can take. */
const NO_PAGE = new Set(['pages_unavailable', 'pages_invalid'])
const TOTALS = ['created', 'private', 'shared', 'accounts', 'bytes', 'suspended', 'waiting', 'late']

/** The page's name, from its whole address or typed alone; null for any other address. */
export function slugOf(address: unknown): string | null {
  if (typeof address !== 'string' || address.length > 2000) return null
  const typed = address.trim().toLowerCase()
  const host = URL.parse(typed.includes('://') ? typed : `https://${typed}`)?.hostname ?? ''

  return /^([a-z0-9-]{1,63})(?:\.mexerica\.page)?$/.exec(host)?.[1] ?? null
}

export function pageOperations(
  termHmac: (term: string) => string,
  settings = () => config.mexericaPages,
): Record<string, Operation> {
  return {
    'POST /v1/pages/find': {
      action: 'pages.find',
      capability: PAGES_READ,
      limit: 'search',
      run: async ({ body }) => {
        const slug = slugOf(body.address)
        const pages = settings()

        if (!slug) return { status: 400, body: { error: { code: 'invalid_address' } } }
        if (!pages) return OFF
        const found = await callPages(pages, 'find', '', { slug }).catch((error: unknown) => {
          if (error instanceof AppError && NO_PAGE.has(error.code)) return null
          throw error
        })

        return {
          body: {
            page: found && {
              slug,
              accountId: found.owner,
              visibility: found.visibility,
              updatedAt:
                found.updated === undefined ? null : new Date(found.updated * 1000).toISOString(),
              suspended: found.suspended === 1,
              ...([0, 1].includes(found.suspendedByPages ?? -1) &&
              [0, 1].includes(found.suspendedByReports ?? -1)
                ? {
                    suspendedByPages: found.suspendedByPages === 1,
                    suspendedByReports: found.suspendedByReports === 1,
                  }
                : {}),
            },
          },
          termHmac: termHmac(slug),
          ...(found ? { target: { kind: 'account' as const, id: found.owner } } : {}),
        }
      },
    },
    'GET /v1/pages/report': {
      action: 'pages.report',
      capability: PAGES_READ,
      limit: 'read',
      run: async () => {
        const pages = settings()

        if (!pages) return OFF
        const { month, totals } = await callPages(pages, 'report', '', {})

        return {
          body: {
            month,
            totals: Object.fromEntries(TOTALS.map((name) => [name, totals[name]])),
          },
        }
      },
    },
  }
}
