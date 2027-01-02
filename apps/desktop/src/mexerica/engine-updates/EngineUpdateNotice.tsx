import { useEffect } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { setEngineUpdates, useEngineUpdates } from './use-engine-updates'

import type { LocalAgentProvider } from '../../api/local-agent-providers'
import type { EngineUpdateErrorKind } from './contract'

/** The engines whose failure was already shown, keyed by provider + version + cause so a new cause shows once. */
const shown = new Map<LocalAgentProvider, string>()

function failureDescription(kind: EngineUpdateErrorKind | undefined): string {
  switch (kind) {
    case 'permission':
      return t('Permission was denied. Check folder access, or try again.')
    case 'network':
      return t('Could not reach the update server. It will try again later, or you can try now.')
    case 'timeout':
      return t('The update took too long. It will try again later, or you can try now.')
    case 'node_missing':
      return t('Node.js or npm was not found. Install it and try again.')
    case 'unknown':
    case undefined:
      return t('It will try again later, or you can try now.')
  }
}

/** Says nothing while the updates work; when one fails, shows the version, cause and a retry button. */
export function EngineUpdateNotice() {
  const { engines } = useEngineUpdates()

  useEffect(() => {
    for (const engine of engines) {
      if (engine.status !== 'failed') {
        shown.delete(engine.provider)
        continue
      }
      const key = `${engine.version ?? ''}\n${engine.errorKind ?? ''}`

      if (shown.get(engine.provider) === key) continue
      shown.set(engine.provider, key)
      const title = engine.version
        ? t('Could not update {name} ({version})', { name: engine.name, version: engine.version })
        : t('Could not update {name}', { name: engine.name })

      toast.error(title, failureDescription(engine.errorKind), {
        // Nobody asked for this update, and it tries again alone.
        timeoutMs: 15_000,
        action: {
          label: t('Try again'),
          onClick: () =>
            void window.api.mexericaEngineUpdatesRetry(engine.provider).then(setEngineUpdates),
        },
      })
    }
  }, [engines])

  return null
}
