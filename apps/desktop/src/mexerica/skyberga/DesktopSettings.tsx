// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { isMac } from '../../lib/platform.ts'

import { sky } from './copy.ts'
import { desktopBridge } from './desktop-bridge.ts'
import { InstalledSettings } from './installed-settings.ts'
import { SkybergaSettingsApp } from './SkybergaSettingsApp'

export function DesktopSettings() {
  const [bridge] = useState(() => desktopBridge())

  if (bridge)
    return (
      <InstalledSettings.Provider value={true}>
        <SkybergaSettingsApp api={bridge.api} />
      </InstalledSettings.Provider>
    )
  if (isMac) return null

  return (
    <p role="status" className="max-w-[760px] font-sans text-[13px] text-secondary">
      {sky(
        'Skyberga runs only on the Mac for now. It comes to Windows and Linux in a later version.',
      )}
    </p>
  )
}
