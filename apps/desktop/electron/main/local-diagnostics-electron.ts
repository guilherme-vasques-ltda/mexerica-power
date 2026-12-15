import { powerMonitor } from 'electron'

import { localDiagnostics } from '../local-diagnostics/service.ts'

import { disposeDiagnosticPages } from './local-diagnostics-page.ts'

let removeListeners: (() => void) | undefined

export function initLocalDiagnostics() {
  if (removeListeners) return
  const thermal = ({ state }: { state: string }) => localDiagnostics.thermalChanged(state)
  const suspend = () => localDiagnostics.suspend(true)
  const resume = () => {
    localDiagnostics.suspend(false)
    readThermal()
  }
  const readThermal = () => {
    if (process.platform !== 'darwin') return
    try {
      localDiagnostics.thermalChanged(powerMonitor.getCurrentThermalState())
    } catch {
      localDiagnostics.thermalChanged('unknown')
    }
  }

  if (process.platform === 'darwin') powerMonitor.on('thermal-state-change', thermal)
  powerMonitor.on('suspend', suspend)
  powerMonitor.on('resume', resume)
  readThermal()
  localDiagnostics.start()

  removeListeners = () => {
    powerMonitor.off('thermal-state-change', thermal)
    powerMonitor.off('suspend', suspend)
    powerMonitor.off('resume', resume)
  }
}

export function stopLocalDiagnostics() {
  removeListeners?.()
  removeListeners = undefined
  localDiagnostics.dispose()
  disposeDiagnosticPages()
}
