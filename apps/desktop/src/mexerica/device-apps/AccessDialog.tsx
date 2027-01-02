import { Minus } from 'lucide-react'
import { useId, useState } from 'react'

import { ChatIcon } from '../../components/channels/channelParts'
import { Modal } from '../../components/Modal'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'
import { BERGA_NAME } from '../berga/name'
import { BergaFace } from '../berga/Welcome'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { accessChange, applyAccess } from './access-change'
import { AccessChoice } from './AccessChoice'
import { botTitle } from './app-rows'
import { accessLabel, capabilityText, nameList } from './model'

import type { AccessChange } from './access-change'
import type { AppRow } from './app-rows'
import type { DeviceAppAccess } from './contract'
import type { PickerBot } from './picker'

const names = (bots: readonly PickerBot[]) => nameList(bots.map(botTitle))

/** Who gains, who loses and who stays as they are, by name, before anything is saved. */
function ChangeSummary({ change }: { change: AccessChange }) {
  return (
    <ul className="space-y-1 break-words">
      {change.more.length > 0 && <li>{t('More access: {bots}', { bots: names(change.more) })}</li>}
      {change.less.length > 0 && <li>{t('Less access: {bots}', { bots: names(change.less) })}</li>}
      {change.same.length > 0 && <li>{t('No change: {bots}', { bots: names(change.same) })}</li>}
    </ul>
  )
}

function BotFace({ bot }: { bot: PickerBot }) {
  if (bot.skyberga || (!bot.avatar && bot.title === BERGA_NAME)) return <BergaFace />
  const title = botTitle(bot)

  return (
    <ChatIcon
      size={22}
      title={title}
      faces={[
        {
          id: bot.sessionId,
          name: title,
          agent: {
            ...(bot.avatar && { avatar: bot.avatar }),
            ...(bot.avatarBackground && { avatarBackground: bot.avatarBackground }),
          },
        },
      ]}
    />
  )
}

/** "Who can access": several Bots and one level for one app of one computer, saved together. */
export function AccessDialog({
  row,
  computer,
  bots: eligible,
  save,
  onSaved,
  onClose,
}: {
  row: AppRow
  computer: string
  bots: readonly PickerBot[]
  save: (botId: string, access: DeviceAppAccess) => Promise<unknown>
  /** Reads the saved access again; the dialog waits for it. */
  onSaved: () => Promise<unknown>
  onClose: () => void
}) {
  const noteId = useId()
  const removeOnly = row.levels.length === 1
  const bots = removeOnly ? row.holders.map(({ bot }) => bot) : eligible
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [picked, setPicked] = useState<DeviceAppAccess>('read')
  const [failed, setFailed] = useState<readonly PickerBot[]>([])
  const [confirming, setConfirming] = useState(false)
  const level = row.levels.includes(picked) ? picked : 'none'
  const current = (botId: string) =>
    row.holders.find(({ bot }) => bot.sessionId === botId)?.access ?? 'none'
  const change = accessChange(bots, selected, current, level)
  const changed = [...change.more, ...change.less]
  const all = bots.length > 0 && bots.every(({ sessionId }) => selected.has(sessionId))
  const some = !all && bots.some(({ sessionId }) => selected.has(sessionId))

  const toggle = (botId: string, on: boolean) => {
    const next = new Set(selected)

    if (on) next.add(botId)
    else next.delete(botId)
    setSelected(next)
  }

  async function apply() {
    const left = await applyAccess(changed, (botId) => save(botId, level))

    await onSaved()
    setFailed(left)
    if (left.length === 0) onClose()
    else setSelected(new Set(left.map(({ sessionId }) => sessionId)))
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Who can access {app}', { app: row.label })}
      description={t('On {computer}. It works only in your private chat with each Bot.', {
        computer,
      })}
      width={520}
      footer={
        <ModalFooter
          status={
            changed.length === 0 &&
            (selected.size === 0
              ? t('Choose at least one Bot.')
              : t('No change: {bots}', { bots: names(change.same) }))
          }
        >
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={changed.length === 0}
            onClick={() => setConfirming(true)}
          >
            {t('Review changes')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-4">
        {!removeOnly && (
          <div className="space-y-1.5">
            <AccessChoice
              value={level}
              choices={row.levels.map((value) => ({ value, label: accessLabel(value) }))}
              disabled={false}
              ariaLabel={t('Access')}
              onChange={setPicked}
            />
            <p className="text-[12.5px] leading-snug text-secondary" aria-live="polite">
              {capabilityText(row.app, level)}
            </p>
          </div>
        )}
        <fieldset aria-describedby={noteId}>
          <legend className="sr-only">{t('Bots')}</legend>
          <label className="flex cursor-pointer items-center gap-3 py-2 font-medium text-main">
            <Checkbox
              checked={all}
              indeterminate={some}
              className="data-[indeterminate]:border-action-primary data-[indeterminate]:bg-action-primary"
              onCheckedChange={(on) =>
                setSelected(new Set(on ? bots.map(({ sessionId }) => sessionId) : []))
              }
            >
              {some ? <Minus className="h-3 w-3" strokeWidth={2.4} /> : undefined}
            </Checkbox>
            {removeOnly
              ? t('All Bots with access ({count})', { count: bots.length })
              : t('All my Bots ({count})', { count: bots.length })}
          </label>
          <ul className="divide-y divide-line-control border-y border-line-control">
            {bots.map((bot) => (
              <li key={bot.sessionId}>
                <label className="flex cursor-pointer items-center gap-3 py-2">
                  <Checkbox
                    checked={selected.has(bot.sessionId)}
                    onCheckedChange={(on) => toggle(bot.sessionId, on)}
                  />
                  <span aria-hidden="true" className="shrink-0">
                    <BotFace bot={bot} />
                  </span>
                  <span className="min-w-0 flex-1 text-main">
                    <span className="block truncate">{botTitle(bot)}</span>
                    {bot.skyberga && (
                      <span className="block text-[12px] leading-snug text-tertiary">
                        {t('Only in its own chat, on this Mac')}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-[12px] text-tertiary">
                    {accessLabel(current(bot.sessionId))}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <p id={noteId} className="mt-2 text-[12px] leading-snug text-tertiary">
            {t(
              'Bots you do not check stay as they are. Bots you create later start with no access.',
            )}
          </p>
        </fieldset>
        {failed.length > 0 && (
          <p role="alert" className="break-words text-[12.5px] leading-snug text-error">
            {t('Access did not change for {bots}. Try again.', { bots: names(failed) })}
          </p>
        )}
      </ModalBody>
      <AppAlertDialog
        open={confirming}
        title={
          level === 'none'
            ? t('Remove access to {app} on {computer}?', { app: row.label, computer })
            : t('Set “{access}” in {app} on {computer}?', {
                access: accessLabel(level),
                app: row.label,
                computer,
              })
        }
        description={
          <div className="space-y-2">
            {level !== 'none' && <p>{capabilityText(row.app, level)}</p>}
            <ChangeSummary change={change} />
          </div>
        }
        icon={null}
        destructive={level === 'none'}
        confirmLabel={level === 'none' ? t('Remove access') : t('Apply')}
        onConfirm={apply}
        onClose={() => setConfirming(false)}
      />
    </Modal>
  )
}
