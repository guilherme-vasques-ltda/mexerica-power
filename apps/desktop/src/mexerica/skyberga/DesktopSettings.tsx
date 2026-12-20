import { useState } from 'react'

import { desktopBridge } from './desktop-bridge.ts'
import { InstalledSettings } from './installed-settings.ts'
import { SkybergaSettingsApp } from './SkybergaSettingsApp'

export function DesktopSettings() {
  const [bridge] = useState(() => desktopBridge())

  return bridge ? (
    <InstalledSettings.Provider value={true}>
      <SkybergaSettingsApp api={bridge.api} />
    </InstalledSettings.Provider>
  ) : null
}
