// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'

import { MobileSimulatorFailure } from './errors.ts'
import { encodeAdbText, requireRotation } from './validate.ts'

import type {
  MobileSimulatorAppearance,
  MobileSimulatorInput,
  MobileSimulatorRotation,
} from '../../../../src/mexerica/mobile-simulator/contract.ts'

export type CommandSpec = { file: string; args: string[] }

const simctl = (xcrun: string, args: string[]): CommandSpec => ({
  file: xcrun,
  args: ['simctl', ...args],
})

export const iosListCommand = (xcrun: string): CommandSpec =>
  simctl(xcrun, ['list', 'devices', '--json'])
export const androidListCommand = (adb = 'adb'): CommandSpec => ({
  file: adb,
  args: ['devices', '-l'],
})
export const avdListCommand = (emulator = 'emulator'): CommandSpec => ({
  file: emulator,
  args: ['-list-avds'],
})
export const bootIosCommand = (xcrun: string, udid: string): CommandSpec =>
  simctl(xcrun, ['boot', udid])
export const shutdownIosCommand = (xcrun: string, udid: string): CommandSpec =>
  simctl(xcrun, ['shutdown', udid])
export const startAvdCommand = (emulator: string, name: string): CommandSpec => ({
  file: emulator,
  args: ['-avd', name, '-no-snapshot-save'],
})
export const iosScreenshotCommand = (xcrun: string, udid: string): CommandSpec =>
  simctl(xcrun, ['io', udid, 'screenshot', '--type=png', '-'])
export const androidScreenshotCommand = (adb: string, serial: string): CommandSpec => ({
  file: adb,
  args: ['-s', serial, 'exec-out', 'screencap', '-p'],
})
export const iosAppearanceCommand = (
  xcrun: string,
  udid: string,
  appearance: MobileSimulatorAppearance,
): CommandSpec => simctl(xcrun, ['ui', udid, 'appearance', appearance])
export const androidAppearanceCommand = (
  adb: string,
  serial: string,
  appearance: MobileSimulatorAppearance,
): CommandSpec => ({
  file: adb,
  args: ['-s', serial, 'shell', 'cmd', 'uimode', 'night', appearance === 'dark' ? 'yes' : 'no'],
})
export const androidTapCommand = (
  adb: string,
  serial: string,
  x: number,
  y: number,
): CommandSpec => ({
  file: adb,
  args: ['-s', serial, 'shell', 'input', 'tap', String(x), String(y)],
})
export const androidTextCommand = (adb: string, serial: string, text: string): CommandSpec => ({
  file: adb,
  args: ['-s', serial, 'shell', 'input', 'text', encodeAdbText(text)],
})
export const androidKeyCommand = (
  adb: string,
  serial: string,
  key: 'back' | 'home',
): CommandSpec => ({
  file: adb,
  args: ['-s', serial, 'shell', 'input', 'keyevent', key === 'back' ? '4' : '3'],
})
export const androidRotateCommands = (
  adb: string,
  serial: string,
  rotation: MobileSimulatorRotation,
): CommandSpec[] => [
  {
    file: adb,
    args: ['-s', serial, 'shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0'],
  },
  {
    file: adb,
    args: [
      '-s',
      serial,
      'shell',
      'settings',
      'put',
      'system',
      'user_rotation',
      requireRotation(rotation) === 'landscape' ? '1' : '0',
    ],
  },
]
export const openSimulatorCommand = (udid: string): CommandSpec => ({
  file: '/usr/bin/open',
  args: ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', udid],
})

export function androidInputCommands(
  adb: string,
  serial: string,
  gesture: MobileSimulatorInput,
): CommandSpec[] {
  if (gesture.type === 'tap') return [androidTapCommand(adb, serial, gesture.x, gesture.y)]
  if (gesture.type === 'text') return [androidTextCommand(adb, serial, gesture.text)]
  if (gesture.type === 'key') return [androidKeyCommand(adb, serial, gesture.key)]

  return androidRotateCommands(adb, serial, gesture.rotation)
}

export const androidWmSizeCommand = (adb: string, serial: string): CommandSpec => ({
  file: adb,
  args: ['-s', serial, 'shell', 'wm', 'size'],
})

export type ExecResult = { stdout: Buffer; stderr: Buffer }
export type ExecOptions = { timeoutMs?: number; maxBuffer?: number; env?: NodeJS.ProcessEnv }
export type Runner = (spec: CommandSpec, options?: ExecOptions) => Promise<ExecResult>

export const RUN_TIMEOUT_MS = 30_000
export const MAX_OUTPUT_BUFFER = 16 * 1024 * 1024

function asBuffer(value: Buffer | string): Buffer {
  return Buffer.isBuffer(value) ? value : Buffer.from(value)
}

export const runCommand: Runner = (spec, options = {}) =>
  new Promise((resolve, reject) => {
    try {
      execFile(
        spec.file,
        spec.args,
        {
          shell: false,
          windowsHide: true,
          encoding: 'buffer',
          timeout: options.timeoutMs ?? RUN_TIMEOUT_MS,
          maxBuffer: options.maxBuffer ?? MAX_OUTPUT_BUFFER,
          ...(options.env ? { env: options.env } : {}),
        },
        (error, stdout, stderr) => {
          const stderrText = asBuffer(stderr ?? Buffer.alloc(0))
            .toString('utf8')
            .slice(0, 4000)

          if (error) {
            const code = (error as NodeJS.ErrnoException).code
            const killed = (error as { killed?: boolean }).killed === true

            reject(
              new MobileSimulatorFailure(
                killed || code === 'ETIMEDOUT' ? 'timeout' : 'failed',
                stderrText,
              ),
            )

            return
          }
          resolve({
            stdout: asBuffer(stdout ?? Buffer.alloc(0)),
            stderr: asBuffer(stderr ?? Buffer.alloc(0)),
          })
        },
      )
    } catch (error) {
      reject(new MobileSimulatorFailure('failed', error instanceof Error ? error.message : ''))
    }
  })

export function mapPoint(
  viewX: number,
  viewY: number,
  viewW: number,
  viewH: number,
  deviceW: number,
  deviceH: number,
  rotation: MobileSimulatorRotation,
): { x: number; y: number } {
  const values = [viewX, viewY, viewW, viewH, deviceW, deviceH]

  if (values.some((value) => !Number.isFinite(value)))
    throw new MobileSimulatorFailure('invalid-input')
  if (viewW <= 0 || viewH <= 0 || deviceW <= 0 || deviceH <= 0)
    throw new MobileSimulatorFailure('invalid-input')
  requireRotation(rotation)
  const targetW = rotation === 'landscape' ? deviceH : deviceW
  const targetH = rotation === 'landscape' ? deviceW : deviceH
  const scaleX = targetW / viewW
  const scaleY = targetH / viewH
  const x = Math.min(targetW - 1, Math.max(0, Math.round(viewX * scaleX)))
  const y = Math.min(targetH - 1, Math.max(0, Math.round(viewY * scaleY)))

  return { x, y }
}
