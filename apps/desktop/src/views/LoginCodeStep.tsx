// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CodeInput } from '../components/CodeInput'
import { Button } from '../components/ui/button'
import { useTextSwap } from '../hooks/useTextSwap'
import { t } from '../i18n'
import { CODE_LENGTH } from '../lib/codeEntry'

import type { RefObject } from 'react'

export function LoginCodeStep({
  email,
  code,
  busy,
  codeRef,
  onEnterCode,
  onVerify,
  onResend,
  onBack,
}: {
  email: string
  code: string
  busy: 'send' | 'verify' | null
  codeRef: RefObject<HTMLInputElement | null>
  onEnterCode: (next: string) => void
  onVerify: () => void
  onResend: () => void
  /** Absent when the address is not the person's to choose. */
  onBack?: () => void
}) {
  const { ref: verifyLabelRef, text: verifyLabelText } = useTextSwap<HTMLSpanElement>(
    busy === 'verify' ? t('Verifying…') : t('Verify code'),
  )
  const { ref: resendLabelRef, text: resendLabelText } = useTextSwap<HTMLSpanElement>(
    busy === 'send' ? t('Sending…') : t('Resend code'),
  )
  const [codeBefore, codeAfter] = t('Enter the 6-digit code sent to {email}').split('{email}')

  return (
    <form
      className="flex w-full flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault()
        onVerify()
      }}
    >
      <p className="text-[13.5px] leading-relaxed text-secondary">
        {codeBefore}
        <span className="font-medium text-main">{email.trim()}</span>
        {codeAfter}
      </p>
      <CodeInput value={code} inputRef={codeRef} onChange={onEnterCode} />
      <Button
        type="submit"
        size="lg"
        disabled={code.length !== CODE_LENGTH || busy !== null}
        className="w-full titlebar-no-drag"
      >
        <span ref={verifyLabelRef} className="t-text-swap">
          {verifyLabelText}
        </span>
      </Button>
      <div className="mt-1 flex items-center justify-between">
        {onBack && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy === 'verify'}
            onClick={onBack}
            className="titlebar-no-drag"
          >
            {t('Use a different email')}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy !== null}
          onClick={onResend}
          className="titlebar-no-drag"
        >
          <span ref={resendLabelRef} className="t-text-swap">
            {resendLabelText}
          </span>
        </Button>
      </div>
    </form>
  )
}
