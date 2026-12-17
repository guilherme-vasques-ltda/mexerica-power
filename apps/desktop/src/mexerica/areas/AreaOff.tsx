import { EyeOff } from 'lucide-react'

import { EmptyState } from '../../components/EmptyState'
import { t } from '../../i18n'

import { setAreaHidden, useHiddenAreas } from './visibility'

import type { AreaKey } from './visibility'
import type { ReactNode } from 'react'

/** What a link to a hidden area opens: a short note and the way to turn it back on. */
export function AreaOff({ userId, area, name }: { userId: string; area: AreaKey; name: string }) {
  return (
    <EmptyState
      icon={EyeOff}
      title={t('{name} is turned off', { name })}
      description={t('You turned this area off in Settings → Plugins. Its data is kept.')}
      primaryAction={{
        label: t('Turn on'),
        onClick: () => void setAreaHidden(userId, area, false),
      }}
    />
  )
}

/** Shows the area, or the note that it is off, and follows the switch as it changes. */
export function AreaGate({
  userId,
  area,
  name,
  children,
}: {
  userId: string
  area: AreaKey
  name: string
  children: ReactNode
}) {
  const hidden = useHiddenAreas(userId)

  return hidden.has(area) ? <AreaOff userId={userId} area={area} name={name} /> : <>{children}</>
}
