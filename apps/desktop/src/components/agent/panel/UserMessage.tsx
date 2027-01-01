// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { FileText } from 'lucide-react'
import { memo, useCallback, useContext, useMemo, useState } from 'react'
import { useClockPresentation } from '../../../mexerica/clock-format/preference'
import { useCodeFences } from '../../../mexerica/code-detect/preference'

import { t } from '../../../i18n'
import { trustedAvatarURL } from '../../../lib/avatarUrl'
import { pastedTextLabel, splitPastedText } from '../../../lib/pastedText'
import { ACTIONS_ON_HOVER, BergaScreenContext } from '../../../mexerica/berga/screen/context'
import { SavePersonalMessage } from '../../../mexerica/memory-center/PersonalMessageMemory'
import { CitedReply } from '../../../mexerica/project-agents/CitedReply'
import { voiceMarkOf } from '../../../mexerica/voice/voice-mark'
import { VoiceMarkChip } from '../../../mexerica/voice/VoiceMarkChip'
import { Avatar } from '../../Avatar'
import { AddReactionButton, ReactionChips } from '../../reactions/MessageReactions'
import { MessageResponse } from '../MessageResponse'
import { PlanCard } from '../PlanTool'

import { AgentEventMessage } from './AgentEventMessage'
import { EditMessageForm } from './EditMessageForm'
import { ImageLightbox } from './ImageLightbox'
import { CopyMessageButton, EditMessageButton } from './messageActions'
import { ImageAttachmentThumb, LocalFileChip } from './messageInline'
import { renderAtlasMentionLink, renderMemberMentionLink } from './messageInlineLinks'
import { linkMentions } from './messageMentionText'
import { senderLabel } from './messageMetadata'
import { PastedTextDialog } from './PastedTextDialog'
import { extractPlanMentions } from './planMentions'
import { ReplyQuote } from './ReplyQuote'
import { formatMessageTimestamp } from './streamText'
import { UploadedFilesCard } from './uploadedFilesCard'
import { useSentMessageMotion } from './useSentMessageMotion'

import type { Message } from './model'
import type { ReactionTarget } from '../../reactions/reactionStore'
import type { ImageAttachmentPart, LocalFilePart, TextPart, TransferUploadPart } from './parts'
import type { ReactNode } from 'react'

