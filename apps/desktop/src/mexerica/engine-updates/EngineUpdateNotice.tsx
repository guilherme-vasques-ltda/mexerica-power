import { useEffect } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { setEngineUpdates, useEngineUpdates } from './use-engine-updates'

import type { LocalAgentProvider } from '../../api/local-agent-providers'

/** The engines whose failure was already shown, so a failure shows once however often the state arrives. */
const shown = new Set<LocalAgentProvider>()

/** Says nothing while the updates work; when one fails, a notice with a button to try again. */
export function EngineUpdateNotice() {
  const { engines } = useEngineUpdates()

  useEffect(() => {
    for (const engine of engines) {
      if (engine.status !== 'failed') {
        shown.delete(engine.provider)
        continue
      }
      if (shown.has(engine.provider)) continue
      shown.add(engine.provider)
      toast.error(
        t('Could not update {name}', { name: engine.name }),
        t('It will try again later, or you can try now.'),
        {
          action: {
            label: t('Try again'),
            onClick: () =>
              void window.api.mexericaEngineUpdatesRetry(engine.provider).then(setEngineUpdates),
          },
        },
      )
    }
  }, [engines])

  return null
}
