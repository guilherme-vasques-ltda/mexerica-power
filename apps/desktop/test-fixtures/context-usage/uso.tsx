// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of the conversation meter's detail with made-up numbers: /uso.html,
// ?dark, ?parcial for a provider that reports only part of the counts.
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.has('dark') ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const { t } = await import('../../src/i18n')
const { ChatContextStatus } = await import('../../src/mexerica/chat/ChatContextStatus')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const usage = params.has('parcial')
  ? { usedTokens: 61250, limitTokens: 128000, freshTokens: 2310, outputTokens: 845 }
  : {
      usedTokens: 1284512,
      limitTokens: 2000000,
      freshTokens: 3482,
      cacheReadTokens: 1263104,
      cacheWriteTokens: 15270,
      outputTokens: 2656,
    }

export function Preview() {
  return (
    <div className="flex min-h-screen items-end bg-appBg p-6 text-main">
      <div className="composer-surface w-full rounded-2xl border border-line-control bg-surface-raised p-3">
        <p className="px-1 pb-6 text-sm text-tertiary">{t('Message')}</p>
        <div className="flex items-center gap-2">
          <ChatContextStatus usage={usage} />
        </div>
      </div>
    </div>
  )
}

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(<Preview />)
