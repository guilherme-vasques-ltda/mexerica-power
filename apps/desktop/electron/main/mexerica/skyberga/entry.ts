// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { desktopFeatures } from '../../../../../../packages/skyberga/src/release.ts'

const ON = /^(1|true|yes|on)$/i

export const skybergaEnabled = (
  platform = process.platform,
  flag = process.env.MEXERICA_SKYBERGA_ENABLED,
  env: NodeJS.ProcessEnv = process.env,
) =>
  desktopFeatures.panel &&
  (platform === 'darwin' ||
    // On Windows it waits for the proof with a real AI and the installed app: only when asked.
    (platform === 'win32' && ON.test(flag ?? '')) ||
    (platform === 'linux' &&
      env.MEXERICA_SKYBERGA_X11 === '1' &&
      env.XDG_SESSION_TYPE === 'x11' &&
      !env.WAYLAND_DISPLAY &&
      /^(?:unix)?:\d+(?:\.\d+)?$/.test(env.DISPLAY ?? ''))) &&
  (!flag || ON.test(flag))

type Link = {
  locked: () => boolean
  request: (body: Record<string, unknown>) => Promise<unknown>
  connectionChanged: () => void
}
let link: Link | undefined

export function attachSkyberga(value: Link) {
  if (link) throw new Error('Skyberga already initialized')
  link = value

  return () => {
    if (link === value) link = undefined
  }
}

export const skybergaLocked = () => link?.locked() === true
export const skybergaConnectionChanged = () => link?.connectionChanged()
export const skybergaCapabilities = () => (link ? { skyberga: true as const } : {})

export function withSkyberga(next: ((request: unknown) => Promise<unknown>) | undefined) {
  return async (request: unknown) => {
    const body = request as Record<string, unknown> | null

    if (body?.method !== 'skyberga')
      return next?.(request) ?? Promise.reject(new Error('Unavailable'))
    const active = link

    if (!active) throw new Error('Skyberga unavailable')

    return { skyberga: body.op === 'locked' ? active.locked() : await active.request(body) }
  }
}

// Both macScreen.accessDeps and macScreen.deps wrap these ports. Install before either wrapper.
export function skybergaTransport<T extends object>(
  status: () => T,
  instances: Parameters<typeof withSkyberga>[0],
  isEnabled: () => boolean = skybergaEnabled,
) {
  return isEnabled()
    ? {
        status: () => ({ ...status(), ...skybergaCapabilities() }),
        instances: withSkyberga(instances),
      }
    : { status, instances }
}
