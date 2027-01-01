// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { LoaderCircle, X } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { sky } from './copy.ts'
import { StepResultNotice } from './StepResultNotice'

import type { PanelReply } from './desktop-bridge.ts'
import type { useHudResult } from './useStepResult.ts'
import type { ReactNode } from 'react'

/** What Skyberga answers to what was asked in the panel. It is said here and in no chat. */
export function HudReply({
  reply,
  onClose,
  sendingCrop,
  action,
}: {
  reply: PanelReply
  onClose: () => void
  sendingCrop?: boolean
  /** What can be done with a request that ended. */
  action?: ReactNode
}) {
  const { status, text, waiting } = reply
  const said = useRef<HTMLParagraphElement>(null)

  // While it is being written, the newest words stay in view.
  useEffect(() => {
    const box = said.current

    if (box && status === 'working') box.scrollTop = box.scrollHeight
  }, [text, status])
  if (status === 'done' && !text) return null

  return (
    <section
      data-skyberga-reply={status}
      className="flex w-full max-w-[444px] items-start gap-2 rounded-xl bg-surface p-3 text-[13px] leading-[19px] text-main"
    >
      <div role="status" className="min-w-0 flex-1">
        {text && (
          <p
            ref={said}
            dir="auto"
            className="max-h-60 select-text overflow-y-auto whitespace-pre-wrap break-words"
          >
            {text}
          </p>
        )}
        {status === 'working' && !text && (
          <p className="flex items-center gap-1.5 text-secondary">
            <LoaderCircle
              aria-hidden
              size={14}
              className="shrink-0 animate-spin motion-reduce:animate-none"
            />
            {sky(sendingCrop ? 'Sending the crop' : 'Thinking')}
          </p>
        )}
        {status === 'failed' && (
          <p className="text-status-warning">
            {sky('I could not finish this request. Check the result before you ask again.')}
          </p>
        )}
        {waiting > 0 && (
          <p className="mt-1 text-[12px] text-secondary">
            {sky('Your next request starts when this one ends.')}
          </p>
        )}
        {status === 'done' && action && (
          <div className="-me-[26px] mt-3 flex justify-end">{action}</div>
        )}
      </div>
      {status !== 'working' && (
        <button
          type="button"
          aria-label={sky('Close')}
          onClick={onClose}
          className="shrink-0 rounded-md p-0.5 text-secondary hover:text-main"
        >
          <X aria-hidden size={14} />
        </button>
      )}
    </section>
  )
}

const ON_ITS_WAY = { id: 'crop', status: 'working', text: '', waiting: 0 } as const

export function HudReplyArea({
  sending,
  reply,
  result,
}: {
  sending: boolean
  reply?: ReactNode
  result: ReturnType<typeof useHudResult>
}) {
  if (sending) return <HudReply reply={ON_ITS_WAY} onClose={() => {}} sendingCrop />

  return (
    <>
      {reply}
      {result.notice && (
        <div className="w-full max-w-[444px]">
          <StepResultNotice result={result.notice} panel={{ onClose: result.dismiss }} />
        </div>
      )}
    </>
  )
}
