import { db } from '@/lib/db'

type ImportRecord = {
  manifest: { bots: { key: string; instructions: string }[] }
  items: { key: string; kind: string; sessionId: string; state: string }[]
}

/**
 * The record of an import keeps the instructions each Bot arrived with. A text the person erased
 * leaves it too, once that Bot is done importing: a retry never reads it from there again.
 */
export async function forgetImportedInstructions(sessionId: string, userId: string, text: string) {
  if (!text) return
  const imports = db().collection<ImportRecord>('agent_bot_imports')
  const arrived = { kind: 'bot', sessionId, state: 'applied' }

  for (const { _id, items, manifest } of await imports
    .find({ userId, items: { $elemMatch: arrived } })
    .toArray()) {
    const key = items.find((item) => item.kind === 'bot' && item.sessionId === sessionId)?.key
    const source = manifest.bots.find((bot) => bot.key === key)

    // The Bot got the text with the place of its own files filled in.
    if (
      source?.instructions.replaceAll(/\{\{file:(.+?)\}\}/gu, `imported/${sessionId}/$1`) === text
    )
      await imports.updateOne(
        { _id },
        { $set: { 'manifest.bots.$[bot].instructions': '' } },
        { arrayFilters: [{ 'bot.key': key }] },
      )
  }
}
