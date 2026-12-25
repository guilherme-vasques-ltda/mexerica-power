import { isMexeriquinha } from '@/lib/agent/mexeriquinhas'

/**
 * All another Bot learns of a reserved Bot: its name, its role (the face it wears) and that it is
 * reserved. No id to read or message, no dates, counts, instructions or parents.
 */
export function reservedStub(bot: { title: string; avatar?: string }) {
  return {
    title: bot.title,
    is_bot: true as const,
    reserved: true as const,
    ...(bot.avatar && isMexeriquinha(bot.avatar) ? { role: bot.avatar } : {}),
  }
}
