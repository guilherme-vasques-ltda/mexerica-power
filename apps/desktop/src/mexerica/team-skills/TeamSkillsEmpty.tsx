import { BookOpen } from 'lucide-react'

import { EmptyState } from '../../components/EmptyState'
import { t } from '../../i18n'

import type { SkillScope } from '../../api'
import type { ReactNode } from 'react'

/** Splits a translated sentence on `token` and puts `node` in its place. */
function withNode(sentence: string, token: string, node: ReactNode) {
  const [pre, post = ''] = sentence.split(token)

  return (
    <>
      {pre}
      {node}
      {post}
    </>
  )
}

export function TeamSkillsEmpty({
  scope,
  unconfigured,
}: {
  scope: SkillScope
  unconfigured?: boolean
}) {
  if (unconfigured)
    return (
      <EmptyState
        icon={BookOpen}
        title={t('Skills')}
        description={withNode(
          t(
            'The skills store is not configured. Set {name} and related S3 credentials on the backend to enable team-shared skills.',
          ),
          '{name}',
          <code className="px-1 py-0.5 bg-surface-muted rounded">ATLAS_SKILLS_BUCKET</code>,
        )}
      />
    )

  return (
    <EmptyState
      icon={BookOpen}
      title={t('Skills')}
      description={
        scope === 'personal'
          ? t(
              "Personal skills are yours in this team. Claude Code runtimes load them on your turns in Bots and tasks you own, and never on another member's turn. A team skill with the same name is used instead. Move a skill to the team when everyone should have it.",
            )
          : withNode(
              t(
                'Skills are reusable instructions that teach Nuphos how your team works. Ask Nuphos to create one, or upload skill directories under {path} to your team bucket.',
              ),
              '{path}',
              <code className="px-1 py-0.5 bg-surface-muted rounded">skills/&lt;name&gt;/</code>,
            )
      }
    />
  )
}
