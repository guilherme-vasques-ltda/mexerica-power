import { BrowserWindow } from 'electron'

import { showAppDialog } from '../app-dialog.ts'
import { authSession } from '../auth-session.ts'
import { t } from '../main/i18n.ts'

import type { NativeProviderSource } from '../main/mexerica/engine/native-provider-selection.ts'

const labels = {
  channel_read: () => t('Read conversation'),
  channel_post: () => t('Send message'),
  request_user_decision: () => t('Ask the owner'),
  update_self: () => t('Bot instructions|chat settings'),
  send_bot_topic_note: () => t('Send message'),
  cancel_bot_topic_question: () => t('Cancel request'),
  answer_bot_topic_question: () => t('Answer question'),
}

function readable(text: string) {
  for (const character of text) {
    const code = character.charCodeAt(0)

    if (
      code < 9 ||
      (code > 13 && code < 32) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    )
      return false
  }

  return true
}

function actionDetail(name: keyof typeof labels, args: unknown) {
  if (!args || typeof args !== 'object') return
  const values = args as Record<string, unknown>
  const options: unknown = values.options
  let content: unknown[]

  switch (name) {
    case 'channel_read':
    case 'cancel_bot_topic_question':
      content = []
      break
    case 'channel_post':
    case 'send_bot_topic_note':
    case 'answer_bot_topic_question':
      content = [values.text]
      break
    case 'update_self':
      content = [values.instructions]
      break
    case 'request_user_decision':
      content = [
        values.title ?? values.question,
        values.body,
        ...(Array.isArray(options) ? (options as unknown[]) : []),
      ]
      break
  }

  if (!content.every((item) => typeof item === 'string' && readable(item))) return

  return content.join('\n\n')
}

export const approveNativeTool: NonNullable<NativeProviderSource['approval']> = async (
  context,
  call,
  signal,
) => {
  const name = call.name as keyof typeof labels
  const account = authSession.context()
  const live = () =>
    !account.signal.aborted &&
    account.userId === context.owner &&
    account.api === context.server &&
    !signal?.aborted

  if (!live() || !Object.hasOwn(labels, name)) return
  const parent = BrowserWindow.getAllWindows().find(
    (window) =>
      !window.isDestroyed() &&
      window.isVisible() &&
      window.webContents.getURL().split(/[?#]/u)[0] === 'app://./index.html',
  )
  const detail = actionDetail(name, call.arguments)
  const allowed =
    parent &&
    detail !== undefined &&
    (await showAppDialog(
      parent,
      {
        title: t('Review'),
        message: labels[name](),
        detail,
        confirmLabel: t('Allow'),
        cancelLabel: t('Deny'),
      },
      signal ? AbortSignal.any([account.signal, signal]) : account.signal,
    ))

  if (live())
    return { version: call.version, name, key: call.key, decision: allowed ? 'granted' : 'refused' }
}
