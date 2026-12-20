// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'

import { simulatorCall } from './client.ts'
import { errorText } from './errorText.ts'

import type {
  MobileSimulatorAppearance,
  MobileSimulatorDevice,
  MobileSimulatorDiagnosis,
  MobileSimulatorErrorCode,
  MobileSimulatorInput,
} from '../../../shared/mexerica/mobile-simulator.ts'

export function isDeviceOn(device: MobileSimulatorDevice, started: Set<string>): boolean {
  return started.has(device.id) || device.state === 'booted' || device.state === 'device'
}

export function useMobileSimulator(teamId: string, ownerId: string, visible: boolean) {
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<MobileSimulatorErrorCode | null>(null)
  const [diagnosis, setDiagnosis] = useState<MobileSimulatorDiagnosis | null>(null)
  const [devices, setDevices] = useState<MobileSimulatorDevice[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [started, setStarted] = useState<Set<string>>(() => new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const [appearance, setAppearance] = useState<MobileSimulatorAppearance | null>(null)
  const generation = useRef(0)
  const mounted = useRef(false)

  const load = useCallback(async () => {
    const current = ++generation.current

    setLoading(true)
    setLoadError(null)
    const [found, listed] = await Promise.all([
      simulatorCall('mobile-simulator:diagnose', teamId, null),
      simulatorCall('mobile-simulator:list', teamId, null),
    ])

    if (generation.current !== current) return
    setLoading(false)
    if (!found.ok) {
      setLoadError(found.error)

      return
    }
    if (!listed.ok) {
      setLoadError(listed.error)

      return
    }
    setDiagnosis(found.value)
    setDevices(listed.value)
  }, [teamId])

  const refreshDevices = useCallback(async () => {
    const listed = await simulatorCall('mobile-simulator:list', teamId, null)

    if (listed.ok) setDevices(listed.value)
  }, [teamId])

  useEffect(() => {
    if (!visible && mounted.current) return
    mounted.current = true
    void load()

    return () => {
      generation.current += 1
    }
  }, [visible, load])

  useEffect(() => {
    return () => {
      void simulatorCall('mobile-simulator:release', teamId, { ownerId })
    }
  }, [teamId, ownerId])

  const showError = useCallback((code: MobileSimulatorErrorCode) => {
    toast.error(t('Mobile simulator'), errorText(code))
  }, [])

  async function boot(device: MobileSimulatorDevice) {
    setBusy('boot')
    const result = await simulatorCall('mobile-simulator:boot', teamId, {
      deviceId: device.id,
      ownerId,
    })

    setBusy(null)
    if (!result.ok) {
      showError(result.error)

      return
    }
    setStarted((previous) => new Set(previous).add(device.id))
    await refreshDevices()
  }

  async function shutdown(device: MobileSimulatorDevice) {
    setBusy('shutdown')
    const result = await simulatorCall('mobile-simulator:shutdown', teamId, {
      deviceId: device.id,
      ownerId,
    })

    setBusy(null)
    if (!result.ok) {
      showError(result.error)

      return
    }
    setStarted((previous) => {
      const next = new Set(previous)

      next.delete(device.id)

      return next
    })
    await refreshDevices()
  }

  async function openSimulator(device: MobileSimulatorDevice) {
    setBusy('open')
    const result = await simulatorCall('mobile-simulator:open-simulator', teamId, {
      deviceId: device.id,
    })

    setBusy(null)
    if (!result.ok) showError(result.error)
  }

  async function changeAppearance(device: MobileSimulatorDevice, next: MobileSimulatorAppearance) {
    setBusy(`appearance-${next}`)
    const result = await simulatorCall('mobile-simulator:appearance', teamId, {
      deviceId: device.id,
      appearance: next,
    })

    setBusy(null)
    if (!result.ok) {
      showError(result.error)

      return
    }
    setAppearance(next)
  }

  async function sendInput(device: MobileSimulatorDevice, input: MobileSimulatorInput) {
    const result = await simulatorCall('mobile-simulator:input', teamId, {
      deviceId: device.id,
      input,
    })

    if (!result.ok) {
      showError(result.error)

      return false
    }

    return true
  }

  const selected = devices.find((device) => device.id === selectedId) ?? devices.at(0)

  return {
    loading,
    loadError,
    diagnosis,
    devices,
    selected,
    selectedId: selected?.id ?? '',
    setSelectedId,
    started,
    busy,
    appearance,
    load,
    boot,
    shutdown,
    openSimulator,
    changeAppearance,
    sendInput,
    showError,
  }
}
