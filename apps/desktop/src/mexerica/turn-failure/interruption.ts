import { t } from '../../i18n/index.ts'

import { failureText } from './reason.ts'

const OPENCODE_START =
  /(?:^OpenCode could not start\.)|(?:\bStandalone server exited before reporting readiness\b)/u

const OUTDATED_DESKTOP =
  /Nuphos Desktop on (?<computer>[^\n]{1,120}?) is out of date\. (?<ready>The downloaded update is ready\.)?/u

function outdatedDesktopText(message: string): string | undefined {
  const { computer, ready } = OUTDATED_DESKTOP.exec(message)?.groups ?? {}

  if (!computer) return undefined
  const outdated =
    computer === 'the computer running this agent'
      ? t('Nuphos on this computer is out of date. Update it there, then send your message again.')
      : t('Nuphos on {box} is out of date. Bots and tasks on it may fail.', { box: computer })
  const step = ready
    ? t('Quit Nuphos fully on it (⌘Q on a Mac) and reopen it. If it doesn’t close, quit it again.')
    : t(
        'Open Nuphos on it and let the update download, then quit it fully (⌘Q on a Mac) and reopen it.',
      )

  return `${outdated} ${step}`
}

// The server's own sentences for a failure the person can fix, whole, so a raw error never matches.
const NEXT_STEPS: [RegExp, () => string][] = [
  [
    /^The AI returned an incomplete or invalid action\.$/u,
    () => t('The AI returned an incomplete or invalid action.'),
  ],
  [
    /^The AI returned an incomplete or invalid action\. An earlier action may already have run\. Check the conversation before sending again\.$/u,
    () =>
      `${t('The AI returned an incomplete or invalid action.')} ${t('An earlier action may already have run. Check the conversation before sending again.')}`,
  ],
  [
    /^This computer cannot hold changes until you approve the plan\./u,
    () =>
      t(
        'This computer cannot hold changes until you approve the plan. Update Mexerica on it, or send the request without seeing the plan first.',
      ),
  ],
  [
    /^This computer cannot keep your Agent in its own folder with this AI\./u,
    () =>
      t(
        'This computer cannot keep your Agent in its own folder with this AI. Use OpenCode or Pi, or ask whoever manages the computer to update Mexerica on it.',
      ),
  ],
  [
    /Nuphos on this computer is out of date\. Update it there, then try again\.$/u,
    () =>
      t('Nuphos on this computer is out of date. Update it there, then send your message again.'),
  ],
  [
    OPENCODE_START,
    () =>
      t(
        'OpenCode could not start. Send your message again. If it keeps failing, update OpenCode on the computer or choose another AI for the Bot.',
      ),
  ],
  [/^OpenCode 1 does not open this project in Mexerica\b/u, () => failureText('project_plugins')],
  [
    /^This computer couldn't reach the model provider's API\./u,
    () =>
      t(
        'This computer couldn’t reach the model provider. Check its internet, proxy or VPN, then send your message again.',
      ),
  ],
  [
    /^This conversation is too long for the model\. Your next message continues/u,
    () =>
      t(
        'This conversation is too long for the model. Your next message continues from its recent part. If it happens again, send a shorter message or choose a model that takes longer conversations.',
      ),
  ],
  [
    /^This conversation is too long for the model\./u,
    () =>
      t(
        'This conversation is too long for the model. Start a new one, or choose a model that takes longer conversations.',
      ),
  ],
  [
    /^This model isn't available through the agent's current API endpoint or key\./u,
    () => t('This model isn’t available with the current key or address. Choose another model.'),
  ],
  [
    /^The model sent \d+ empty replies in a row\./u,
    () => t('The model sent only empty replies. Try again, or choose another model.'),
  ],
]

/** What the person can do about it: worth saying even on a line the server gives no cause. */
export function nextStepText(message: string): string | undefined {
  return (
    outdatedDesktopText(message) ?? NEXT_STEPS.find(([pattern]) => pattern.test(message))?.[1]()
  )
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
  return nextStepText(message) ?? LINES.find(([pattern]) => pattern.test(message))?.[1]()
}
