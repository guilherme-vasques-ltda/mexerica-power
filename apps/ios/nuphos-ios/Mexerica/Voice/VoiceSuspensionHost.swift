import SwiftUI

extension View {
    /// Above the composer: the suspension, in its neutral words and with no control, for who has no
    /// selector to read it beside (a reader, a Task under a Bot). Reads it again as a reply starts and ends.
    func mexericaVoiceSuspension(_ chat: ChatSession) -> some View {
        VStack(spacing: 0) {
            if chat.voiceSuspension != nil, !chat.canManage || chat.followsBot {
                MexericaVoiceSuspensionNotice(suspension: MexericaVoiceSuspension(resume: .unknown))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 16)
                    .padding(.bottom, 6)
            }
            self
        }
        .onChange(of: chat.isStreaming) { _, _ in
            if !chat.isNew { Task { await chat.readPermissionMode() } }
        }
    }
}
