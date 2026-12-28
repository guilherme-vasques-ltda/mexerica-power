// What makes a report healthy, decided here from what the machine measured. Whether it is big
// enough for an offer is the stock's decision, from the size.

import { AGENT_PROTOCOL, MIN_AGENT_VERSION } from './contract'

import type { MachineSize } from '../cloud-stock/store'
import type { Signal } from './contract'

const SUPPORTED_OS: Record<string, string[]> = { ubuntu: ['24.04'], debian: ['12', '13'] }
const SUPPORTED_ARCH = ['x86_64']

function olderThan(version: string, minimum: string): boolean {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return true

  return version.localeCompare(minimum, undefined, { numeric: true }) < 0
}

export function healthProblems(signal: Signal): string[] {
  const problems: string[] = []

  if (signal.protocol !== AGENT_PROTOCOL || olderThan(signal.agentVersion, MIN_AGENT_VERSION))
    problems.push('agent_version')
  if (!SUPPORTED_OS[signal.os.id]?.includes(signal.os.version)) problems.push('image')
  if (!SUPPORTED_ARCH.includes(signal.arch)) problems.push('arch')
  if (signal.rebootRequired) problems.push('reboot_required')

  return problems
}

/** Decimal gigabytes, rounded down: never more than the machine can use. */
export const measuredSize = (signal: Signal): MachineSize => ({
  vcpus: signal.vcpus,
  memoryGb: Math.floor(signal.memoryBytes / 1e9),
  diskGb: Math.floor(signal.diskFreeBytes / 1e9),
})