export const UserMessage = memo(
  ({
    message,
    onOpenNuphosLink,
    onEdit,
    teamId,
    reactTo,
    correction,
  }: {
    message: Message
    correction?: ReactNode
    /** Where the viewer reacts; absent where they may not. */
    reactTo?: ReactionTarget
    /** Lets uploaded images and videos preview inline. */
    teamId?: string
    onOpenNuphosLink?: (href: string, beside?: boolean) => boolean
    /** Re-runs the message with new text, in a fork of the chat. */
    onEdit?: (messageId: string, text: string) => void
  }) => {
    useClockPresentation()
    const newScreen = useContext(BergaScreenContext)
    const withCodeFences = useCodeFences()
    const sendMotionRef = useSentMessageMotion(message.id)
    const [preview, setPreview] = useState<number | null>(null)
    const [editing, setEditing] = useState(false)
    const [viewingPaste, setViewingPaste] = useState<string | null>(null)
    const renderLink = useCallback(
      (href: string, children: ReactNode) =>
        renderMemberMentionLink(href, children, teamId) ??
        renderAtlasMentionLink(href, children, onOpenNuphosLink),
      [onOpenNuphosLink, teamId],
    )
    const textParts = message.parts.filter((p): p is TextPart => p.type === 'text')
    const files = message.parts.filter((p): p is LocalFilePart => p.type === 'local-file')
    const images = message.parts.filter((p): p is ImageAttachmentPart => p.type === 'image')
    const uploads = message.parts.filter(
      (p): p is TransferUploadPart => p.type === 'transfer-upload',
    )
    // Plans the user referenced in this message — render each as an inline card.
    const planMentions = useMemo(() => {
      const all = textParts.flatMap((p) => extractPlanMentions(p.text))
      const seen = new Set<string>()

      return all.filter((p) => (seen.has(p.planId) ? false : (seen.add(p.planId), true)))
    }, [textParts])
    const copyableText = textParts
      .map((p) => p.text)
      .join('\n\n')
      .trim()

    // Attachments can't be carried into the edit, so only text-only messages offer it.
    const canEdit =
      Boolean(onEdit && copyableText) && !images.length && !files.length && !uploads.length
    const source = message.metadata?.source

    if (message.metadata?.projectCited)
      return <CitedReply metadata={message.metadata} text={copyableText} />

    if (message.metadata && (source === 'agent.thread' || source === 'agent.resource'))
      return (
        <AgentEventMessage
          metadata={message.metadata}
          text={copyableText}
          teamId={teamId}
          onOpenNuphosLink={onOpenNuphosLink}
          renderLink={renderLink}
        />
      )

    // Berga's new screen has no name or face on the person's side: only what says something stays.
    const headed =
      !newScreen ||
      source === 'slack' ||
      Boolean(message.metadata?.unattested || voiceMarkOf(message.metadata).voice) ||
      Boolean(message.metadata?.replyTo && textParts.length === 0)

    return (
      <div ref={sendMotionRef} className="group/message flex flex-col items-end gap-2">
        {message.metadata && headed && (
          // The name sits above the row, so the face stays level with the words.
          <div
            className={clsx(
              'flex max-w-[85%] flex-col items-end gap-2',
              !newScreen && 'pr-[2.375rem]',
            )}
          >
            <div className="flex max-w-full items-center gap-2 px-1 text-xs leading-4">
              {!newScreen && (
                <span
                  className="truncate font-medium text-secondary"
                  title={senderLabel(message.metadata.sender)}
                >
                  {senderLabel(message.metadata.sender)}
                </span>
              )}
              {message.metadata.source === 'slack' && (
                <span className="shrink-0 rounded bg-surface-muted px-1.5 py-0.5 text-[10px] text-tertiary">
                  Slack
                </span>
              )}
              <VoiceMarkChip metadata={message.metadata} />
              {message.metadata.unattested && (
                <span
                  className="shrink-0 rounded bg-surface-muted px-1.5 py-0.5 text-[10px] text-tertiary"
                  title={t(
                    'Posted in Discord by someone with no linked Nuphos account. The name is the one they chose.',
                  )}
                >
                  {t('Discord · unverified')}
                </span>
              )}
            </div>
            {/* A reply of files alone keeps its quote here, with no bubble to hold it. */}
            {message.metadata.replyTo && textParts.length === 0 && (
              <ReplyQuote reply={message.metadata.replyTo} mine={false} standalone />
            )}
          </div>
        )}
        <div className="flex w-full items-start justify-end gap-2.5 [container-type:inline-size]">
          <div className="flex min-w-0 max-w-[85%] flex-col items-end gap-2">
            {images.length > 0 && (
              <div className="max-w-full flex flex-wrap justify-end gap-1.5 pr-1">
                {images.map((p, i) => (
                  <ImageAttachmentThumb
                    key={`${p.fileName}:${String(i)}`}
                    url={p.url}
                    fileName={p.fileName}
                    onOpen={() => setPreview(i)}
                  />
                ))}
                <ImageLightbox images={images} index={preview} onIndexChange={setPreview} />
              </div>
            )}
            {files.length > 0 && (
              <div className="max-w-full flex flex-wrap justify-end gap-1.5 pr-1">
                {files.map((p) => (
                  <LocalFileChip key={p.path} path={p.path} />
                ))}
              </div>
            )}
            {uploads.map((p) => (
              <UploadedFilesCard key={p.groupId} part={p} teamId={teamId} />
            ))}
            {editing && onEdit && (
              <EditMessageForm
                text={copyableText}
                onCancel={() => setEditing(false)}
                onSend={(text) => {
                  setEditing(false)
                  onEdit(message.id, text)
                }}
              />
            )}
            {!editing && textParts.length > 0 && (
              <div className="user-message-bubble max-w-full rounded-2xl rounded-tr-md px-3.5 py-2 break-words">
                {message.metadata?.replyTo && <ReplyQuote reply={message.metadata.replyTo} mine />}
                <div className="space-y-2">
                  {textParts.map((p, i) =>
                    splitPastedText(p.text).map((segment, j) =>
                      segment.pasted ? (
                        // A long paste stays folded; the agent got all of it.
                        <button
                          key={`${String(i)}:${String(j)}`}
                          type="button"
                          className="atlas-mention"
                          onClick={() => setViewingPaste(segment.text)}
                        >
                          <FileText size={12} className="atlas-mention-icon" aria-hidden />
                          <span className="atlas-mention-label">
                            {pastedTextLabel(segment.text)}
                          </span>
                        </button>
                      ) : (
                        segment.text.trim() && (
                          <MessageResponse
                            key={`${String(i)}:${String(j)}`}
                            // Markdown collapses single newlines; pre-wrap keeps the user's
                            // line breaks visible without turning them into paragraphs.
                            className="[&_p]:whitespace-pre-wrap [&_li]:whitespace-pre-wrap"
                            renderLink={renderLink}
                            onLinkClick={onOpenNuphosLink}
                          >
                            {linkMentions(withCodeFences(segment.text), message.metadata?.mentions)}
                          </MessageResponse>
                        )
                      ),
                    ),
                  )}
                </div>
              </div>
            )}
            <PastedTextDialog text={viewingPaste} onClose={() => setViewingPaste(null)} />
            {!editing && <ReactionChips target={reactTo} message={message} align="end" />}
            {!editing && (copyableText || typeof message.createdAt === 'number' || reactTo) && (
              // Hidden until hover, so it takes the place of the gaps around it.
              <div
                className={clsx(
                  '-my-2 flex min-h-7 items-center justify-end gap-1',
                  newScreen
                    ? ACTIONS_ON_HOVER
                    : 'opacity-0 group-hover/message:opacity-100 group-focus-within/message:opacity-100 transition-opacity',
                )}
              >
                {typeof message.createdAt === 'number' && (
                  <span className="pr-0.5 text-[11px] text-tertiary tabular-nums">
                    {formatMessageTimestamp(message.createdAt)}
                  </span>
                )}
                {reactTo && (
                  <AddReactionButton
                    target={reactTo}
                    message={message}
                    className="h-7 w-7 rounded-md"
                  />
                )}
                {correction}
                {canEdit && <EditMessageButton onClick={() => setEditing(true)} />}
                <SavePersonalMessage message={message} />
                {copyableText && (
                  <CopyMessageButton text={copyableText} label={t('Copy message')} />
                )}
              </div>
            )}
          </div>
          {message.metadata && !newScreen && (
            <div className="shrink-0" aria-hidden="true">
              <Avatar
                src={trustedAvatarURL(message.metadata.sender.avatarURL)}
                name={message.metadata.sender.displayName}
                removed={message.metadata.sender.removed}
                size={28}
                className="rounded-full ring-1 ring-black/5 dark:ring-white/10"
              />
            </div>
          )}
        </div>
        {planMentions.map(({ planId, teamId }) => (
          <div key={planId} className="w-full">
            <PlanCard planId={planId} teamId={teamId} foldable />
          </div>
        ))}
      </div>
    )
  },
)
