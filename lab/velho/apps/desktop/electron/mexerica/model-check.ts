import { BrowserWindow } from 'electron'

import { keyConflictAt, validModel } from '../../src/mexerica/connect-ai/checks.ts'
import { modelLimit, officialOpenAiChat } from '../../shared/mexerica/model-limits.ts'
import { showAppDialog } from '../app-dialog.ts'
import { authSession } from '../auth-session.ts'
import { t } from '../main/i18n.ts'
import { isClaudeCodeSignIn } from '../main/mexerica/claude-credential.ts'
import { PROVIDER_KEY_PATTERN } from '../main/mexerica/compatible-connection.ts'
import { compatibleBaseUrl } from '../main/mexerica/compatible-provider-bridge.ts'
import { containsProviderKey } from '../main/mexerica/compatible-provider-response.ts'
import { providerChecks } from '../main/mexerica/engine/provider-checks.ts'
import { proveTool } from '../main/mexerica/engine/tool-proof.ts'

import type { CheckInput, CheckResult } from '../../src/mexerica/connect-ai/checks.ts'
import type { IpcMainInvokeEvent } from 'electron'

export { keyConflictAt }

type CompatibleCheck = Extract<CheckInput, { apiKey: string }>

/**
 * OpenAI refuses a completion with 401/403 both for a wrong key and for a real key without the
 * permission to use the model. A free GET tells them apart: a key it proves (accepted, or limited
 * by "missing scopes") is kept and the tools are reported as blocked by its permissions.
 */
async function keyLimitedForTools(
  input: Omit<CompatibleCheck, 'action'>,
  signal: AbortSignal,
): Promise<CheckResult['status']> {
  const { status } = await providerChecks('key', input, signal)

  if (status === 'ok' || status === 'restricted') return 'restricted'

  return status === 'unverified' ? 'key' : status
}

const pending = new WeakSet<Electron.WebContents>()
const cancelled: CheckResult = { status: 'cancelled' }

type NativeInput = { teamId: string; chatId: string; instanceId: string; model: string }
export type NativeTest = (
  input: NativeInput & {
    signal: AbortSignal
    check: () => void
    confirm: (model: string, host: string) => Promise<boolean>
  },
) => Promise<CheckResult['status']>

function nativeInput(value: Record<string, unknown>): NativeInput | undefined {
  const { teamId, chatId, instanceId, model } = value
  const id = (part: unknown): part is string =>
    typeof part === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(part)

  if (id(teamId) && id(chatId) && id(instanceId) && validModel(model))
    return { teamId, chatId, instanceId, model }
}

function parse(value: unknown): CompatibleCheck | undefined {
  if (!value || typeof value !== 'object') return
  const { action, protocol, baseUrl, apiKey, model } = value as Record<string, unknown>

  if (
    (protocol !== 'openai-chat' && protocol !== 'anthropic-messages') ||
    typeof baseUrl !== 'string' ||
    baseUrl.length > 2048 ||
    typeof apiKey !== 'string' ||
    !PROVIDER_KEY_PATTERN.test(apiKey)
  )
    return
  const address = compatibleBaseUrl(baseUrl)

  if (containsProviderKey(address, apiKey)) return
  const connection = { protocol, apiKey, baseUrl: address } as const

  if (action === 'key' || action === 'list') return { ...connection, action }
  if (action === 'tools' && validModel(model) && !containsProviderKey(model, apiKey))
    return { ...connection, action, model }
}

/** Only this window can confirm a single, fully specified provider request. */
export async function modelCheck(
  event: IpcMainInvokeEvent,
  value: unknown,
  nativeTest?: NativeTest,
): Promise<CheckResult> {
  const { sender, senderFrame } = event
  const { userId, token, signal } = authSession.context()

  if (!userId || !token || !senderFrame || pending.has(sender)) return cancelled
  const window = BrowserWindow.fromWebContents(sender)
  const current = () =>
    !signal.aborted &&
    !sender.isDestroyed() &&
    senderFrame === sender.mainFrame &&
    senderFrame.url.split(/[?#]/u)[0] === 'app://./index.html'

  if (!window || !current()) return cancelled
  const closed = new AbortController()
  const abort = () => closed.abort()
  const native =
    value &&
    typeof value === 'object' &&
    (value as Record<string, unknown>).action === 'native-tools'

  pending.add(sender)
  sender.once('destroyed', abort)
  try {
    const lifetime = AbortSignal.any([signal, closed.signal])

    if (native) {
      const input = nativeInput(value as Record<string, unknown>)

      if (!input || !nativeTest) return { status: 'route' }
      const check = () => {
        lifetime.throwIfAborted()
        if (!current()) throw new Error('Test cancelled')
      }
      const status = await nativeTest({
        ...input,
        signal: lifetime,
        check,
        confirm: (model, host) => {
          check()

          return showAppDialog(
            window,
            {
              title: t('Connect your AI'),
              message: t('Test tool use?'),
              detail: t(
                'This sends one short test to {model} at {host}. The provider may charge for it. No chat messages or files are sent.',
                { model, host },
              ),
              confirmLabel: t('Run test'),
              cancelLabel: t('Cancel'),
            },
            lifetime,
          )
        },
      })

      return current() ? { status } : cancelled
    }
    const input = parse(value)

    if (!input) return { status: 'api' }
    if (isClaudeCodeSignIn(input.apiKey) || keyConflictAt(input.baseUrl, input.apiKey))
      return { status: 'key' }
    if (input.action !== 'tools') {
      const result = await providerChecks(input.action, input, lifetime)

      return current() ? result : cancelled
    }
    const limit = modelLimit(input, input.model)

    if (limit === 'retired') return { status: 'retired' }
    if (limit === 'tools-elsewhere') return { status: 'route' }
    const confirmed = await showAppDialog(window, {
      title: t('Connect your AI'),
      message: t('Test tool use?'),
      detail: t(
        'This sends one short test to {model} at {host}. The provider may charge for it. No chat messages or files are sent.',
        { model: input.model, host: new URL(input.baseUrl).host },
      ),
      confirmLabel: t('Run test'),
      cancelLabel: t('Cancel'),
    })

    if (!confirmed || !current()) return cancelled
    let status: CheckResult['status'] = await proveTool(input, lifetime)

    if (status === 'key' && officialOpenAiChat(input) && current())
      status = await keyLimitedForTools(input, lifetime)

    return current() ? { status } : cancelled
  } catch {
    return native && !current() ? cancelled : { status: 'api' }
  } finally {
    pending.delete(sender)
    sender.removeListener('destroyed', abort)
  }
}
