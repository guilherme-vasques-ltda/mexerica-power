import { Input } from '@base-ui/react/input'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { revise } from './project'

import type { Game } from './project'

export function LevelEditor({
  game,
  index,
  edit,
}: {
  game: Game
  index: number
  edit: (game: Game) => void
}) {
  const level = game.levels[index]
  const fields = [
    ['seconds', t('Time limit'), 10, 120],
    ['enemies', t('Enemies'), 0, 10],
    ['gravity', t('Gravity'), -3, 3],
    ['target', t('Target|game'), 1, 12],
  ] as const

  return (
    <details>
      <summary className="cursor-pointer text-secondary">{t('Edit')}</summary>
      <form
        className="my-2 grid grid-cols-2 gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          const draft = { ...level }

          for (const [key] of fields) {
            if (data.has(key)) draft[key] = Number(data.get(key))
          }
          const next = revise(game, { level: index + 1, changes: draft })

          if (next) edit(next)
          else toast.error(t('Invalid game project'))
        }}
      >
        {fields.map(([key, label, min, max]) =>
          key === 'target' && level.goal === 'survive' ? null : (
            <label key={key}>
              {label}
              <Input
                type="number"
                className={fieldClass + ' h-9'}
                min={min}
                max={max}
                required
                step={1}
                name={key}
                disabled={key === 'target' && !!level.points}
                defaultValue={level[key]}
              />
            </label>
          ),
        )}
        <Button size="sm" variant="secondary" type="submit">
          {t('Preview')}
        </Button>
      </form>
    </details>
  )
}
