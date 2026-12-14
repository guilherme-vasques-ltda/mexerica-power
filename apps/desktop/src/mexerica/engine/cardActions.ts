import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { cardName } from '../connect-ai/cardName'
import { setConnectAiLinks } from '../connect-ai/state'

import type { LocalEngine } from './contract'
import type { useEngineOffer } from './useEngineOffer'
import type { CustomProviderInput } from '../../api'
import type { ThisComputer } from '../../lib/agentName'
import type { CardId } from '../connect-ai/connectAiDraft'
import type { ConnectAiLink } from '../connect-ai/links'

type Input = {
  here: ThisComputer
  teamId?: string
  userId?: string
  selected: CardId | null
  value?: CustomProviderInput
  managedModel?: string
  link?: ConnectAiLink
  offer: ReturnType<typeof useEngineOffer>
  embedded?: LocalEngine['profiles'][number]
  name: string
  setSaving: (busy: boolean) => void
  onConnected?: (runtime: string) => void
  done: () => void
}

export function cardActions({
  here,
  teamId,
  userId,
  selected,
  value,
  managedModel,
  link,
  offer,
  embedded,
  name,
  setSaving,
  onConnected,
  done,
}: Input) {
  const save = async () => {
    if (!here || !teamId || !selected || !(selected === 'mexerica' ? managedModel : value)) return
    if (!link && (offer.isLoading || offer.isError)) return
    setSaving(true)
    try {
      if (embedded || (offer.data && !link)) {
        const profile = await window.api.engineConnect(teamId, {
          card: selected,
          label: selected === 'other' ? name : cardName(selected),
          ...(selected === 'mexerica' ? { model: managedModel } : { value }),
        })

        await offer.refetch()
        onConnected?.(profile.runtimeId)
      } else if (!value || selected === 'mexerica') return
      else if (link) await api.localRuntimeSetCustomProvider('opencode', value, link.instanceId)
      else {
        const label = selected === 'other' ? name : cardName(selected)
        const agent = await api.boxCreateAgent(here.deviceId, teamId, 'opencode', label)
        const instanceId = agent.instanceId

        if (!instanceId) throw new Error(t('Could not connect {name}', { name }))
        try {
          await api.localRuntimeSetCustomProvider('opencode', value, instanceId)
          setConnectAiLinks(
            userId,
            await window.api.mexericaConnectAiLink({
              instanceId,
              runtimeId: agent.runtimeId,
              card: selected,
            }),
          )
          onConnected?.(agent.runtimeId)
        } catch (cause) {
          void api.boxRemoveAgent(here.deviceId, teamId, instanceId).catch(() => {})
          throw cause
        }
      }
      done()
    } catch (cause) {
      toast.apiError(t('Could not connect {name}', { name }), cause, {
        fallback: t('Try again in a moment.'),
      })
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!link || !here || !teamId) return
    if (embedded) {
      await window.api.engineRemove(embedded.instanceId)
      await offer.refetch()
      done()

      return
    }
    await api.boxRemoveAgent(here.deviceId, teamId, link.instanceId)
    setConnectAiLinks(userId, await window.api.mexericaConnectAiUnlink(link.instanceId))
    done()
  }

  return { save, remove }
}
