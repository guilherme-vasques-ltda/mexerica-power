// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { MAIL_LIMITS } from '../../../shared/mexerica/mail-contract'
import { mailError } from './errors'
import { mailKeys } from './queries'

import type { MailScope } from './client'
import type { SendOutcome } from './draft-fields'
import type { DraftSession } from './draft-session'

const refreshMail = (scope: MailScope) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: mailKeys.lists(scope) }),
    queryClient.invalidateQueries({ queryKey: mailKeys.drafts(scope) }),
  ])

function report(outcome: SendOutcome) {
  if (outcome.state === 'invalid')
    toast.error(t('Check the recipients'), t('One of the addresses is not valid.'))
  if (outcome.state === 'empty') toast.error(t('Add a recipient'))
  if (outcome.state === 'tooMany')
    toast.error(
      t('Too many recipients'),
      t('Use up to {count} addresses.', { count: MAIL_LIMITS.recipients }),
    )
  if (outcome.state !== 'sent') return
  toast.success(t('Email sent'))
  // Addresses stay out of error toasts, which are reported.
  if (outcome.rejected.length)
    toast.info(t('Some recipients were refused'), outcome.rejected.join(', '))
  if (!outcome.savedToSent) toast.info(t('A copy could not be saved in your Sent folder'))
}

/** What the composer's buttons do, each with its failure said in words. */
export function composerActions(scope: MailScope, session: DraftSession, onClose: () => void) {
  const attempt = async (title: string, job: () => Promise<unknown>) => {
    try {
      await job()
    } catch (error) {
      mailError(title, error)
      if (session.snapshot().done) onClose()
    }
  }

  return {
    send: () =>
      attempt(t("Couldn't send the email"), async () => {
        const outcome = await session.send()

        report(outcome)
        if (outcome.state === 'ignored') return
        await refreshMail(scope)
        const gone = session.snapshot().done

        if (outcome.state === 'unknown' && gone)
          toast.error(
            t("We couldn't confirm the send"),
            t('It may have been sent. Check your Sent folder.'),
          )
        if (gone) onClose()
      }),
    attach: (files: File[]) =>
      attempt(t("Couldn't attach the file"), async () => {
        for (const file of files) await session.attach(file)
      }),
    copyFiles: () => attempt(t("Couldn't copy the files"), () => session.prepare()),
    detach: (attachmentId: string) =>
      attempt(t("Couldn't remove the file"), () => session.detach(attachmentId)),
    reopen: () => attempt(t("Couldn't reopen the draft"), () => session.reopen()),
    refresh: () =>
      attempt(t("Couldn't refresh the draft"), async () => {
        await session.refresh()
        if (!session.snapshot().done) return
        await refreshMail(scope)
        toast.info(t('It may have been sent. Check your Sent folder.'))
        onClose()
      }),
    discard: () =>
      attempt(t("Couldn't discard the draft"), async () => {
        await session.discard()
        onClose()
      }),
  }
}
