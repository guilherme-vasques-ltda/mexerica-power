// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMemo, useRef, useState } from 'react'

import { isLoopbackUrl, urlProblem } from '../../views/settings/customProviderDraft'

import { keyIssuerConflict } from './apiKeyIssuer'
import { chosenModels, providerEndpoint } from './catalog'
import { validModel } from './checks'
import {
  capabilitySummary,
  choosableModels,
  modelLimit,
  toolTestAllowed,
} from './modelCapabilities'

import type { ConnectAiProvider } from './catalog'
import type { CheckInput, CheckResult } from './checks'
import type { CustomProviderInput } from '../../api'
import type { CompatibleProtocol } from '../compatible-provider-types'

export const hostOf = (url: string) => URL.parse(url.trim())?.hostname ?? ''

type Action = CheckInput['action']
export type Status = CheckResult['status'] | 'checking'
type Results = Partial<Record<Action, Status>> & { models?: string[] }

type Route = Parameters<typeof modelLimit>[0]

function modelSelection(
  entry: ConnectAiProvider | undefined,
  catalog: string[] | undefined,
  model: string,
  apiKey: string,
  route: Route,
) {
  const listed = choosableModels(route, catalog ?? [])
  const preferred = listed.length ? chosenModels(entry?.models ?? [], listed) : []
  const selected =
    model && listed.length && !listed.includes(model) ? '' : model || preferred[0] || ''
  const limit = modelLimit(route, selected)
  const usable =
    validModel(selected) &&
    !selected.includes(apiKey) &&
    (catalog !== undefined || !entry) &&
    limit !== 'retired'
  const models = usable ? [selected, ...preferred.filter((id) => id !== selected)].slice(0, 50) : []

  return { selected, models, usable, limit, listed }
}

export function useConnectionChecks(
  entry: ConnectAiProvider | undefined,
  url: string,
  apiKey: string,
  model: string,
  active: boolean,
  /** A server on this computer that answers any key may be saved. */
  unprovedHere = false,
) {
  const [custom, setCustom] = useState<CompatibleProtocol>('openai-chat')
  const protocol = entry?.protocol ?? custom
  const baseUrl = entry ? (providerEndpoint(entry, url) ?? '') : url.trim()
  const { scope, input } = useMemo(
    () => ({ scope: Symbol('connection'), active, entry, input: { baseUrl, protocol, apiKey } }),
    [active, entry, baseUrl, protocol, apiKey],
  )
  const [state, setState] = useState<{ scope: typeof scope; results: Results }>()
  const results: Results = state?.scope === scope ? state.results : {}
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const ready = Boolean(active && apiKey && hostOf(baseUrl) && !urlProblem(baseUrl, true))
  const { selected, models, usable, limit, listed } = modelSelection(
    entry,
    results.models,
    model,
    apiKey,
    input,
  )
  const accepted =
    results.key === 'ok' ||
    results.key === 'restricted' ||
    (unprovedHere && !entry && results.key === 'unverified' && isLoopbackUrl(baseUrl))
  const toolsAllowed = usable && toolTestAllowed(limit)
  const shownModel = apiKey && selected.includes(apiKey) ? '' : selected
  const summary = capabilitySummary({
    key: results.key,
    list: results.list,
    listed: results.models && listed,
    model: shownModel,
    limit,
    tools: results.tools,
  })
  const value: CustomProviderInput | undefined =
    ready && !busy && accepted && models.length
      ? { baseUrl, models, apiKey, type: protocol, name: entry?.name ?? hostOf(baseUrl) }
      : undefined

  const clearTool = () => setState({ scope, results: { ...results, tools: undefined } })
  const check = async (action: Action) => {
    if (!ready || busy || pending.current || (action === 'tools' && !toolsAllowed)) return
    if (!/^\S{1,4096}$/u.test(apiKey) || (entry && keyIssuerConflict(entry.id, apiKey))) {
      setState({ scope, results: { key: 'key' } })

      return
    }
    pending.current = true
    setBusy(true)
    const next = { ...results }

    if (action === 'list') {
      delete next.models
      delete next.tools
    }
    setState({ scope, results: { ...next, [action]: 'checking' } })
    let result: CheckResult

    try {
      result = await window.api.mexericaModelCheck(
        action === 'tools' ? { ...input, action, model: selected } : { ...input, action },
      )
    } catch {
      result = { status: 'unreached' }
    } finally {
      pending.current = false
      setBusy(false)
    }
    if (result.status === 'cancelled') {
      setState({ scope, results })

      return
    }
    if (result.status === 'key') {
      next.key = 'key'
      delete next.tools
    } else next[action] = result.status
    if (action === 'list' && result.status === 'ok') next.models = result.models ?? []
    if (action === 'list' && result.status === 'restricted') next.models = []
    setState({ scope, results: next })
  }

  return {
    check,
    results,
    busy,
    ready,
    selected,
    shownModel,
    usable,
    toolsAllowed,
    limit,
    listed,
    summary,
    value,
    protocol,
    setCustom,
    clearTool,
  }
}
