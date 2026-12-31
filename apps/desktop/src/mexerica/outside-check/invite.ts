// One line, once per computer, when a person turns Full Access on without the hidden order check.
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { requestSettingsSection } from '../settings-link/openSettings'

import { parseOutsideCheckOffer, parseOutsideCheckState } from './contract'
import { OUTSIDE_CHECK_SECTION } from './settings-nav'

const SHOWN = 'mexerica.outsideCheckInvite'

/** Never holds the choice back: a server without the check, or no answer, shows nothing. */
export async function inviteToOutsideCheck(): Promise<void> {
  try {
    if (localStorage.getItem(SHOWN)) return
    if (!parseOutsideCheckOffer(await window.api.mexericaOutsideCheck({ kind: 'offer' }))) return
    const state = parseOutsideCheckState(await window.api.mexericaOutsideCheck({ kind: 'state' }))

    if (state.enabled || localStorage.getItem(SHOWN)) return
    localStorage.setItem(SHOWN, '1')
  } catch {
    return
  }
  toast.info(t('An AI can also look for hidden orders in what your Agents read.'), undefined, {
    action: { label: t('See how'), onClick: () => requestSettingsSection(OUTSIDE_CHECK_SECTION) },
  })
}
