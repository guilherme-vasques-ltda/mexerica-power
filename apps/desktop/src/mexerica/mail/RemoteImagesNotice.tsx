import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { OUTSIDE_IMAGES } from '../outside-images/where'

/** What to do about an email's pictures from other sites: show them, or see them in the Desktop. */
export function RemoteImagesNotice({ onShow }: { onShow: () => void }) {
  const here = OUTSIDE_IMAGES === 'here'

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg bg-surface-muted px-3 py-2">
      <p className="min-w-0 flex-1 text-[12.5px] text-secondary">
        {here
          ? t('Remote images are hidden to protect your privacy.')
          : t(
              'To protect your privacy, images from other sites do not appear in the browser. To see them, open this email in the Desktop app.',
            )}
      </p>
      {here && (
        <Button size="xs" variant="secondary" onClick={onShow}>
          {t('Show images')}
        </Button>
      )}
    </div>
  )
}
