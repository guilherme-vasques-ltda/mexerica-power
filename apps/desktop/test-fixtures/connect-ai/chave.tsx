// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of a key pasted into another provider's field, with no real key: /chave.html,
// ?dark, ?codex for the Codex key sign-in. The key is typed by the screenshot script.
import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.has('dark') ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

Object.assign(window, {
  api: { mexericaModelCheck: () => Promise.resolve({ status: 'ok', models: ['gpt-exemplo'] }) },
})

const { queryClient } = await import('../../src/lib/query/client')
const { t } = await import('../../src/i18n')
const { KeyForm } = await import('../../src/mexerica/connect-ai/KeyForm')
const { CONNECT_AI_PROVIDERS } = await import('../../src/mexerica/connect-ai/catalog')
const { useConnectionChecks } = await import('../../src/mexerica/connect-ai/verifyKey')
const { ApiKeyEntry } = await import('../../src/views/settings/ApiKeyEntry')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const entry = CONNECT_AI_PROVIDERS.find((item) => item.id === 'openai')

export function OpenAiKey() {
  const [apiKey, setKey] = useState('')
  const checks = useConnectionChecks(entry, '', apiKey, '', true)

  return (
    <KeyForm
      cards={{ selected: 'openai', url: '', model: '' }}
      saving={false}
      change={() => {}}
      setKey={setKey}
      apiKey={apiKey}
      entry={entry}
      checks={checks}
      name="OpenAI"
      model=""
      canSave={Boolean(apiKey.trim())}
      onCancel={() => {}}
      onSave={() => {}}
    />
  )
}

export function Preview() {
  const codex = params.has('codex')

  return (
    <div className="flex min-h-screen bg-appBg text-main">
      <main className="m-2 flex-1 space-y-4 rounded-2xl border border-main bg-main p-8">
        <h1 className="text-[20px] font-semibold text-main">
          {codex ? 'Codex' : t('Connect your AI')}
        </h1>
        <div className="max-w-xl">
          {codex ? <ApiKeyEntry provider="codex" onSubmit={async () => {}} /> : <OpenAiKey />}
        </div>
      </main>
    </div>
  )
}

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <Preview />
  </QueryClientProvider>,
)
