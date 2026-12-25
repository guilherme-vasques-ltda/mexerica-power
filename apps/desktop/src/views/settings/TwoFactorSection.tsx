// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

const card = 'rounded-lg border border-line-control/70 bg-surface px-4 py-3.5'

export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <div className={card}>
      <p className="text-[13.5px] font-medium text-main">{t('Save your recovery codes')}</p>
      <p className="mt-1 text-[12.5px] leading-relaxed text-tertiary">
        {t('If you lose your authenticator, each code signs you in once. They are shown only now.')}
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-[13px] text-main">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="mt-4 flex gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => {
            void navigator.clipboard
              .writeText(codes.join('\n'))
              .then(() => toast.success(t('Recovery codes copied')))
          }}
        >
          {t('Copy codes')}
        </Button>
        <Button type="button" size="sm" onClick={onDone}>
          {t('I saved them')}
        </Button>
      </div>
    </div>
  )
}
