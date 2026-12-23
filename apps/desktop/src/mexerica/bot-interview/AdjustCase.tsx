import { Loader2 } from 'lucide-react'
import { useState } from 'react'

import { INTERVIEW_TEXT_MAX } from '../../../shared/mexerica/bot-interview'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { Field } from '../../views/settings/shared'
import { inputClasses } from '../../views/settings/styles'
import { VersionDiff } from '../text-compare/VersionDiff'

import type { BotInterviewActions } from './useBotInterview'
import type { Interview } from '../../../shared/mexerica/bot-interview'

const spinner = (
  <Loader2 aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
)

/** What to improve, then the new instructions beside the current ones. Nothing changes until saved. */
export function AdjustCase({
  item,
  actions,
  onRunAgain,
  onBack,
}: {
  item: Interview
  actions: BotInterviewActions
  onRunAgain: (item: Interview) => void
  onBack: () => void
}) {
  const [note, setNote] = useState(item.note ?? '')
  const { adjust, accept } = actions
  const proposal = adjust.data
  const changed = proposal !== undefined && proposal.proposed !== proposal.instructions
  const busy = adjust.isPending || accept.isPending
  const write = proposal ? t('Write another version') : t('Write new instructions')

  return (
    <div className="space-y-4">
      <Field label={t('What should be different?')}>
        <textarea
          autoFocus
          rows={3}
          maxLength={INTERVIEW_TEXT_MAX}
          value={note}
          disabled={busy}
          placeholder={t('Example: ask for the order number before answering.')}
          onChange={(event) => setNote(event.target.value)}
          className={`${inputClasses} block h-auto resize-y py-2 leading-5`}
        />
      </Field>
      {proposal && (
        <section aria-label={t('New instructions')} className="space-y-2">
          <h4 className="text-[12.5px] font-medium text-secondary">{t('New instructions')}</h4>
          <VersionDiff
            before={{ title: '', content: proposal.instructions }}
            after={{ title: '', content: proposal.proposed }}
          />
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        {changed && (
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() =>
              accept.mutate(proposal.proposed, {
                onSuccess: () => {
                  onBack()
                  onRunAgain(item)
                },
              })
            }
          >
            {accept.isPending && spinner}
            {t('Save and test again')}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant={changed ? 'secondary' : 'primary'}
          disabled={busy || !note.trim()}
          onClick={() => adjust.mutate({ id: item.id, note: note.trim() })}
        >
          {adjust.isPending && spinner}
          {adjust.isPending ? t('Writing…') : write}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onBack}>
          {t('Back')}
        </Button>
      </div>
      <p className="text-[12px] text-tertiary">
        {t('The Bot’s own AI writes the new text. Nothing changes until you save.')}
      </p>
    </div>
  )
}
