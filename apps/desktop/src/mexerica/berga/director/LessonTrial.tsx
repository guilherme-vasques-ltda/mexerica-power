import { useState } from 'react'
import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'
import { lessonTrial } from './lesson-cue'

function Examples({ words, meaning }: { words: string; meaning: string }) {
  const [corrected, changeCorrected] = useState('')
  const [approved, changeApproved] = useState('')
  const result = lessonTrial(words, corrected, approved)

  return (
    <div className="space-y-2 py-2 text-secondary">
      <p>
        {t('Only use examples you may read in this scope. This checks the exact words locally.')}
      </p>
      <label className="block">
        {t('Example that needed correction')}
        <textarea
          maxLength={1500}
          className={fieldClass}
          value={corrected}
          onChange={(e) => changeCorrected(e.target.value)}
        />
      </label>
      <label className="block">
        {t('Approved example to leave alone')}
        <textarea
          maxLength={1500}
          className={fieldClass}
          value={approved}
          onChange={(e) => changeApproved(e.target.value)}
        />
      </label>
      <p
        role="status"
        className={result === 'false-alarm' ? 'font-medium text-status-warning' : 'text-primary'}
      >
        {result === 'match'
          ? t('Verified')
          : result === 'false-alarm'
            ? t('False alarm')
            : t('Not verified')}
        {result !== 'inconclusive' && (
          <>
            {' '}
            · {words} → {meaning}
          </>
        )}
      </p>
    </div>
  )
}

export function LessonTrial(props: { words: string; meaning: string }) {
  const [open, setOpen] = useState(false)

  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="text-start text-xs">
      <summary className="cursor-pointer text-secondary">
        {t('Try these words on two examples')}
      </summary>
      {open && <Examples {...props} />}
    </details>
  )
}
