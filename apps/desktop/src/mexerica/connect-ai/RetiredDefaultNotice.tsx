// Tells an administrator that the saved default left the public model lists, and of a model the
// same connection offers. Saving it is still their click, through the picker's own checks.
import { customProviderHost } from '../../components/agent/panel/customProviderHost'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { t } from '../../i18n'
import { retiredModel } from '../model-catalog/match'
import { useModelCatalog } from '../model-catalog/useModelCatalog'
import { RetiredModelNotice } from '../model-retirement/ModelRetirementNotice'

import type { TeamDefaultModel } from '../../../shared/mexerica/team-default-model'

export function RetiredDefaultNotice({
  teamId,
  saved,
  models,
  onUse,
}: {
  teamId: string
  saved: TeamDefaultModel
  models: { value: string; name: string }[]
  onUse: (value: TeamDefaultModel) => void
}) {
  const catalog = useModelCatalog(teamId)
  const custom = customProviderHost(useLocalRuntimeState(), saved.runtimeId)
  const model = models.find(({ value }) => value === saved.model) ?? {
    value: saved.model,
    name: saved.model,
  }
  const retired = custom ? undefined : retiredModel(catalog, model, models)

  if (!retired) return null
  const { successor } = retired

  return (
    <RetiredModelNotice
      model={model.name}
      detail={t('New Bots still start with it until you choose another one here.')}
      successor={successor?.name}
      onUse={() => successor && onUse({ runtimeId: saved.runtimeId, model: successor.value })}
    />
  )
}
