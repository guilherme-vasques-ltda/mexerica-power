import { namesNoModel } from '../../components/agent/panel/refreshLocalModels'
import { useSessionConfig } from '../../components/agent/panel/useSessionConfig'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { ModelSession } from '../../components/agent/panel/useSessionConfig'

/** Opens the picker of the composer that shares this chat: the nearest one up the tree. */
function openPicker(from: HTMLElement) {
  let scope = from.parentElement

  while (scope && !scope.querySelector('[data-model-chip]')) scope = scope.parentElement
  scope?.querySelector<HTMLElement>('[data-model-chip]')?.click()
}

/** An Agent on OpenCode answers only once its owner chose a model, so its empty chat asks for one. */
export function ChooseModelStart({ session }: { session: ModelSession }) {
  const { data } = useSessionConfig(session, false)

  if (!namesNoModel(data) || data?.status === 'offline') return null

  return (
    <div className="flex flex-col items-start gap-2 pt-1">
      <p className="text-[13px] font-medium text-main">{t('Choose a model to start')}</p>
      <Button size="sm" onClick={(event) => openPicker(event.currentTarget)}>
        {t('Select model')}
      </Button>
    </div>
  )
}
