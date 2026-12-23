import { createRoot } from 'react-dom/client'

import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import '../../src/index.css'
import '../../src/mexerica/theme/classic.css'
import type { BotDataOp, SavedRecord, Usage } from '../../src/mexerica/bot-data/records'
import type { UserInfo } from '../../src/types'

declare const __STORAGE_PREVIEW__: { rows: SavedRecord[]; databases: Usage[] }

// Records written by the real local engine; `?empty` and `?failure` show the other states,
// `?management` the tab of Management.
const params = new URLSearchParams(location.search)

document.documentElement.classList.toggle('light', !params.has('dark'))
document.documentElement.setAttribute('data-mexerica-style', 'classic')
localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
let { databases } = __STORAGE_PREVIEW__
const { rows } = __STORAGE_PREVIEW__

if (params.has('empty')) databases = []
function answer(op: BotDataOp) {
  if (params.has('failure')) throw new Error('Unavailable')
  if (op.kind === 'preview') return { count: rows.length, token: op.id }
  if (op.kind === 'confirm') {
    if (params.has('refuse')) throw new Error('Unavailable')
    databases = databases.filter((item) => item.id !== op.token)

    return undefined
  }

  return { databases, records: Object.fromEntries(databases.map((item) => [item.id, rows])) }
}

Object.assign(window, {
  api: {
    mexericaStorageCapabilities: () =>
      Promise.resolve({ botStorage: true, shared: false, quota: true }),
    mexericaStorageQuota: () =>
      Promise.resolve({
        bytes: 1_288_490_189,
        limitBytes: 5_368_709_120,
        freeBytes: 4_080_218_931,
      }),
    mexericaBotData: (op: BotDataOp) =>
      new Promise((resolve) => {
        resolve(answer(op))
      }),
  },
})
const { BotDataSection } = await import('../../src/mexerica/bot-data/BotDataSection')
const { StorageTab } = await import('../../src/mexerica/admin/StorageTab')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')

createRoot(document.getElementById('root')!).render(
  <CurrentUserContext value={{ id: 'demo' } as UserInfo}>
    <ToastProvider>
      <main className="h-screen overflow-auto bg-main">
        <div className="mx-auto max-w-[960px] px-8 py-10">
          {params.has('management') ? <StorageTab /> : <BotDataSection />}
        </div>
      </main>
    </ToastProvider>
  </CurrentUserContext>,
)
