// Which microphone this computer uses for dictation, meetings and live calls (MEP-1795). The choice
// stays on the computer, not in the account. A chosen microphone is asked for exactly: when it is
// gone the opening fails and says so, and nothing ever listens through another one instead.
import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'
import { t } from '../../i18n/index.ts'
import { trackDesktopCapture } from '../desktop-updates/restartActivity.ts'

/** `label` only tells the person which one it was while it is away. */
export type Microphone = { id: string; label: string }

export const MICROPHONE_KEY = 'mexerica.voice.microphone'

/** Entries the system adds that repeat another microphone. */
const ALIASES = new Set(['default', 'communications'])

export class MicrophoneMissingError extends Error {
  override name = 'MicrophoneMissingError'
}

export const isMicrophoneMissing = (cause: unknown): boolean =>
  cause instanceof MicrophoneMissingError

export function microphoneMissingText(): string {
  return t(
    'The microphone you chose is not connected. Connect it, or choose another one in Settings > Voice.',
  )
}

const listeners = new Set<() => void>()
const goneListeners = new Set<() => void>()

function parseChoice(raw: string | null): Microphone | null {
  try {
    const saved = JSON.parse(raw ?? 'null') as Partial<Microphone> | null

    if (typeof saved?.id !== 'string' || !saved.id) return null

    return { id: saved.id, label: typeof saved.label === 'string' ? saved.label : '' }
  } catch {
    return null
  }
}

export const readMicrophone = (): Microphone | null => parseChoice(readLocalStorage(MICROPHONE_KEY))

/** Saves the choice, or goes back to the system's default with null. */
export function saveMicrophone(choice: Microphone | null): void {
  writeLocalStorage(MICROPHONE_KEY, choice ? JSON.stringify(choice) : '')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === MICROPHONE_KEY) listener()
  }

  listeners.add(listener)
  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function useMicrophone(): Microphone | null {
  const raw = useSyncExternalStore(
    subscribe,
    () => readLocalStorage(MICROPHONE_KEY),
    () => null,
  )

  return parseChoice(raw)
}

/** Told when the chosen microphone goes away during a recording; a call tells it on its own. */
export function onMicrophoneGone(listener: () => void): () => void {
  goneListeners.add(listener)

  return () => goneListeners.delete(listener)
}

function announceGone(): void {
  for (const listener of goneListeners) listener()
}

/** Opens the chosen microphone, or the system's default when none was chosen, keeping `options`. */
export async function openMicrophoneStream(
  options?: MediaTrackConstraints,
  gone: () => void = announceGone,
): Promise<MediaStream> {
  const choice = readMicrophone()

  let stream: MediaStream

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: choice ? { ...options, deviceId: { exact: choice.id } } : (options ?? true),
    })
  } catch (cause) {
    const name = (cause as { name?: unknown } | null)?.name

    if (choice && (name === 'OverconstrainedError' || name === 'NotFoundError'))
      throw new MicrophoneMissingError()
    throw cause
  }
  // Stopping a track does not fire `ended`: only the device going away does.
  if (choice)
    for (const track of stream.getTracks()) track.addEventListener('ended', gone, { once: true })

  return trackDesktopCapture(stream)
}

export type MicrophoneList = {
  devices: Microphone[]
  /** The system hides the names, and sometimes the devices, until the microphone is allowed. */
  hidden: boolean
}

/** The microphones connected now. Reading the list never turns a microphone on. */
export async function listMicrophones(): Promise<MicrophoneList> {
  const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(
    (device) => device.kind === 'audioinput',
  )
  const devices = inputs
    .filter((device) => device.deviceId && !ALIASES.has(device.deviceId))
    .map((device) => ({ id: device.deviceId, label: device.label }))

  return { devices, hidden: inputs.some((device) => !device.deviceId || !device.label) }
}

/** Asks for the microphone and lets it go at once, so the system shows the names. */
export async function allowMicrophoneNames(): Promise<void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })

  for (const track of stream.getTracks()) track.stop()
}
