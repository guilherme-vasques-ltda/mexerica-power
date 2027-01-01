// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMemo } from 'react'

import { t } from '../../i18n'
import { useFrameRestarts } from '../svg-frame/frameRestarts'

import { MAIL_FRAME_NAME, MAIL_FRAME_SANDBOX, mailSrcDoc } from './message-frame'

/** An email's HTML, drawn and never run: see message-frame. */
export function MessageFrame({ html, images }: { html: string; images: boolean }) {
  const srcDoc = useMemo(() => mailSrcDoc(html, images), [html, images])
  const restarts = useFrameRestarts()

  return (
    <iframe
      data-public-media=""
      // A new frame for new content, so the policy that applies is always the one in it.
      key={`${String(restarts)}${srcDoc}`}
      name={MAIL_FRAME_NAME}
      title={t('Message content')}
      srcDoc={srcDoc}
      sandbox={MAIL_FRAME_SANDBOX}
      referrerPolicy="no-referrer"
      className="block h-full min-h-60 w-full rounded-xl border border-line-control bg-white [color-scheme:light]"
    />
  )
}
