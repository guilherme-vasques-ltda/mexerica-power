import { useState } from 'react'

import { desktopBridge } from './desktop-bridge.ts'
import { SkybergaSettingsApp } from './SkybergaSettingsApp'

export function DesktopSettings() {
  const [bridge] = useState(() => desktopBridge())

  return bridge ? <SkybergaSettingsApp api={bridge.api} /> : null
}
