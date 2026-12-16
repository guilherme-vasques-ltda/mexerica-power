// Workspace tool-credits wallet routes over MEXERICA_BILLING_URL (MEP-834).
// Works for every workspace (Light, Power, or no Cloud plan) and hides purchase UI on self-host.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { hasTeamRecallByok } from '@/lib/meetings/byok-store'
import { billingBaseUrl } from '@/lib/meetings/credits'
import { zv } from '@/lib/validate'
import { usageEvents } from '@/mexerica/metering/events'
import { requireKeyOwner } from '@/mexerica/voice/key-owner'
import { requireTeamRole } from '@/middleware/auth'

import type { TeamAuthVariables } from '@/middleware/auth'

const BILLING_TIMEOUT_MS = 10_000
const USAGE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

const checkoutSchema = z
  .object({
    packId: z.string().trim().min(1).max(120).optional(),
  })
  .strict()

export type ToolUsageBreakdownRow = {
  service: string
  requests: number
  seconds: number
  characters: number
}

async function aggregateToolUsage(teamId: string): Promise<ToolUsageBreakdownRow[]> {
  try {
    const since = new Date(Date.now() - USAGE_WINDOW_MS)
    const docs = await usageEvents()
      .find({ teamId, keySource: 'ours', at: { $gte: since } })
      .toArray()
    const byService = new Map<string, ToolUsageBreakdownRow>()

    for (const doc of docs) {
      const row = byService.get(doc.service) ?? {
        service: doc.service,
        requests: 0,
        seconds: 0,
        characters: 0,
      }

      row.requests += 1
      if (typeof doc.units.seconds === 'number') row.seconds += doc.units.seconds
      if (typeof doc.units.characters === 'number') row.characters += doc.units.characters
      byService.set(doc.service, row)
    }

    return [...byService.values()].sort((a, b) => b.requests - a.requests)
  } catch {
    return []
  }
}

function forwardAuthHeaders(authHeader: string | undefined): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const serviceToken = config.box.billingServiceToken?.trim()

  if (authHeader) headers.Authorization = authHeader
  else if (serviceToken) headers.Authorization = `Bearer ${serviceToken}`

  return headers
}

export const toolCreditsRoutes = new Hono<{ Variables: TeamAuthVariables }>()

toolCreditsRoutes.get('/', async (c) => {
  const teamId = c.get('teamId')
  const base = billingBaseUrl()
  const [hasRecallByok, usageByTool] = await Promise.all([
    hasTeamRecallByok(teamId).catch(() => false),
    aggregateToolUsage(teamId),
  ])

  if (!base) {
    return c.json({
      enabled: false as const,
      hasRecallByok,
      usageByTool,
    })
  }

  let balanceCredits: number | null = null
  let balanceLabel: string | null = null
  let currency: string | null = null
  let balanceUnavailable = false

  try {
    const response = await fetch(`${base}/teams/${encodeURIComponent(teamId)}/tool-credits`, {
      method: 'GET',
      headers: forwardAuthHeaders(c.req.header('Authorization')),
      redirect: 'error',
      signal: AbortSignal.timeout(BILLING_TIMEOUT_MS),
    })

    if (response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        balanceCredits?: unknown
        balanceLabel?: unknown
        currency?: unknown
      } | null

      if (typeof payload?.balanceCredits === 'number') balanceCredits = payload.balanceCredits
      if (typeof payload?.balanceLabel === 'string') balanceLabel = payload.balanceLabel
      if (typeof payload?.currency === 'string') currency = payload.currency
    } else {
      balanceUnavailable = true
    }
  } catch {
    balanceUnavailable = true
  }

  return c.json({
    enabled: true as const,
    billingUrl: base,
    hasRecallByok,
    balanceCredits,
    balanceLabel,
    currency,
    balanceUnavailable,
    usageByTool,
  })
})

toolCreditsRoutes.post(
  '/checkout',
  requireTeamRole('ADMINISTRATOR'),
  requireKeyOwner,
  zv('json', checkoutSchema),
  async (c) => {
    const base = billingBaseUrl()

    if (!base) {
      throw new AppError(
        404,
        'billing_not_configured',
        'Tool credits billing is not configured on this deployment.',
      )
    }
    const teamId = c.get('teamId')
    const body = c.req.valid('json')
    let response: Response

    try {
      response = await fetch(`${base}/teams/${encodeURIComponent(teamId)}/tool-credits/checkout`, {
        method: 'POST',
        headers: forwardAuthHeaders(c.req.header('Authorization')),
        body: JSON.stringify(body.packId ? { packId: body.packId } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(BILLING_TIMEOUT_MS),
      })
    } catch {
      throw new AppError(502, 'billing_unreachable', 'Could not reach the billing service.')
    }

    const payload = (await response.json().catch(() => null)) as {
      url?: unknown
      error?: unknown
      message?: unknown
    } | null

    if (!response.ok || typeof payload?.url !== 'string' || !payload.url) {
      throw new AppError(
        response.status === 402 ? 402 : 502,
        typeof payload?.error === 'string' ? payload.error : 'billing_checkout_failed',
        typeof payload?.message === 'string'
          ? payload.message
          : 'Could not open tool credits checkout.',
      )
    }

    return c.json({ url: payload.url })
  },
)
