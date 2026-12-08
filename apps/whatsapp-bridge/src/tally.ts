// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

/**
 * Counts of what the bridge heard and did, by fixed name, so an operator can tell a silent
 * socket from dropped messages. Only names and counts: never a number, an id or a text.
 */
export class Tally {
  private readonly counts = new Map<string, number>()

  add(name: string): void {
    this.counts.set(name, (this.counts.get(name) ?? 0) + 1)
  }

  /** "name=count …" since the last call, sorted by name; undefined when nothing happened. */
  take(): string | undefined {
    if (!this.counts.size) return undefined
    const line = [...this.counts]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, count]) => `${name}=${count}`)
      .join(' ')

    this.counts.clear()

    return line
  }
}

/** Why `toIncoming` left a WhatsApp message out, as a fixed name. */
export function dropReason(message: any): string {
  const key = message?.key

  if (typeof key?.remoteJid !== 'string' || typeof key?.id !== 'string') return 'no_key'
  if (key.remoteJid.endsWith('@broadcast') || key.remoteJid.endsWith('@newsletter')) {
    return 'broadcast'
  }
  if (!message.message) return message.messageStubType ? 'stub' : 'no_content'

  return 'protocol'
}
