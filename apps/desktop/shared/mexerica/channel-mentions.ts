// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type MentionMode = 'wake' | 'reference'

/** Preserve the choice when the composer saves or restores a draft and through both IPC paths. */
export const botChip = (id: string, mode: MentionMode) => `agent:${mode}:${id}`

export function channelMentionFields(chips: readonly string[] = []) {
  const mentions: string[] = []
  const botMentions: { id: string; mode: MentionMode }[] = []

  for (const chip of chips) {
    const match = /^agent:(wake|reference):(.+)$/u.exec(chip)

    if (match) botMentions.push({ id: match[2], mode: match[1] === 'wake' ? 'wake' : 'reference' })
    else mentions.push(chip)
  }

  return {
    ...(mentions.length ? { mentions } : {}),
    ...(botMentions.length ? { botMentions } : {}),
  }
}
