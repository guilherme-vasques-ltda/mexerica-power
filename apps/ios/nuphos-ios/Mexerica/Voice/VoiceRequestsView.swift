import SwiftUI

/// The retained request receipts, scoped to this account and conversation by the server.
struct VoiceRequestsControl: View {
    @Environment(AuthSession.self) private var auth
    let chat: ChatSession
    @State private var open = false

    var body: some View {
        if chat.isOwner, !chat.readOnly, let token = auth.token,
           VoiceOffer.shared.capabilities(for: token, consent: auth.aiConsentAccepted)?.relay?.requests == 1 {
            Button("Requests from the call") { open = true }
                .font(Theme.Text.label)
                .frame(minHeight: 44)
                .sheet(isPresented: $open) {
                    VoiceRequestsView(token: token, sessionId: chat.sessionId, teamId: chat.teamId)
                        .id(chat.sessionId)
                }
        }
    }
}

private struct VoiceRequestsView: View {
    struct Entry: Decodable, Identifiable {
        let id: String
        let callId: String
        let at: String
        let preview: String
        let state: String
        let answer: String?

        var status: LocalizedStringKey {
            switch state {
            case "queued": "Queued"
            case "pending": "Sending…"
            case "received": "Delivered"
            case "failed": "Message not sent"
            case "unconfirmed": "Delivery unconfirmed"
            case "result": "Response"
            default: "Not available"
            }
        }
    }
    struct ReceiptList: Decodable { let requests: [Entry] }

    let token: String
    let sessionId: String
    let teamId: String
    @Environment(\.dismiss) private var dismiss
    @State private var rows: [Entry]?
    @State private var failed = false
    @State private var clearing = false
    @State private var refresh = 0

    var body: some View {
        NavigationStack {
            List {
                if failed {
                    Text("Not available")
                    Button("Try again") { refresh += 1 }
                } else if let rows {
                    if rows.isEmpty { Text("Nothing here yet") }
                    let groups = Dictionary(grouping: rows, by: \.callId)
                    let calls = rows.map(\.callId).reduce(into: [String]()) { order, id in
                        if !order.contains(id) { order.append(id) }
                    }
                    ForEach(calls, id: \.self) { callId in
                        Section {
                            ForEach(groups[callId] ?? []) { row in
                                receipt(row)
                            }
                        } header: {
                            if let timestamp = groups[callId]?.last?.at, let date = date(timestamp) {
                                Text(date, format: .dateTime.month().day().hour().minute())
                            }
                        }
                    }
                } else {
                    ProgressView("Loading…")
                }
            }
            .navigationTitle("Requests from the call")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
                if rows?.isEmpty == false, !failed {
                    ToolbarItem(placement: .primaryAction) { Button("Clear history") { clearing = true } }
                }
            }
            .confirmationDialog("Clear history", isPresented: $clearing, titleVisibility: .visible) {
                Button("Delete", role: .destructive) { Task { await remove() } }
            }
            .task(id: refresh) { await load() }
            .refreshable { await load() }
        }
    }

    private func date(_ value: String) -> Date? {
        try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(value)
    }

    private func receipt(_ row: Entry) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(verbatim: row.preview)
            HStack {
                Text(row.status)
                if let date = date(row.at) {
                    Text(date, format: .dateTime.month().day().hour().minute())
                }
            }
            .font(Theme.Text.micro)
            .foregroundStyle(Theme.muted)
            if let answer = row.answer, !answer.isEmpty {
                DisclosureGroup("View result") { Text(verbatim: answer).textSelection(.enabled) }
            }
        }
    }

    private var path: String {
        "mexerica-voice/relay/requests/\(sessionId.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")"
    }
    private var query: [URLQueryItem] { [URLQueryItem(name: "teamId", value: teamId)] }

    private func load() async {
        failed = false
        rows = nil
        do {
            let data = try await VoiceAPI.checked("GET", path, token: token, query: query)
            rows = try JSONDecoder().decode(ReceiptList.self, from: data).requests
        } catch {
            failed = true
        }
    }

    private func remove() async {
        do {
            _ = try await VoiceAPI.checked("DELETE", path, token: token, expect: 204, query: query)
            await load()
        } catch {
            failed = true
        }
    }
}
