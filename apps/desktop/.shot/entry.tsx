localStorage.setItem('nuphos.locale', new URLSearchParams(location.search).get('lang') ?? 'en')
import '@fontsource-variable/nunito'
import '/workspace/mexerica-power/apps/desktop/src/index.css'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '/workspace/mexerica-power/apps/desktop/src/lib/query/client'
import { FreeCreditCard } from '/workspace/mexerica-power/apps/desktop/src/views/settings/BillingFreeCredit'
import { t } from '/workspace/mexerica-power/apps/desktop/src/i18n'
const p = new URLSearchParams(location.search)
document.documentElement.classList.toggle('light', p.get('theme') !== 'dark')
const left = Number(p.get('left') ?? '0.1')
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <FreeCreditCard box="Box" credit={{ remainingUsd: left, usedPercent: 100 - left * 100 }} connect={{ kind: 'can', run: () => {} }} />
    <p style={{ fontSize: 13 }} className="text-main">{t('Run “nuphos update” on it.')}</p>
    <p style={{ fontSize: 13 }} className="text-main">{t('OpenCode providers')}</p>
  </QueryClientProvider>,
)
