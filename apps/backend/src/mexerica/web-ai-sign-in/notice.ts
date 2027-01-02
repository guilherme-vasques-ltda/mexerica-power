// The e-mail that says an AI was connected on a computer from a browser.
import { ObjectId } from 'mongodb'

import { agentSignIn } from '@/lib/agent/devices/agent-sign-ins'
import { deviceOwner } from '@/lib/agent/devices/box-access'
import { teamGrant } from '@/lib/agent/devices/device-grants'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentDevices } from '@/lib/agent/devices/store'
import { runtimeLabel } from '@/lib/claude-code-preview/runtime-provider'
import { escapeHtml, isEmailConfigured, sendEmail } from '@/lib/email'
import { users } from '@/lib/identity/shared'
import { logError } from '@/lib/observability'
import { BRAND_NAME } from '@/mexerica/brand'
import { normalizeLanguage } from '@/mexerica/error-copy'
import { fillTemplate } from '@/mexerica/push-copy'

import emailCopy from './email-copy.json'

import type { SupportedLanguage } from '@/mexerica/error-copy'

type Connected = { ai: string; computer: string; at: Date }

const COPY = emailCopy as Record<
  SupportedLanguage,
  Record<'subject' | 'line' | 'undo' | 'notYou', string>
>

export function buildConnectedEmail({ ai, computer, at }: Connected, saved: string | null) {
  const language = normalizeLanguage(saved) ?? 'en'
  const copy = COPY[language]
  const when = new Intl.DateTimeFormat(language, {
    dateStyle: 'long',
    timeStyle: 'long',
    timeZone: 'UTC',
  }).format(at)
  const vars = { brand: BRAND_NAME, ai, computer, when }
  const subject = fillTemplate(copy.subject, vars)
  const lines = [copy.line, copy.undo, copy.notYou].map((line) => fillTemplate(line, vars))

  const paragraphs = lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('')

  return {
    subject,
    text: lines.join('\n\n'),
    html: `<div dir="auto" lang="${language}">${paragraphs}</div>`,
  }
}

/**
 * Reads who to tell before the sign-in replaces what was there: those who manage the computer,
 * and whoever the AI was connected as. What it returns sends the e-mail, best effort.
 */
export async function connectedNotice(
  teamId: string,
  runtimeId: string,
): Promise<(at: Date) => Promise<void>> {
  const ref = parseLocalRuntimeId(runtimeId)
  const device =
    ref && (await agentDevices().findOne({ userId: ref.userId, deviceId: ref.deviceId }))

  if (!device) return () => Promise.resolve()
  const before = agentSignIn(device, ref)
  const people = new Set([
    deviceOwner(device),
    ...(teamGrant(device, teamId)?.managerIds ?? []),
    ...(before && !before.endedAt ? [before.userId] : []),
  ])
  const connected = { ai: runtimeLabel(ref.provider), computer: device.label }

  return async (at) => {
    if (!isEmailConfigured()) return
    const ids = [...people].filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id))

    try {
      const accounts = await users()
        .find(
          { _id: { $in: ids }, deletedAt: { $exists: false } },
          { projection: { email: 1, language: 1 } },
        )
        .toArray()
      const sent = await Promise.allSettled(
        accounts.map(({ email, language }) =>
          sendEmail({ to: email, ...buildConnectedEmail({ ...connected, at }, language ?? null) }),
        ),
      )
      const failed = sent.find((result) => result.status === 'rejected')

      if (failed) throw failed.reason
    } catch (error) {
      logError('backend.web_ai_sign_in.notice_failed', error)
    }
  }
}
