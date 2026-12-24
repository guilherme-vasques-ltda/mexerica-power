import { StatusBadge } from '../../components/StatusBadge'
import { t } from '../../i18n'
import { CopyButton } from '../bot-bridge/steps'
import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'
import { LogoFrame } from '../connector-accounts/LogoFrame'

import { MINTLIFY_SEARCH_ENDPOINT, mintlifySearchDescription } from './copy'
import { MintlifyLogo } from './MintlifyLogo'

/** Mintlify in Connectors: what the search reads, how a team turns it on and where its text goes. */
export function MintlifySearchPage({ added, refused }: { added: boolean; refused: boolean }) {
  return (
    <ConnectorAccountsPage
      logo={<LogoFrame size={40}>{(inner) => <MintlifyLogo size={inner} />}</LogoFrame>}
      smallLogo={<LogoFrame size={28}>{(inner) => <MintlifyLogo size={inner} />}</LogoFrame>}
      name="Mintlify"
      description={mintlifySearchDescription()}
      notice={
        refused && (
          <div className="plugin-notice" role="status">
            <p>
              {t(
                'This address was added with a header, so Bots cannot use it. Remove the header from the server.',
              )}
            </p>
          </div>
        )
      }
      accounts={null}
      bots={[]}
    >
      {added ? (
        <div className="space-y-2 text-[13px] text-main">
          <StatusBadge status={t('Connected')} tone="success" />
          <p>{t('Select the server for the Bot, then grant read access in Bot details.')}</p>
        </div>
      ) : (
        <ol className="max-w-prose list-decimal space-y-2 ps-5 text-[13px] text-main">
          <li>
            {t('In {page}, a team administrator chooses “{action}” and pastes this address:', {
              page: t('Connectors'),
              action: t('Add your own MCP server'),
            })}
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 select-all break-all rounded-md border border-line-control/55 bg-surface p-2 text-xs">
                {MINTLIFY_SEARCH_ENDPOINT}
              </code>
              <CopyButton value={MINTLIFY_SEARCH_ENDPOINT} label={t('Copy address')} />
            </div>
            <p className="mt-1.5 text-[12.5px] text-secondary">
              {t('Use the official keyless endpoint without authorization headers.')}
            </p>
          </li>
          <li>{t('Select the server for the Bot, then grant read access in Bot details.')}</li>
        </ol>
      )}
      <p className="max-w-prose text-[12.5px] text-secondary">
        {t(
          'The search text goes to Mintlify. Do not ask your Bot to search for private information there.',
        )}
      </p>
    </ConnectorAccountsPage>
  )
}
