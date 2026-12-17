import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { cardName } from '../connect-ai/cardName'

import type { LocalEngine } from './contract'
import type { useEngineOffer } from './useEngineOffer'
import type { CustomProviderInput } from '../../api'
import type { ThisComputer } from '../../lib/agentName'
import type { CardId } from '../connect-ai/connectAiDraft'

type Input = {
  here: ThisComputer
  teamId?: string
  selected: CardId | null
  value?: CustomProviderInput
  managedModel?: string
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
  selected,
  value,
  managedModel,
  offer,
  embedded,
  name,
  setSaving,
  onConnected,
  done,
}: Input) {
  const save = async () => {
    if (
      !here ||
      !teamId ||
      !selected ||
      !offer.data ||
      offer.isError ||
      offer.isLoading ||
      !(selected === 'mexerica' ? managedModel : value)
    )
      return
    setSaving(true)
    try {
      const profile = await window.api.engineConnect(teamId, {
        card: selected,
        label: selected === 'other' ? name : cardName(selected),
        ...(selected === 'mexerica'
          ? { model: managedModel }
          : { value, instanceId: embedded?.instanceId }),
      })

      await offer.refetch()
      if (!embedded) onConnected?.(profile.runtimeId)
      done()
    } catch (cause) {
      toast.apiError(t('Could not connect {name}', { name }), cause, {
        fallback: t('Try again in a moment.'),
      })
    } finally {
      setSaving(false)
    }
  }

  const remove = async (instanceId: string) => {
    if (!here || !teamId) return
    await window.api.engineRemove(instanceId)
    await offer.refetch()
    done()
  }

  const rename = async (instanceId: string, label: string) => {
    if (!here || !teamId || !offer.data || !label.trim()) return false
    setSaving(true)
    try {
      await window.api.engineRename(instanceId, label.trim())
      await offer.refetch()
      done()

      return true
    } catch (cause) {
      toast.apiError(t('Rename connection'), cause, { fallback: t('Try again in a moment.') })

      return false
    } finally {
      setSaving(false)
    }
  }

  const adopt = async (instanceId: string) => {
    if (!here || !teamId || !offer.data) return
    setSaving(true)
    try {
      const profile = await window.api.engineAdoptLegacy(teamId, instanceId)

      if (!profile) return
      await offer.refetch()
      onConnected?.(profile.runtimeId)
      done()
    } catch (cause) {
      toast.apiError(t('Could not connect {name}', { name }), cause, {
        fallback: t('Try again in a moment.'),
      })
    } finally {
      setSaving(false)
    }
  }

  return { save, remove, rename, adopt }
}
