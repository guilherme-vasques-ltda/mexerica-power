// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { PLUGIN_LOGOS } from './logos/logos'
import { providerNames } from './model'

import type { Provider } from './contract'
import type { PluginLogoId } from './logos/logos'

/** A plugin's logo on a light tile, from local data (logos/ORIGEM.md): no network image. */
export function PluginLogo({ id, size = 'md' }: { id: PluginLogoId; size?: 'md' | 'lg' }) {
  return (
    <span className="plugin-logo" data-size={size} aria-hidden="true">
      <img data-public-media="" src={PLUGIN_LOGOS[id]} alt="" draggable={false} />
    </span>
  )
}

/** A service's logo. Decorative only where the service's name is written beside it. */
export function ProviderMark({
  provider,
  decorative = false,
}: {
  provider: Provider
  decorative?: boolean
}) {
  return (
    <span
      className="plugin-provider-mark"
      data-provider={provider}
      {...(decorative
        ? { 'aria-hidden': true }
        : { role: 'img', 'aria-label': providerNames[provider], title: providerNames[provider] })}
    >
      <img data-public-media="" src={PLUGIN_LOGOS[provider]} alt="" draggable={false} />
    </span>
  )
}
