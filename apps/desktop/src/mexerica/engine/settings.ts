import { t } from '../../i18n/index.ts'

import type { RuntimeInstance } from '../../types/runtime.ts'

/** The host's last report remains available while its computer is offline. */
export function engineDetails({ provider, local }: Pick<RuntimeInstance, 'provider' | 'local'>) {
  const embedded = provider === 'mexerica-engine'
  const report = local?.engine
  let name: string

  if (embedded) name = t('Mexerica Engine — included and tested')
  else if (provider === 'opencode' && local)
    name =
      report?.origin === 'external'
        ? t('OpenCode — installed on this computer')
        : t('OpenCode — previous configuration')
  else if (provider === 'pi' && report?.origin === 'external')
    name = t('Pi — installed on this computer')
  else return

  const version = report?.version && t('Version {version}', { version: report.version })

  return { embedded, description: [name, version].filter(Boolean).join(' · ') }
}
