// MEP-997: the server refused a new session because its machine is above its RAM limit.
import { t } from '../../i18n/index.ts'

/** The toast for that refusal, in the app's language, or null when the event is not one. */
export function memoryRefusalToast(event: { memory?: unknown }): [string, string] | null {
  const memory = event.memory as { percent?: unknown; limit?: unknown } | undefined

  if (typeof memory?.percent !== 'number' || typeof memory.limit !== 'number') return null

  return [
    t('RAM at {percent}%, above the {limit}% limit', {
      percent: String(memory.percent),
      limit: String(memory.limit),
    }),
    t(
      'To keep the machine from freezing, no new session starts on it now. What is already running goes on. Wait for memory to free up and send again, or pick another machine.',
    ),
  ]
}
