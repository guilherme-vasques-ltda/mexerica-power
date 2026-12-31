// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ArrowUpRight, Copy, RefreshCw } from 'lucide-react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { hasComputer } from '../computer/here'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { copyDesktopAboutVersion, getAboutLinks, openDesktopAboutLink } from './about'
import { useAboutVersion } from './useAboutVersion'

import type { AboutLink, AboutLinkId } from '../../../../../packages/mexerica-about/src/catalog.ts'

function linkLabel(id: AboutLinkId): string {
  switch (id) {
    case 'documentation':
      return t('Documentation')
    case 'website':
      return t('Website')
    case 'terms':
      return t('Terms of service')
    case 'privacy':
      return t('Privacy policy')
    case 'security':
      return t('Security')
    case 'subprocessors':
      return t('Subprocessors')
    case 'license':
      return t('License')
    case 'notices':
      return t('Copyright notices')
    case 'support':
      return t('Contact support')
    case 'artLicense':
      return t('Art license')
    case 'desktopDownload':
      return t('Desktop app for Mac, Windows and Linux')
    case 'iosBeta':
      return t('iPhone and iPad beta')
    case 'chromeStore':
      return t('Chrome extension')
  }
}

const GROUPS = [
  { id: 'help', title: () => t('Help') },
  { id: 'legal', title: () => t('Policies') },
  { id: 'downloads', title: () => t('Downloads') },
] as const

async function openLink(id: AboutLinkId) {
  const result = await openDesktopAboutLink(locale, id, api.appOpenExternal)

  if (result !== 'done') toast.error(t("Couldn't open the link. Try again."))
}

async function copyVersion(version: string) {
  const result = await copyDesktopAboutVersion(version)

  if (result === 'done') toast.success(t('Version copied'))
  else toast.error(t("Couldn't copy. Select the version and copy it by hand."))
}

function VersionRow({ onOpenUpdates }: { onOpenUpdates: () => void }) {
  const state = useAboutVersion()

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
      <div className="min-w-0 flex-1" aria-live="polite">
        <div className="text-[12px] text-tertiary">{t('Version')}</div>
        {state.status === 'ready' ? (
          <div className="select-text text-[14px] font-medium tabular-nums text-primary">
            {state.version}
          </div>
        ) : (
          <div className="text-[13px] text-secondary">
            {state.status === 'loading' ? t('Loading version…') : t('Version unavailable')}
          </div>
        )}
      </div>
      {state.status === 'ready' && (
        <Button size="sm" variant="secondary" onClick={() => void copyVersion(state.version)}>
          <Copy aria-hidden className="h-3.5 w-3.5" />
          {t('Copy version')}
        </Button>
      )}
      {hasComputer() && (
        <Button size="sm" variant="secondary" onClick={onOpenUpdates}>
          <RefreshCw aria-hidden className="h-3.5 w-3.5" />
          {t('Check for updates')}
        </Button>
      )}
    </div>
  )
}

function LinkRow({ link }: { link: AboutLink }) {
  return (
    <li>
      <Button
        variant="ghost"
        size="sm"
        className="h-auto min-h-8 w-full justify-between whitespace-normal py-1.5 text-start text-primary"
        onClick={() => void openLink(link.id)}
      >
        <span className="flex min-w-0 flex-col">
          <span>{linkLabel(link.id)}</span>
          {link.id === 'iosBeta' && (
            <span className="text-[12px] font-normal text-tertiary">
              {t('TestFlight beta with limited spots')}
            </span>
          )}
        </span>
        <ArrowUpRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-tertiary" />
        <span className="sr-only">{t('Opens in your browser')}</span>
      </Button>
    </li>
  )
}

/** Version, help, policies and official downloads; nothing from the account. */
export function AboutDialog({
  open,
  onClose,
  onOpenUpdates,
}: {
  open: boolean
  onClose: () => void
  onOpenUpdates: () => void
}) {
  const links = getAboutLinks(locale)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('About Mexerica')}
      description={t('Version, help, policies and official downloads.')}
      width={480}
      focusFirstControl={false}
      footer={
        <ModalFooter>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('Close')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-4">
        <VersionRow onOpenUpdates={onOpenUpdates} />
        {GROUPS.map((group) => (
          <section key={group.id} aria-labelledby={`about-${group.id}`}>
            <h3 id={`about-${group.id}`} className="mb-1 text-[12px] font-medium text-tertiary">
              {group.title()}
            </h3>
            <ul className="flex flex-col">
              {links
                .filter((link) => link.group === group.id)
                .map((link) => (
                  <LinkRow key={link.id} link={link} />
                ))}
            </ul>
            {group.id === 'legal' && (
              <p className="mt-1 px-2.5 text-[12px] text-tertiary">
                {t(
                  "These are the product's policies. Your own privacy choices stay in the app's settings.",
                )}
              </p>
            )}
          </section>
        ))}
      </ModalBody>
    </Modal>
  )
}
