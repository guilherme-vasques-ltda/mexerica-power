import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'

import { moveModel } from './director-model-options'
import { DIRECTOR_LIMITS } from './director-types'
import { DirectorModelPicker } from './DirectorModelPicker'

import type { DirectorModel, PersonalModels } from './director-types'

/** The Director's models in order: the first is used, the rest take over when one hits a limit. */
export function DirectorModels({
  teamId,
  models,
  personalModels,
  busy,
  onSave,
}: {
  teamId: string
  models: DirectorModel[]
  personalModels?: PersonalModels[]
  busy: boolean
  onSave: (models: DirectorModel[]) => void
}) {
  const replace = (index: number, model: DirectorModel) =>
    onSave(models.map((entry, at) => (at === index ? model : entry)))

  return (
    <section aria-labelledby="director-models" className="flex flex-col gap-1.5">
      <h3 id="director-models" className="text-[12.5px] font-semibold text-primary">
        {t('Models')}
      </h3>
      <p className="text-xs text-secondary">
        {t('When a model or plan hits its limit, the Director moves to the next one.')}
      </p>
      <ol className="flex flex-col gap-1">
        {models.map((model, index) => (
          <li
            key={`${String(index)}-${model.engine}`}
            className="flex items-center gap-1.5 rounded-md bg-surface-sunken px-2 py-1"
          >
            <span className="w-14 shrink-0 text-[11px] text-tertiary">
              {index === 0 ? t('Main') : t('Backup {n}', { n: index })}
            </span>
            <DirectorModelPicker
              teamId={teamId}
              model={model}
              personalModels={personalModels}
              disabled={busy}
              onChange={(next) => replace(index, next)}
            />
            <IconButton
              size="sm"
              label={t('Move up')}
              icon={<ArrowUp aria-hidden />}
              disabled={busy || index === 0}
              onClick={() => onSave(moveModel(models, index, -1))}
            />
            <IconButton
              size="sm"
              label={t('Move down')}
              icon={<ArrowDown aria-hidden />}
              disabled={busy || index === models.length - 1}
              onClick={() => onSave(moveModel(models, index, 1))}
            />
            <IconButton
              size="sm"
              label={t('Remove')}
              icon={<X aria-hidden />}
              disabled={busy || models.length === 1}
              onClick={() => onSave(models.filter((_, at) => at !== index))}
            />
          </li>
        ))}
      </ol>
      {models.length < DIRECTOR_LIMITS.models && (
        <Button
          size="xs"
          variant="ghost"
          className="self-start"
          disabled={busy}
          onClick={() => onSave([...models, { engine: 'berga' }])}
        >
          <Plus aria-hidden className="size-3.5" />
          {t('Add a backup')}
        </Button>
      )}
    </section>
  )
}
