// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'

import { ordinaryOrigin } from './browser-page.ts'
import { redactAxLabel } from './decision-client.ts'

import type { WindowAddress } from './safety-gate.ts'

export type PageHeadings = { title: string; recipient?: string }

type Stamp = { site?: string | null; stepTab?: string }

const text = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 512 && value.trim().length > 0

export function pageHeadings(value: unknown, expected: Stamp): PageHeadings | null {
  if (!value || typeof value !== 'object' || !expected.site || !expected.stepTab) return null
  const { title, recipient, origin, stepTab } = value as Record<string, unknown>

  if (
    stepTab !== expected.stepTab ||
    typeof origin !== 'string' ||
    ordinaryOrigin([origin]) !== expected.site ||
    !text(title)
  )
    return null

  return { title, ...(text(recipient) ? { recipient } : {}) }
}

export const headingLabels = ({ title, recipient }: PageHeadings) =>
  [title, recipient].flatMap((label) => (label ? [redactAxLabel(label)] : []))

export function readWindowsHeadings(
  executable: string,
  { appPid, windowId }: WindowAddress,
  expected: Stamp,
  signal: AbortSignal,
) {
  return new Promise<PageHeadings | null>((resolve) => {
    execFile(
      executable,
      ['--page-headings', String(appPid), String(windowId)],
      { signal, windowsHide: true, timeout: 800, maxBuffer: 8192 },
      (error, output) => {
        try {
          resolve(error ? null : pageHeadings(JSON.parse(output), expected))
        } catch {
          resolve(null)
        }
      },
    )
  })
}
