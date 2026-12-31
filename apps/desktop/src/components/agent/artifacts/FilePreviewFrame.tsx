// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'
import { useMemo } from 'react'

import { t } from '../../../i18n'
import { PrivateMedia } from '../../../mexerica/broadcast-mode/PrivateMedia'
import { usePreviewWatch } from '../../../mexerica/svg-frame/usePreviewWatch'

import { FILE_PREVIEW_SANDBOX, filePreviewSrcDoc } from './filePreviewSandbox'

/** An HTML file, drawn but never run: see filePreviewSandbox. Pages are drawn on white. */
export function FilePreviewFrame({
  html,
  title,
  className,
  onStuck,
}: {
  html: string
  title: string
  className?: string
  /** It took too long to draw and was closed: the caller may show something else. */
  onStuck?: () => void
}) {
  const srcDoc = useMemo(() => filePreviewSrcDoc(html), [html])
  const { name, stuck } = usePreviewWatch(srcDoc, onStuck)

  if (stuck)
    return (
      <p role="status" className="p-3 text-[12.5px] text-tertiary">
        {t('Preview unavailable')}
      </p>
    )

  return (
    <PrivateMedia kind="preview" itemKey={html} className={clsx('block', className)}>
      <iframe
        key={name}
        name={name}
        title={title}
        srcDoc={srcDoc}
        sandbox={FILE_PREVIEW_SANDBOX}
        referrerPolicy="no-referrer"
        className={clsx('block border-0 bg-white [color-scheme:light]', className)}
      />
    </PrivateMedia>
  )
}
