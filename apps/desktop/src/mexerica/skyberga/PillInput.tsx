import { ArrowUp } from 'lucide-react'

import { InputGroupInput } from '../../components/ui/input-group'

import { sky } from './copy.ts'

import type { KeyboardEvent, Ref } from 'react'

export type PillInputProps = {
  draft: string
  onDraftChange: (draft: string) => void
  onSend: (text: string) => void
  /** Esc: hands the keyboard back to the app underneath. */
  onLeave: () => void
  inputRef?: Ref<HTMLInputElement>
}

/** Enter here sends the message and nothing else: it never answers an approval. */
export function PillInput({ draft, onDraftChange, onSend, onLeave, inputRef }: PillInputProps) {
  const text = draft.trim()

  function send() {
    if (!text) return
    onSend(text)
    onDraftChange('')
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') onLeave()
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    // A held Enter sends once.
    if (!event.repeat) send()
  }

  return (
    <>
      <InputGroupInput
        ref={inputRef}
        type="text"
        dir="auto"
        value={draft}
        aria-label={sky('Message to Skyberga')}
        placeholder={sky('Ask or tell Skyberga what to do')}
        onChange={(event) => onDraftChange(event.target.value)}
        onKeyDown={onKeyDown}
        className="h-[34px] w-[263px] min-w-0 flex-initial text-[13px] text-main placeholder:text-tertiary"
      />
      <button
        type="button"
        aria-label={sky('Send')}
        title={sky('Send')}
        disabled={!text}
        onClick={send}
        className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-action-primary text-inverse outline-none transition-transform focus-visible:ring-2 focus-visible:ring-line-focus active:scale-[0.97] disabled:cursor-default disabled:bg-surface-sunken disabled:text-tertiary motion-reduce:transition-none"
      >
        <ArrowUp aria-hidden size={16} />
      </button>
    </>
  )
}
