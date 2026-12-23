import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { forgetAllPhrases, forgetPhrase, setPhrasesOn, usePhrases } from './store'

/** Appearance group: finishing what is typed with the person's own phrases, on this computer. */
export function PhrasePreference() {
  const account = useCurrentUser()?.id
  const { on, known } = usePhrases(account)
  const description = t('Finish what I type with phrases I have sent before.')

  if (!account) return null

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">{t('My phrases')}</legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={on} onChange={(next) => setPhrasesOn(account, next)} />
      </div>
      <p className="mt-1 text-[12px] text-tertiary">
        {t(
          'A phrase you send twice is kept on this computer only. No AI is used and nothing is sent. Press Tab to accept it. Passwords and codes are left out.',
        )}
      </p>
      {known.length > 0 && (
        <>
          <ul className="mt-2 max-h-48 overflow-auto rounded-lg border border-line scrollbar-thin">
            {known.toReversed().map(({ text }) => (
              <li key={text} className="flex items-center justify-between gap-3 px-3 py-1">
                <span className="min-w-0 truncate text-[12.5px] text-main" title={text}>
                  {text}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t('Forget the phrase: {phrase}', { phrase: text })}
                  onClick={() => forgetPhrase(account, text)}
                >
                  {t('Forget')}
                </Button>
              </li>
            ))}
          </ul>
          <Button
            className="mt-2"
            variant="secondary"
            size="sm"
            onClick={() => forgetAllPhrases(account)}
          >
            {t('Delete learned phrases')}
          </Button>
        </>
      )}
    </fieldset>
  )
}
