// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of the shortcuts sheet with the effort shortcuts switch and toast, in pt-BR:
// ?theme=light|dark, ?style=classic, ?os=mac and ?switch=off.
import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'

import { ShortcutsHelpModal } from '../../src/components/ShortcutsHelpModal'
import { toast, toastManager } from '../../src/components/ui/toast'
import { ToastProvider } from '../../src/components/ui/ToastProvider'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { t } from '../../src/i18n'

const noop = () => false
const params = new URLSearchParams(location.search)
const toastOn = params.get('switch') !== 'off'

export function ToastPreview() {
  useEffect(() => {
    let id: string | undefined
    const timer = setTimeout(() => {
      id = toast.info(t('Effort: {level}', { level: t('High') }), undefined, { timeoutMs: 1500 })
    }, 300)

    return () => {
      clearTimeout(timer)
      if (id !== undefined) toastManager.close(id)
    }
  }, [])

  return null
}

function Preview() {
  return (
    <ThemeProvider isolated>
      <ToastProvider>
        <div className="min-h-screen bg-appBg text-main" />
        <ShortcutsHelpModal open onClose={noop} />
        {toastOn && <ToastPreview />}
      </ToastProvider>
    </ThemeProvider>
  )
}

const root = document.getElementById('root')

if (root) createRoot(root).render(<Preview />)
