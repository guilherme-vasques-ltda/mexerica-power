// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect } from 'react'
import { useWorkspacePane } from '../../../app/workspace/WorkspacePaneContext'
import { useStableCallback } from '../../../hooks/useStableCallback'
import { desktopBridge } from '../../../mexerica/skyberga/desktop-bridge.ts'
import { runDispatchTurn } from './dispatchTurn.ts'
import type { PanelViewCtx } from './ctx'
import type { HostEvent } from '../../../../electron/main/mexerica/skyberga/host-wire.ts'

export function useSkybergaCropHost(ctx: PanelViewCtx) {
  const active = useWorkspacePane()?.active ?? true
  const destination = useStableCallback((event: HostEvent) => {
    const tab = ctx.activeTab

    return active &&
      ctx.visible &&
      ctx.showingConversationPage &&
      !ctx.switchingConversation &&
      tab?.sessionId === event.conversationId &&
      ctx.teamId === event.teamId &&
      !tab.unsaved &&
      !tab.foreign &&
      !tab.readOnly &&
      !tab.streaming &&
      !ctx.uploadingTabsRef.current.has(tab.id)
      ? { tab, ctx }
      : null
  })

  useEffect(() => {
    const bridge = desktopBridge()

    if (!active || !bridge) return
    let mounted = true
    let selection: string | undefined
    const off = bridge.host.onRequest((event) => {
      const offer = event.request

      if ((offer.type !== 'cropCheck' && offer.type !== 'cropReady') || !destination(event)) return
      const accept = async () => {
        const snapshot = await bridge.api.session.getSnapshot()
        const current = destination(event)

        if (
          !mounted ||
          !current ||
          snapshot?.state !== 'paused_human' ||
          snapshot.pauseReason !== 'pointingEnded' ||
          snapshot.sessionId !== event.sessionId ||
          snapshot.generation !== offer.generation
        )
          return false
        if (offer.type === 'cropCheck') {
          selection = offer.selectionId

          return true
        }
        if (selection !== offer.selectionId) return false
        selection = undefined
        let sent = false

        await runDispatchTurn(
          {
            ...current.ctx,
            confirmedCrop: {
              chat: event.conversationId,
              accepted: () => {
                sent = true
              },
              part: {
                type: 'transfer-upload',
                status: 'ready',
                groupId: offer.groupId,
                files: [{ fileName: 'Skyberga.png', size: offer.size, status: 'ready' }],
              },
            },
          },
          current.tab.id,
          '',
          [],
        )

        return sent
      }

      void accept()
        .catch(() => false)
        .then((accepted) => {
          bridge.host.request({ type: 'cropAck', id: offer.id, accepted: mounted && accepted })
        })
    })

    return () => {
      mounted = false
      off()
    }
  }, [active, destination])
}
