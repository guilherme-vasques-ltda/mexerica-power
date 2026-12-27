import { useEffect, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { CompareScene } from './ComparePlayer'
import { comparisonScenes } from './comparison'
import { useCut } from './useCut'

import type { Production } from './production'
import type { WorkingCut } from './revision'

const defaultLevels = new Map<string, number>()

function Preview({
  current,
  plan,
  scene,
  retry,
}: {
  current: WorkingCut
  plan: Production
  scene: number
  retry: () => void
}) {
  const state = useCut(current, current.levels ?? defaultLevels)

  if (!state) return <p role="status">{t('Loading…')}</p>
  if (!state.cut)
    return (
      <Button size="sm" variant="secondary" onClick={retry}>
        {t('Retry')}
      </Button>
    )

  return (
    <>
      {Boolean(state.cut.missing.length) && (
        <p className="break-words text-xs text-secondary">
          {t('Missing')} · {state.cut.missing.map((item) => item.id).join(', ')}
        </p>
      )}
      <CompareScene key={scene} cut={state.cut} before={current.plan} plan={plan} scene={scene} />
    </>
  )
}

export function CompareOffer({
  current,
  plan,
  onCompare,
}: {
  current: WorkingCut
  plan: Production
  onCompare: (value: boolean) => void
}) {
  const scenes = comparisonScenes(current.plan, plan)
  const [index, select] = useState<number>()
  const [attempt, retry] = useState(0)
  const open = index !== undefined && scenes.includes(index)

  useEffect(() => {
    if (!open) return
    onCompare(true)

    return () => onCompare(false)
  }, [onCompare, open])

  if (!scenes.length) return null

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => select(scenes[0])}>
        {t('Compare versions')}
      </Button>
      {open && (
        <Modal
          open
          onClose={() => select(undefined)}
          title={t('Compare versions')}
          description={`${String(index + 1)}. ${plan.cenas[index].objetivo}`}
        >
          <div className="space-y-2 p-4 pt-0">
            {scenes.length > 1 && (
              <div className="flex flex-wrap gap-1" role="group" aria-label={t('Scenes')}>
                {scenes.map((i) => (
                  <Button
                    key={i}
                    size="xs"
                    aria-pressed={index === i}
                    title={plan.cenas[i].objetivo}
                    variant={index === i ? 'secondary' : 'ghost'}
                    onClick={() => select(i)}
                  >
                    {String(i + 1).padStart(2, '0')}
                  </Button>
                ))}
              </div>
            )}
            <Preview
              key={attempt}
              current={current}
              plan={plan}
              scene={index}
              retry={() => retry(attempt + 1)}
            />
          </div>
        </Modal>
      )}
    </>
  )
}
