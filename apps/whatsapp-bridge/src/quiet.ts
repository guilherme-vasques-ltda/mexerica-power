// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

const METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table'] as const

/**
 * The Signal library prints whole session records (private keys included) through `console` when
 * a session is replaced or a message fails to decrypt. The bridge never uses `console`: every
 * library line is dropped, and the bridge's own lines go through `say`.
 */
export function silenceConsole(): void {
  for (const method of METHODS) {
    ;(console as unknown as Record<string, unknown>)[method] = () => undefined
  }
}

/**
 * One fixed line to stderr; callers never pass phone numbers, ids, texts, pairing codes or keys.
 * Counts and WhatsApp's close codes (`tally.ts`) are the only values a line may carry.
 */
export function say(line: string): void {
  process.stderr.write(`whatsapp-bridge: ${line}\n`)
}
