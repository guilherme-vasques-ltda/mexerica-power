import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../../../client-version.ts'
import { tunnelUrlFor } from '../../local-runtime/device-credential.ts'
import { RuntimeTunnelClient } from '../../local-runtime/tunnel-client.ts'

import { unavailable } from './bindings.ts'
import { engineProvider } from './inventory.ts'

import type { SocketLike } from '../../local-runtime/tunnel-client.ts'
import type { TunnelPurpose } from '../../local-runtime/tunnel-protocol.ts'
import type { vpsEngine } from './vps.ts'

const CHECK_MS = 1_000
const MAX_GAP_MS = 5_000
const REFRESH_MS = 30_000
const isEngineProvider = (provider: string) => provider === engineProvider

type Engine = Pick<ReturnType<typeof vpsEngine>, 'close' | 'refresh' | 'status'> & {
  open: (purpose: TunnelPurpose, id?: string) => SocketLike | null
}

type BoxOptions = {
  device: { apiUrl: string; deviceId: string; credential: string }
  current: () => boolean
  engine: (current: () => boolean, notify: () => void) => Engine
  dial: (
    url: string,
    headers: Record<string, string>,
    onRefused: (status: number) => void,
  ) => SocketLike
  stopped: () => void
  now?: () => number
}

export function boxHost({ device, current, engine, dial, stopped, now = Date.now }: BoxOptions) {
  let active = false
  let closed = false
  let epoch = 0
  let dialId = 0
  let checked = 0
  let refreshed = 0
  let live: Engine | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  const healthy = () => active && now() >= checked && now() - checked < MAX_GAP_MS && current()

  function reset() {
    epoch++
    live?.close()
    live = undefined
  }

  function pause() {
    if (!active) return
    active = false
    dialId++
    clearInterval(timer)
    reset()
    tunnel.stop()
  }

  function close() {
    if (closed) return
    closed = true
    pause()
  }

  function refuse() {
    close()
    stopped()
  }

  const tunnel = new RuntimeTunnelClient({
    status: () => ({ agents: {}, ...(healthy() ? live?.status() : {}) }),
    connectBackend: () => {
      if (!healthy()) throw unavailable()
      const attempt = ++dialId

      return dial(
        tunnelUrlFor(device.apiUrl, device.deviceId),
        {
          authorization: `Bearer ${device.credential}`,
          [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
        },
        (status) => {
          if (attempt === dialId && (status === 401 || status === 403)) refuse()
        },
      )
    },
    connectRuntime: (purpose, provider, id) =>
      isEngineProvider(provider) && healthy() ? (live?.open(purpose, id) ?? null) : null,
    onChange: (connected, superseded, revoked) => {
      reset()
      if (revoked || superseded) return refuse()
      if (!connected || !healthy()) return
      const generation = epoch

      live = engine(
        () => generation === epoch && healthy(),
        () => {
          if (generation === epoch) tunnel.sendStatus()
        },
      )
      refreshed = now()
      void live.refresh()
    },
  })

  function resume() {
    if (closed || active) return
    if (!current()) return refuse()
    active = true
    checked = now()
    tunnel.start()
    timer = setInterval(tick, CHECK_MS)
  }

  function tick() {
    if (!active) return
    if (!current()) return refuse()
    const time = now()

    if (time < checked || time - checked >= MAX_GAP_MS) {
      pause()
      resume()

      return
    }
    checked = time
    if (live && time - refreshed >= REFRESH_MS) {
      refreshed = time
      void live.refresh()
    }
  }

  return { close, pause, resume, tick }
}
