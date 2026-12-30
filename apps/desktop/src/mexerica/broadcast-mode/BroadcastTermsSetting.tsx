import { useId, useState } from 'react'

import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import {
  MAX_BROADCAST_TERMS,
  MAX_BROADCAST_TERMS_DRAFT,
  MAX_BROADCAST_TERM_LENGTH,
} from './broadcastTerms'
import { saveBroadcastTerms, useBroadcastTerms } from './broadcastTermsStore'

const labelClass = 'text-[13px] font-medium text-main'

function termsLimit() {
  return t('Use up to {count} terms with {length} characters each.', {
    count: MAX_BROADCAST_TERMS,
    length: MAX_BROADCAST_TERM_LENGTH,
  })
}

export function BroadcastTermsSetting({ enabled }: { enabled: boolean }) {
  const { key, terms } = useBroadcastTerms()

  if (!key) return null
  if (enabled) {
    return (
      <div>
        <p className={labelClass}>{t('Custom terms to hide')}</p>
        <p className="mt-1 text-xs text-tertiary">
          {t('Turn off broadcast mode to view or edit your list.')}
        </p>
      </div>
    )
  }

  return <TermsEditor key={key} storageKey={key} saved={terms.join('\n')} />
}

function TermsEditor({ storageKey, saved }: { storageKey: string; saved: string }) {
  const field = useId()
  const hint = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? saved

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        const result = saveBroadcastTerms(storageKey, text)

        if (result === 'saved') {
          setDraft(null)
          toast.success(t('Saved'))
        } else {
          toast.error(
            t('Could not save privacy settings'),
            result === 'invalid' ? termsLimit() : undefined,
          )
        }
      }}
    >
      <div>
        <label htmlFor={field} className={labelClass}>
          {t('Custom terms to hide')}
        </label>
        <p id={hint} className="mt-1 text-xs text-tertiary">
          {t('Enter one name or term per line. The list stays on this computer.')} {termsLimit()}
        </p>
      </div>
      <InputGroup className="w-full rounded-md border border-line-control bg-surface">
        <InputGroupInput
          render={<textarea rows={4} />}
          id={field}
          aria-describedby={hint}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          dir="auto"
          className="block w-full resize-y px-3 py-2 text-[13px] text-main"
          value={text}
          onChange={(event) => {
            const next = event.target.value

            if (next.length <= MAX_BROADCAST_TERMS_DRAFT) setDraft(next)
            else toast.error(t('Could not save privacy settings'), termsLimit())
          }}
        />
      </InputGroup>
      <Button variant="secondary" size="sm" type="submit" disabled={text === saved}>
        {t('Save changes')}
      </Button>
    </form>
  )
}
