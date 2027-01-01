import { t } from '../../i18n'

export function SelectionRefused({ isPrivate }: { isPrivate?: boolean }) {
  return (
    <p role="alert">
      {isPrivate
        ? t('This conversation is private. Share it with the team to save excerpts to the Wiki.')
        : t('Selection unavailable. Select the original again.')}
    </p>
  )
}
