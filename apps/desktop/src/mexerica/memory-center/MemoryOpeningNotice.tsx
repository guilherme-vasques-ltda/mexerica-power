// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isNotFound } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { useMemoryOpening } from './useMemoryOpening'

export function MemoryOpeningNotice({
  opening: { error, retry, close },
}: {
  opening: ReturnType<typeof useMemoryOpening>
}) {
  if (!error) return null
  const gone = isNotFound(error)

  return (
    <div
      role="status"
      className="flex flex-shrink-0 flex-wrap items-center gap-2 px-6 py-3 text-[13px] text-secondary"
    >
      <span>
        {gone
          ? t('This memory was removed or you no longer have access to it.')
          : t('Could not open this memory.')}
      </span>
      {!gone && (
        <Button size="xs" variant="secondary" onClick={retry}>
          {t('Retry')}
        </Button>
      )}
      <Button size="xs" variant="ghost" onClick={close}>
        {t('Close')}
      </Button>
    </div>
  )
}
