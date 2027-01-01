import { X } from 'lucide-react'

import { IconButton } from '../../../../components/ui/icon-button'
import { Switch } from '../../../../components/ui/Switch'
import { t } from '../../../../i18n'

import type { ReactNode } from 'react'

/** One key by its name. With no `onSwitch` it is someone else's, and theirs to change. */
export function KeyRow({
  name,
  on,
  detail,
  saving,
  children,
  onSwitch,
  onRemove,
}: {
  name: string
  on: boolean
  detail?: string
  saving: boolean
  children?: ReactNode
  onSwitch?: (next: boolean) => void
  onRemove?: () => void
}) {
  return (
    <li>
      <div>
        <span className="grid min-w-0 flex-1">
          <strong className="justify-self-start break-all font-mono" dir="ltr">
            {name}
          </strong>
          <small>{on ? t('Agents may use it') : t('Agents do not use it')}</small>
          {detail && <small>{detail}</small>}
          {children}
        </span>
        {onSwitch && (
          <Switch
            checked={on}
            saving={saving}
            label={t('Let this project use {name}', { name })}
            onChange={onSwitch}
          />
        )}
        {onRemove && (
          <IconButton
            label={t('Take {name} out of the project', { name })}
            icon={<X aria-hidden />}
            disabled={saving}
            onClick={onRemove}
          />
        )}
      </div>
    </li>
  )
}
