import { Search, Store } from 'lucide-react'
import { useState } from 'react'

import { BotTemplateDialog } from '../../components/channels/BotTemplateDialog'
import { useBotTemplates } from '../../components/channels/botTemplates'
import { filterBotTemplates, groupBotTemplates } from '../../components/channels/botTemplateSearch'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { mexeriquinhaArt } from '../mexeriquinhas'
import { PluginTile } from '../plugins/PluginTile'
import '../plugins/plugins.css'
import './marketplace.css'

import { MarketplaceSkills } from './MarketplaceSkills'

/** What a person can choose and add: ready-made Bots and skills, each through its own flow. */
export function MarketplacePage({
  teamId,
  userId,
  onOpenConversation,
  onManageSkills,
}: {
  teamId: string
  userId: string
  onOpenConversation: (sessionId: string) => void
  onManageSkills: () => void
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <main className="plugins-page marketplace-page">
        <header>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <Store aria-hidden size={24} />
            {t('Marketplace')}
          </h1>
          <p className="mt-2 text-secondary">
            {t('Choose ready-made Bots and skills. Adding one never connects an account.')}
          </p>
        </header>
        <ReadyMadeBots teamId={teamId} onOpenConversation={onOpenConversation} />
        <MarketplaceSkills teamId={teamId} userId={userId} onManage={onManageSkills} />
      </main>
    </div>
  )
}

function ReadyMadeBots({
  teamId,
  onOpenConversation,
}: {
  teamId: string
  onOpenConversation: (sessionId: string) => void
}) {
  const templates = useBotTemplates()
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<{ id: string; version: string } | null>(null)
  const all = templates.data ?? []
  const shown = groupBotTemplates(filterBotTemplates(all, query)).flatMap(
    (group) => group.templates,
  )

  return (
    <section className="space-y-4" aria-labelledby="marketplace-bots">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="marketplace-bots" className="text-lg font-semibold">
          {t('Ready-made Bots')}
        </h2>
        {all.length > 0 && (
          <div className="relative w-64 max-w-full">
            <Search
              aria-hidden
              className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-tertiary"
              strokeWidth={2}
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t('Search templates')}
              placeholder={t('Search templates')}
              className="h-8 w-full rounded-md border border-line-control bg-transparent pe-2.5 ps-8 text-[13px] text-primary outline-none placeholder:text-tertiary focus:border-line-focus"
            />
          </div>
        )}
      </div>
      {templates.isPending && (
        <p role="status" className="text-secondary">
          {t('Loading templates…')}
        </p>
      )}
      {templates.isError && (
        <div className="space-y-3">
          <p role="alert">{t('Could not load Bot templates.')}</p>
          <Button variant="secondary" onClick={() => void templates.refetch()}>
            {t('Retry')}
          </Button>
        </div>
      )}
      {templates.data?.length === 0 && <p className="plugin-empty">{t('No templates yet.')}</p>}
      {all.length > 0 && shown.length === 0 && (
        <p role="status" className="plugin-empty">
          {t('No templates match.')}
        </p>
      )}
      {shown.length > 0 && (
        <div className="plugin-grid">
          {shown.map((template) => (
            <PluginTile
              key={template.id}
              logo={
                <MexeriquinhaImage
                  art={mexeriquinhaArt(template.id, template.role)}
                  state="livre"
                  size={40}
                  className="size-10 shrink-0 object-contain"
                />
              }
              name={template.name}
              description={template.summary}
              meta={template.category}
              onOpen={() => setPicked({ id: template.id, version: template.version })}
            />
          ))}
        </div>
      )}
      {picked && (
        <BotTemplateDialog
          key={picked.id}
          teamId={teamId}
          template={picked}
          onClose={() => setPicked(null)}
          onOpen={onOpenConversation}
        />
      )}
    </section>
  )
}
