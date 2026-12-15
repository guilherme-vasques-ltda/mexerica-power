import SwiftUI

extension MexericaVoiceMark {
    /// The mark of the message behind a transcript row: a person's bubble or an event line
    /// (`user.<message id>`), or a steering receipt inside a reply (`steering.<receipt id>`).
    static func of(row id: String, in messages: [ChatMessage]) -> MexericaVoiceMark? {
        if id.hasPrefix("user.") {
            let messageId = id.dropFirst("user.".count)
            return MexericaVoiceMark(metadata: messages.last { $0.id == messageId }?.metadata)
        }
        guard id.hasPrefix("steering.") else { return nil }
        let receiptId = String(id.dropFirst("steering.".count))
        for message in messages.reversed() {
            for case .data(let receipt) in message.parts
            where receipt.name == "steering" && receipt.data["id"]?.stringValue == receiptId {
                return MexericaVoiceMark(metadata: receipt.data["metadata"])
            }
        }
        return nil
    }
}

extension AgentChatAPI {
    /// `GET /agent/auto-mode/bypass?sessionId=` with what suspends the switch, when the server says so.
    static func voiceSwitch(token: String, sessionId: String) async throws -> MexericaVoiceSwitch {
        let data = try await send("GET", "agent/auto-mode/bypass", query: [URLQueryItem(name: "sessionId", value: sessionId)], token: token, body: Optional<Int>.none)
        return try MexericaVoiceSwitch.parse(data)
    }
}

/// The mark's label under a message: where it came from, never who or what spoke.
struct MexericaVoiceMarkLabel: View {
    let mark: MexericaVoiceMark?

    var body: some View {
        if let mark {
            HStack(spacing: 4) {
                Image(systemName: mark == .spoken ? "mic" : "phone")
                Text(mark.label)
            }
            .font(.caption)
            .foregroundStyle(Theme.muted)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("voice-mark")
        }
    }
}

/// Beside the Full Access switch while a voice request suspends it.
struct MexericaVoiceSuspensionNotice: View {
    let suspension: MexericaVoiceSuspension?

    var body: some View {
        if let suspension {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: "pause.circle")
                Text(suspension.notice).fixedSize(horizontal: false, vertical: true)
            }
            .font(.system(size: 13))
            .foregroundStyle(Theme.muted)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("voice-suspension")
        }
    }
}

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
