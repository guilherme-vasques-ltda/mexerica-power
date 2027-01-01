// Up to where a conversation holds what its Agent said. A server that dies may have heard the end
// of an answer and not saved it: the one that takes the turn asks for all that came after this.
import { withRedis } from '@/lib/redis'

import { lastReceived, receivedMeta } from './received-output'

import type { Received } from './received-output'

/** As long as a computer keeps what its Agents said. */
const KEPT_MS = 60 * 60_000
const savedKey = (openabSessionId: string) => `mexerica:agent:output-saved:${openabSessionId}`

/** In one numbering the place only moves on. */
const MOVE_ON = `
local saved = redis.call('GET', KEYS[1])
if saved then
  local place = cjson.decode(saved)
  if place.run == ARGV[2] and place.n >= tonumber(ARGV[1]) then
    return redis.call('PEXPIRE', KEYS[1], ARGV[4])
  end
end
redis.call('SET', KEYS[1], ARGV[3], 'PX', ARGV[4])
return 1`

/**
 * A server whose turn said nothing yet last heard this session turns ago: its place would make
 * the next one ask again for answers other servers stored since.
 */
export const noteSaved = (openabSessionId: string, { n, run }: Received) =>
  withRedis((redis) =>
    redis.eval(
      MOVE_ON,
      1,
      savedKey(openabSessionId),
      String(n),
      run,
      JSON.stringify({ n, run }),
      String(KEPT_MS),
    ),
  )

async function savedOutput(openabSessionId: string): Promise<Received | undefined> {
  const saved = await withRedis((redis) => redis.get(savedKey(openabSessionId)))

  return saved ? (JSON.parse(saved) as Received) : undefined
}

/** For a turn whose server died. Nothing when it noted none: the computer then sends what nobody heard. */
export async function savedOutputMeta(
  openabSessionId: string,
): Promise<Record<string, unknown> | undefined> {
  const saved = await savedOutput(openabSessionId)

  return saved && { 'ai.mexerica/outputReceived': saved }
}

/**
 * For a session this server held until now. Another one may have heard and stored whole answers
 * since: asking from the last piece heard here would bring them again.
 */
export async function heardOrSavedMeta(openabSessionId: string): Promise<Record<string, unknown>> {
  const heard = lastReceived(openabSessionId)
  const saved = await savedOutput(openabSessionId)

  return saved && (heard?.run !== saved.run || heard.n < saved.n)
    ? { 'ai.mexerica/outputReceived': saved }
    : receivedMeta(openabSessionId)
}
