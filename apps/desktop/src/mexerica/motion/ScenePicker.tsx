import { Button } from '../../components/ui/button'

import type { Production } from './production'

export function ScenePicker({
  plan,
  scene,
  select,
  seek,
}: {
  plan: Production
  scene: number
  select: (index: number) => void
  seek: (time: number) => void
}) {
  return (
    <div
      dir="ltr"
      className={plan.estilo === 'samba' ? 'grid grid-cols-7 gap-1' : 'flex flex-wrap gap-1'}
    >
      {plan.cenas.map((s, i) => (
        <Button
          size="xs"
          variant={i === scene ? 'primary' : 'secondary'}
          className="min-w-8 flex-1 tabular-nums"
          key={s.id}
          aria-label={s.objetivo}
          title={s.objetivo}
          aria-pressed={i === scene}
          onClick={() => {
            select(i)
            seek(s.inicio + (s.fim - s.inicio) * 0.55)
          }}
        >
          {String(i + 1).padStart(2, '0')}
        </Button>
      ))}
    </div>
  )
}
