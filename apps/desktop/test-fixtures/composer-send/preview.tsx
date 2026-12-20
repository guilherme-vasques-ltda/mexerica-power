// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of the send key setting and the shortcuts sheet search, in pt-BR:
// ?view=settings|shortcuts, ?theme=light|dark, ?style=classic, ?os=mac and ?mode=newline.
import { createRoot } from 'react-dom/client'

import { ShortcutsHelpModal } from '../../src/components/ShortcutsHelpModal'
import { ToastProvider } from '../../src/components/ui/ToastProvider'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { ComposerSendKeyPreference } from '../../src/mexerica/settings/ComposerSendKeyPreference'
import { MentionModelsPreference } from '../../src/mexerica/settings/MentionModelsPreference'

const noop = () => false
const view = new URLSearchParams(location.search).get('view') ?? 'shortcuts'

export function Preview() {
  return (
    <ThemeProvider isolated>
      <ToastProvider>
        <div className="min-h-screen bg-appBg text-main">
          {view === 'settings' && (
            <div className="mx-auto max-w-[560px] bg-surface-sheet px-8 pb-10 pt-2">
              <MentionModelsPreference />
              <ComposerSendKeyPreference />
            </div>
          )}
        </div>
        {view === 'shortcuts' && <ShortcutsHelpModal open onClose={noop} />}
      </ToastProvider>
    </ThemeProvider>
  )
}

const root = document.getElementById('root')

if (root) createRoot(root).render(<Preview />)
