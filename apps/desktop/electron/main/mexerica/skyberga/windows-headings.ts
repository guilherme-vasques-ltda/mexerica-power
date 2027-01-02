// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'

import { ordinaryOrigin } from './browser-page.ts'
import { redactAxLabel } from './decision-client.ts'

import type { WindowAddress } from './safety-gate.ts'
import type { AxSnapshot } from './ax-resolver.ts'

type Caption = { id: string; label: string }
export type PageHeadings = { title?: string; recipient?: string; captions?: readonly Caption[] }

type Stamp = { site?: string | null; stepTab?: string }

const text = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 512 && value.trim().length > 0

export function pageHeadings(value: unknown, expected: Stamp): PageHeadings | null {
  if (!value || typeof value !== 'object' || !expected.site || !expected.stepTab) return null
  const { title, recipient, origin, stepTab, captions } = value as Record<string, unknown>

  if (
    stepTab !== expected.stepTab ||
    typeof origin !== 'string' ||
    ordinaryOrigin([origin]) !== expected.site
  )
    return null

  const fields: Caption[] =
    Array.isArray(captions) && captions.length <= 8
      ? captions.flatMap((field) =>
          field && text(field.id) && text(field.label)
            ? [{ id: field.id, label: field.label }]
            : [],
        )
      : []

  if (!text(title) && !fields.length) return null

  return {
    ...(text(title) && { title, ...(text(recipient) && { recipient }) }),
    ...(fields.length && { captions: fields }),
  }
}

export const headingLabels = ({ title, recipient }: PageHeadings) =>
  [title, recipient].flatMap((label) => (label ? [redactAxLabel(label)] : []))

export function provenFieldLabels({ nodes, windowsHeadings }: AxSnapshot) {
  const labels = new Map<number, string>()
  const captions = windowsHeadings?.captions ?? []

  for (const { id, label } of captions) {
    if (captions.filter((caption) => caption.id === id || caption.label === label).length !== 1)
      continue
    const same = nodes.filter((node) => node.automation_id === id)
    const node = same[0]

    if (same.length === 1 && node?.role === 'AXTextField' && node.enabled && node.label === label)
      labels.set(node.index, label)
  }

  return labels
}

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
