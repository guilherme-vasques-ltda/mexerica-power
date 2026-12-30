// What takes and reads pictures of the window in front in a session, with the same windows and apps
// left out of all of them.
import { join } from 'node:path'

import { createCaptureAdapter } from './capture-adapter.ts'
import { createOcrAdapter } from './ocr-adapter.ts'

import type { desktopDriver } from './driver.ts'

type Options = {
  root: string
  guardPath: string
  driver: () => ReturnType<typeof desktopDriver>
  protectedApps: () => readonly string[]
  excludedWindows: () => readonly number[]
}

export function sessionPictures({ root, guardPath, driver, ...left }: Options) {
  const options = {
    executable: process.platform === 'win32' ? guardPath : join(root, 'skyberga-capture'),
    ...left,
  }

  return {
    options,
    capture: createCaptureAdapter({ ...options, surface: () => driver().surface() }),
    ocr: createOcrAdapter({
      ...options,
      executable: join(root, 'skyberga-ocr'),
      surface: (signal) => driver().probe(signal),
      timeoutMs: 1000,
    }),
  }
}
