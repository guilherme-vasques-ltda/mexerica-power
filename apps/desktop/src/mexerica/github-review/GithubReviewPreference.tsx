// Copyright Guilherme Vasques Ltda. See NOTICE.
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { githubReviewEnabled } from './preference'

export function GithubReviewPreference() {
  const enabled = githubReviewEnabled.use()
  const label = t('Show pull request review summaries')

  return (
    <div className="mt-3 flex items-center justify-between gap-4">
      <span className="text-[13px] text-main">{label}</span>
      <Switch label={label} checked={enabled} onChange={githubReviewEnabled.set} />
    </div>
  )
}
