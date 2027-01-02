import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { phrases } from './phrasing'
import { cleanTemplateText } from './launch'

import type { Shot } from './production'

// Scrub to the beat being written, including quick captions between keyframes.
const beats: Partial<Record<string, number[]>> = {
  plano02: [1.3, 1.95, 2.66],
  plano07: [6.48, 8.45, 9.33],
  plano09: [10.72, 11.24],
  plano13: [15.69, 16.25, 17.03],
  plano14: [17.77, 18.12],
  plano20: [25.39, 26.06],
  plano21: [26.99, 28, 29.22],
}

export function SambaFields({
  shot,
  update,
  seek,
}: {
  shot: Shot
  update: (value: string) => void
  seek: (time: number) => void
}) {
  const values = shot.texto.split(/ ?\| ?/u)

  return (
    <div className="space-y-1">
      {values.map((value, i) => {
        const g = phrases(shot, true)[i]
        const beat = shot.ritmo
          ? shot.inicio + (g.times.at(-1) ?? g.at) * 0.8 + g.end * 0.2
          : beats[shot.id]?.[i + (shot.id === 'plano21' ? 3 - values.length : 0)]

        return (
          <label key={i} className="flex items-center gap-2 text-xs">
            <span className="min-w-12">
              {t('Text')}
              {values.length > 1 ? ' ' + String(i + 1) : ''}
            </span>
            <input
              className={fieldClass + ' h-9'}
              dir="auto"
              value={value}
              maxLength={50 - values.join(' | ').length + value.length}
              onFocus={() => {
                seek(beat ?? shot.inicio + (shot.fim - shot.inicio) * 0.55)
              }}
              onChange={(event) => {
                const parts = [...values]

                parts[i] = cleanTemplateText(event.target.value).replaceAll('|', '')
                update(parts.join(' | '))
              }}
            />
          </label>
        )
      })}
      {values.length < (beats[shot.id]?.length ?? 1) && shot.texto.length <= 47 && (
        <Button
          variant="secondary"
          size="xs"
          onClick={() =>
            update(
              shot.id === 'plano21' && values.length === 2
                ? ' | ' + shot.texto
                : shot.texto + ' | ',
            )
          }
        >
          + {t('Text')}
        </Button>
      )}
    </div>
  )
}
