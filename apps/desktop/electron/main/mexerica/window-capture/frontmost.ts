// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { isOwnApp } from '../../../mexerica/own-desktop.ts'
import { createCaptureAdapter } from '../skyberga/capture-adapter.ts'
import { createOcrAdapter } from '../skyberga/ocr-adapter.ts'
import { PAYMENT_BUNDLES } from '../skyberga/payment-surfaces.ts'
import { matchesProtectedApp, systemApps } from '../skyberga/surface-policy.ts'

import { isProtectedWindowName } from './sources.ts'
import { windowText } from './text.ts'

import type { OcrAdapterResult } from '../skyberga/ocr-adapter.ts'

type FrontmostSurface = {
  windowId: number
  appPid: number
  identity: string
  bundleId: string
  appName: string
  windowTitle: string
  focused: boolean
  startTime: string
  windowFrame: { x: number; y: number; width: number; height: number }
}

export type FrontmostCapture =
  | { kind: 'captured'; bytes: Uint8Array; text: string; count: number }
  | { kind: 'refused' }
  | { kind: 'picker' }

export type UserProtectedApp = { bundleId: string; name: string }

export type FrontmostEnv = {
  platform?: NodeJS.Platform
  userApps?: readonly UserProtectedApp[]
  root?: string
  exists?: (path: string) => boolean
  surface?: (executable: string) => FrontmostSurface | null
  capture?: typeof createCaptureAdapter
  ocr?: typeof createOcrAdapter
}

export function isProtectedSurface(
  surface: Pick<FrontmostSurface, 'bundleId' | 'appName' | 'appPid' | 'windowTitle'>,
  userApps: readonly UserProtectedApp[] = [],
): boolean {
  return (
    userApps.some((app) => app.bundleId === surface.bundleId) ||
    isOwnApp({ pid: surface.appPid, bundleId: surface.bundleId, name: surface.appName }) ||
    PAYMENT_BUNDLES.some(
      (bundle) => surface.bundleId === bundle || surface.bundleId.startsWith(`${bundle}.`),
    ) ||
    matchesProtectedApp(systemApps, surface) ||
    isProtectedWindowName(surface.appName) ||
    isProtectedWindowName(surface.windowTitle)
  )
}

export async function captureFrontmostWindow(env: FrontmostEnv = {}): Promise<FrontmostCapture> {
  const platform = env.platform ?? process.platform

  if (platform !== 'darwin') return { kind: 'picker' }
  const root = env.root ?? (await import('../../local-runtime/index.ts')).bundleRoot()
  const capturePath = join(root, 'skyberga-capture')
  const guardPath = join(root, 'skyberga-guard')
  const ocrPath = join(root, 'skyberga-ocr')
  const exists = env.exists ?? existsSync

  if (![capturePath, guardPath, ocrPath].every((file) => exists(file))) return { kind: 'picker' }
  const surfaceAt = env.surface ?? (await import('../skyberga/driver.ts')).readSurface
  const initial = surfaceAt(guardPath)

  if (!initial) return { kind: 'picker' }
  const userApps = env.userApps ?? []

  if (isProtectedSurface(initial, userApps)) return { kind: 'refused' }
  const protectedApps = () => userApps.map((app) => app.bundleId)
  const live = () => surfaceAt(guardPath)
  const capture = (env.capture ?? createCaptureAdapter)({
    executable: capturePath,
    surface: live,
    excludedWindows: () => [],
    protectedApps,
  })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4000)

  try {
    const bytes = await capture(initial, initial.windowFrame, controller.signal, () => true)

    if (!bytes) return { kind: 'picker' }
    let text = ''
    let count = 0

    try {
      const ocr = (env.ocr ?? createOcrAdapter)({
        executable: ocrPath,
        surface: live,
        excludedWindows: () => [],
        protectedApps,
      })
      const result: OcrAdapterResult = await ocr(initial, controller.signal, () => true)

      if (result.ok) ({ text, count } = windowText(result.labels))
    } catch {
      // The image is still useful without text.
    }

    return { kind: 'captured', bytes, text, count }
  } catch {
    return { kind: 'picker' }
  } finally {
    clearTimeout(timer)
  }
}
