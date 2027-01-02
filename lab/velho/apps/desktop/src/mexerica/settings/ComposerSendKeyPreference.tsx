import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { KeysSentence } from '../composer-send/KeysSentence'
import { MOD_ENTER } from '../composer-send/mode'
import { setComposerSendKeyMode, useComposerSendKeyMode } from '../composer-send/preference'

/** Physical keyboard switch: Enter breaks the line and Ctrl/⌘+Enter sends, on this device. */
export function ComposerSendKeyPreference() {
  const newline = useComposerSendKeyMode() === 'enter-for-newline'
  const label = t('Enter starts a new line')

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">{label}</legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">
          <KeysSentence
            combo={MOD_ENTER}
            text={t(
              'Send with {keys}. During a reply, the message waits its turn; Send now stays in the send menu.',
            )}
          />
        </span>
        <Switch
          label={label}
          checked={newline}
          onChange={(on) => setComposerSendKeyMode(on ? 'enter-for-newline' : 'enter-to-send')}
        />
      </div>
    </fieldset>
  )
}
