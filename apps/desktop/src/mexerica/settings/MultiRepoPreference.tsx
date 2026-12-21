import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import {
  setMultiRepoEnabled,
  useMultiRepoEnabled,
} from '../project-workspaces/multi-repo-preference'

/** Isolated copies group: whether a new copy can include several repositories. */
export function MultiRepoPreference() {
  const shown = useMultiRepoEnabled()
  const description = t(
    'Lets a new isolated copy include several repositories when the project folder has more than one.',
  )

  return (
    <div className="mt-3 flex items-center justify-between gap-4">
      <span className="text-[13px] text-main">{description}</span>
      <Switch label={description} checked={shown} onChange={setMultiRepoEnabled} />
    </div>
  )
}
