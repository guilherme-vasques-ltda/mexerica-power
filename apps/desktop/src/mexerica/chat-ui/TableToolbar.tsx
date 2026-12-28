import { Check, Copy, Download, Maximize2 } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { Menu, MenuContent, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import type { ReactNode } from 'react'

/** Copy menu, CSV download and full screen of a chat table; `children` are the copy formats. */
export function TableToolbar({
  children,
  menuClassName,
  disabled,
  copied,
  onDownloadCsv,
  onFullscreen,
}: {
  children: ReactNode
  menuClassName: string
  disabled?: boolean
  copied: boolean
  onDownloadCsv: () => void
  onFullscreen?: () => void
}) {
  return (
    <div className="flex items-center gap-0.5">
      <Menu>
        <MenuTrigger
          render={
            <IconButton
              size="sm"
              disabled={disabled}
              label={copied ? t('Copied') : t('Copy table')}
              icon={copied ? <Check className="text-success" /> : <Copy />}
            />
          }
        />
        <MenuContent align="end" className={menuClassName}>
          {children}
        </MenuContent>
      </Menu>
      <IconButton
        size="sm"
        disabled={disabled}
        label={t('Download as CSV')}
        icon={<Download />}
        onClick={onDownloadCsv}
      />
      {onFullscreen && (
        <IconButton
          size="sm"
          disabled={disabled}
          label={t('View fullscreen')}
          icon={<Maximize2 />}
          onClick={onFullscreen}
        />
      )}
    </div>
  )
}
