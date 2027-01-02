import { isRecord, opaque } from '../../../../shared/mexerica/chrome-wire-values.ts'
import { PAGE_DISCOVERY } from '../../../../shared/mexerica/skyberga-chrome-wire.ts'
import { webOrigin } from '../../../mexerica/cua-browser-policy.ts'
import { proveChromePage } from './chrome-window-proof.ts'

import type { HumanPageAsk } from './chrome-page-ask.ts'
import type { chromePageServer } from './chrome-page-server.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { ChromePageScope } from '../../../../shared/mexerica/skyberga-chrome-permission.ts'

type Server = Awaited<ReturnType<typeof chromePageServer>>
type NativeProof = Pick<Parameters<typeof proveChromePage>[1], 'front' | 'read'>

function addressFrom(raw: unknown) {
  if (!isRecord(raw)) return null
  const { tabId, windowId, documentId, origin } = raw

  return typeof tabId === 'number' &&
    Number.isSafeInteger(tabId) &&
    tabId >= 0 &&
    typeof windowId === 'number' &&
    Number.isSafeInteger(windowId) &&
    windowId >= 0 &&
    opaque(documentId) &&
    typeof origin === 'string' &&
    webOrigin(origin)?.origin === origin
    ? { tabId, windowId, documentId, origin }
    : null
}

export async function readChromeControls(
  server: Server,
  person: HumanPageAsk,
  grant: SkybergaGrant,
  native: NativeProof,
  scope: ChromePageScope,
  allows: (origin?: string) => boolean,
  signal: AbortSignal,
) {
  const live = AbortSignal.any([signal, person.signal])
  const allowed = (origin?: string) =>
    !live.aborted &&
    grant.mode === 'act' &&
    grant.sessionId === person.sessionId &&
    grant.generation === person.generation &&
    allows(origin)

  if (!allowed()) return { status: 'unavailable' } as const
  const request = person.messageId
  const discovery = server.begin({ ...PAGE_DISCOVERY, request }, allowed)

  if (!discovery) return { status: 'unavailable' } as const
  const found = await discovery.call({ phase: 'discover', scope }, live)
  const address = found.state === 'answered' && addressFrom(found.data)

  if (!address || !allowed(address.origin)) return { status: 'unavailable' } as const
  const exchange = server.begin({ ...address, request }, () => allowed(address.origin))

  if (!exchange) return { status: 'unavailable' } as const
  const installation = exchange.installation
  const document = { ...address, installation }
  const call = async (phase: string, within: AbortSignal, marker?: string) => {
    const result = await exchange.call({ phase, marker }, within)

    return result.state === 'answered' && isRecord(result.data) ? result.data : null
  }
  const proof = await proveChromePage(
    document,
    {
      ...native,
      mark: async (marker, within) => (await call('mark', within, marker))?.ok === true,
      confirm: async (marker, within) =>
        (await call('confirm', within, marker))?.ok === true ? { ...document, marker } : null,
    },
    live,
  )

  if (!proof) return { status: 'unavailable' } as const
  const outcome = await call('controls', live)

  if (!allowed(address.origin) || !outcome) return { status: 'stale' } as const
  if (outcome.otherSite === true) return { status: 'other_site' } as const
  if (outcome.protected === true) return { status: 'protected' } as const
  if (outcome.ok !== true || !Array.isArray(outcome.controls) || typeof outcome.cut !== 'boolean')
    return { status: 'stale' } as const

  return {
    status: 'read',
    proof,
    controls: outcome.controls as unknown[],
    cut: outcome.cut,
  } as const
}
