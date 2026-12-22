import { t } from '../../i18n/index.ts'

import { failureText } from './reason.ts'

const OPENCODE_START =
  /(?:^OpenCode could not start\.)|(?:\bStandalone server exited before reporting readiness\b)/u

/** Its next step is worth saying even on a line the server gives no cause. */
export function openCodeStartText(message: string): string | undefined {
  return OPENCODE_START.test(message)
    ? t(
        'OpenCode could not start. Send your message again. If it keeps failing, update OpenCode on the computer or choose another AI for the Bot.',
      )
    : undefined
}

// The server's and the runtime's own English lines for a turn that ended without an answer or a
// message still waiting, said in the person's language. Anything else keeps the server's line, as before.
const LINES: [RegExp, () => string][] = [
  [
    /^This model does not support chat\. Choose another model\.$/u,
    () => failureText('chat_model_incompatible'),
  ],
  [
    /agent not found/i,
    () =>
      t(
        'The runtime chosen for this task was not found where it runs. Choose another and try again.',
      ),
  ],
  [/stopped before the agent finished/i, () => t('It was stopped before it finished.')],
  // A request said in a live call, on an engine that takes none (the server's own line).
  [
    /^This request was not run\. Type it in the app\.$/,
    () => t('This voice request was not run. Type the request in the app.'),
  ],
  [
    /loading the session/i,
    () => t('The session is still opening. The message waits and goes out next.'),
  ],
  [
    /failed before it could answer/i,
    () => t('It stopped with an error before answering. Try again or choose another runtime.'),
  ],
  [
    /The Mexerica tools could not start:/u,
    () =>
      t(
        'The Mexerica tools could not start. Check the runtime’s proxy (HTTPS_PROXY) and certificate (NODE_EXTRA_CA_CERTS) settings, then try again.',
      ),
  ],
]

export function interruptionText(message: string): string | undefined {
  return openCodeStartText(message) ?? LINES.find(([pattern]) => pattern.test(message))?.[1]()
}
