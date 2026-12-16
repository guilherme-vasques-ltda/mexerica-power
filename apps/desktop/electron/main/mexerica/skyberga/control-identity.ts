// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

export type ControlIdentity = {
  identifier: string | null
  title: string | null
  description: string | null
  label: string | null
}

const fieldHash = (value: string | undefined) =>
  value ? createHash('sha256').update(value, 'utf8').digest('hex') : null

// These hashes stay in main and in the executor's private pipe. Match exact UTF-8 bytes.
export function controlIdentityOf(node: {
  automation_id?: string
  title?: string
  description?: string
  label?: string
}): ControlIdentity {
  return {
    identifier: fieldHash(node.automation_id),
    title: fieldHash(node.title),
    description: fieldHash(node.description),
    label: fieldHash(node.label),
  }
}
