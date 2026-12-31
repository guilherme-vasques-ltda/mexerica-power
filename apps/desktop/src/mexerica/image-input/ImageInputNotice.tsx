// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// MEP-2634: says before sending that the model to answer cannot read the attached photo. It only
// informs: sending stays as it was, and anything the catalog does not state says nothing.
import { ImageOff } from 'lucide-react'

import { customProviderHost } from '../../components/agent/panel/customProviderHost'
import { Button } from '../../components/ui/button'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { t } from '../../i18n'
import { useEngineOffer } from '../engine/useEngineOffer'
import { publicModelDetails } from '../model-catalog/match'
import { useModelCatalog } from '../model-catalog/useModelCatalog'
import { nextModel } from '../model-retirement/retirement'

import type { ModelControl } from '../../components/agent/panel/ModelSelector'

function useCannotReadImages(control: ModelControl | undefined) {
  const catalog = useModelCatalog(control?.teamId)
  const host = customProviderHost(useLocalRuntimeState(), control?.runtimeId)
  const profile = useEngineOffer().data?.profiles.find(
    ({ runtimeId }) => runtimeId === control?.runtimeId,
  )
  const options = control?.data?.options
  const model = nextModel(options, control?.queued)

  // A custom address serves its own models, whatever their names say.
  if (!model || host || profile?.card === 'other') return false
  const choice = options
    ?.find((option) => option.kind === 'model')
    ?.options.find(({ value }) => value === model) ?? { value: model, name: model }

  return publicModelDetails(catalog, choice)?.imageInput === false
}

export function ImageInputNotice({
  control,
  locked,
}: {
  /** The picker, while there is an image to send. */
  control: ModelControl | undefined
  /** The chat keeps its model, so there is nothing to switch to. */
  locked: boolean
}) {
  const shown = useCannotReadImages(control) && control

  // The live region stays mounted, so a screen reader hears the notice arrive.
  return (
    <div
      className={
        shown
          ? 'mb-2 flex flex-wrap items-start gap-2 rounded-lg border border-line-control/80 bg-surface-muted px-3 py-2'
          : undefined
      }
    >
      {shown && <ImageOff aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" />}
      <div role="status" className={shown ? 'min-w-0 flex-1' : undefined}>
        {shown && (
          <>
            <div className="text-[12.5px] font-medium text-main">
              {t('The chosen model cannot read images directly.')}
            </div>
            {!locked && (
              <div className="text-[12px] text-secondary">
                {t('The photo stays here if you switch models.')}
              </div>
            )}
          </>
        )}
      </div>
      {shown && !locked && (
        <Button
          size="sm"
          variant="secondary"
          className="shrink-0"
          onClick={() => shown.setOpen(true)}
        >
          {t('See models')}
        </Button>
      )}
    </div>
  )
}
