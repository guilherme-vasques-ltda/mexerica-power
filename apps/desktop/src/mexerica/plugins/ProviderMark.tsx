// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { providerNames } from './model'

import type { Provider } from './contract'

import './provider-marks.css'

const marks = {
  capy: 'Ca',
  devin: 'De',
  cursor: 'Cu',
  paradev: 'Pa',
  t3: 'T3',
} as const

/** Local, consistent monograms: no network images or implied vendor artwork.
 *  Decorative only where the service's name is written beside it. */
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
      {marks[provider]}
    </span>
  )
}
