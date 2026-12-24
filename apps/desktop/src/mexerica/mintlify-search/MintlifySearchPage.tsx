import { t } from '../../i18n'
import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'
import { LogoFrame } from '../connector-accounts/LogoFrame'

import { MINTLIFY_SEARCH_ENDPOINT, mintlifySearchDescription } from './copy'
import { MintlifyLogo } from './MintlifyLogo'

/** Mintlify in Connectors: what the search reads, how a team turns it on and where its text goes. */
export function MintlifySearchPage() {
  return (
    <ConnectorAccountsPage
      logo={<LogoFrame size={40}>{(inner) => <MintlifyLogo size={inner} />}</LogoFrame>}
      smallLogo={<LogoFrame size={28}>{(inner) => <MintlifyLogo size={inner} />}</LogoFrame>}
      name="Mintlify"
      description={mintlifySearchDescription()}
      accounts={null}
      bots={[]}
    >
      <ol className="list-decimal space-y-2.5 pl-5 text-[13px] text-main">
        <li>
          {t('In {page}, a team administrator chooses “{action}” and pastes this address:', {
            page: t('Connectors'),
            action: t('Add your own MCP server'),
          })}
          <code className="mt-1.5 block break-all rounded-md border border-line-control/55 bg-surface p-2 text-xs select-all">
            {MINTLIFY_SEARCH_ENDPOINT}
          </code>
        </li>
        <li>{t('Use the official keyless endpoint without authorization headers.')}</li>
        <li>{t('Select the server for the Bot, then grant read access in Bot details.')}</li>
      </ol>
      <p className="text-[12.5px] text-secondary">
        {t(
          'The search text goes to Mintlify. Do not ask your Bot to search for private information there.',
        )}
      </p>
    </ConnectorAccountsPage>
  )
}
