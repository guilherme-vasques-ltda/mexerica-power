import { PanelRightOpen } from 'lucide-react'

import { t } from '../../../i18n'

/** The floating button that moves a full-page conversation to the sidebar. */
export function DockToSidebar({ onDock }: { onDock?: () => void }) {
  return (
    <div className="surface-raised absolute right-4 top-3 z-20 flex items-center gap-0.5 rounded-lg bg-agentCanvas p-0.5">
      {onDock && (
        <button
          type="button"
          onClick={onDock}
          className="h-7 w-7 rounded-md text-tertiary hover:text-main hover:bg-state-hover flex items-center justify-center transition-colors"
          title={t('Move to sidebar')}
          aria-label={t('Move to sidebar')}
        >
          <PanelRightOpen className="h-3.5 w-3.5" strokeWidth={1.8} />
        </button>
      )}
    </div>
  )
}
