// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { AREAS } from '../areas/catalog'
import { setAreaHidden, useHiddenAreas } from '../areas/visibility'

import { PluginGroup, PluginMark, PluginTile } from './PluginTile'

/** The app's own areas: each one turned on or off for this person. Off only hides it; its data stays. */
export function AreaTiles({
  userId,
  onOpenInstalled,
}: {
  userId: string
  /** Set in the whole catalog: each area is only marked, and leads to where its switch is. */
  onOpenInstalled?: () => void
}) {
  const hidden = useHiddenAreas(userId)

  return (
    <PluginGroup title={t('App areas')}>
      {AREAS.map(({ key, label, hint, icon: Icon }) => (
        <PluginTile
          key={key}
          logo={
            <span className="plugin-logo" data-kind="area" aria-hidden="true">
              <Icon size={20} />
            </span>
          }
          name={label()}
          description={hint()}
          meta={t('Comes with the app')}
          off={hidden.has(key)}
          action={
            onOpenInstalled ? (
              <PluginMark label={t('Installed')} onClick={onOpenInstalled} />
            ) : (
              <Switch
                label={label()}
                checked={!hidden.has(key)}
                onChange={(on) => void setAreaHidden(userId, key, !on)}
              />
            )
          }
          {...(onOpenInstalled ? { onOpen: onOpenInstalled } : {})}
        />
      ))}
    </PluginGroup>
  )
}
