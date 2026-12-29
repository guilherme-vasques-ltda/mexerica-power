import SwiftUI

/// Personal mail watches use the same occurrence and optimistic version as the Desktop.
struct BergaFollowUps: View {
    let token: String
    let teamId: String
    @State private var supported = false
    @State private var rows: [Watch] = []
    @State private var loadFailed = false
    @State private var saving = false
    @State private var writeFailed = false
    @State private var source: Opened?

    struct Watch: Identifiable, Decodable {
        let accountId: String
        let messageId: String
        let version: String
        let mode: String
        let state: String
        let reference: String?
        let dueAt: String
        let timeZone: String

        var id: String { version }
        var title: LocalizedStringKey {
            switch mode {
            case "mine": "Your reply"
            case "approval": "Waiting for approval"
            default: "Waiting for a response"
            }
        }

        var status: LocalizedStringKey? {
            switch state {
            case "paused": "Follow-up paused"
            case "unavailable": "Could not verify this conversation."
            case "review": "Review"
            case "scheduled": "Scheduled"
            default: nil
            }
        }

        var deadline: String {
            let reader = ISO8601DateFormatter()
            reader.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let date = reader.date(from: dueAt), let zone = TimeZone(identifier: timeZone) {
                let display = DateFormatter()
                display.timeZone = zone
                display.dateStyle = .medium
                display.timeStyle = .short
                return display.string(from: date) + " · " + timeZone
            }
            return dueAt
        }
    }

    private struct ListReply: Decodable { let items: [Watch] }
    private struct Source: Decodable, Identifiable {
        let id: String
        let subject: String
        let text: String
    }
    private struct Opened: Identifiable {
        let id: String
        let accountId: String
        let source: Source
    }
    private struct Detail: Decodable { let source: Source? }

    private var base: String { "mexerica-mail/v1/\(teamId)" }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if supported {
                Text("Email commitments").font(.headline).foregroundStyle(Theme.heading)
                if loadFailed {
                    Button("Try again") { Task { await refresh() } }.frame(minHeight: 44)
                } else if rows.isEmpty {
                    Text("No email follow-ups").font(.footnote).foregroundStyle(Theme.muted)
                }
                if writeFailed {
                    Text("Could not save").font(.footnote).foregroundStyle(Theme.muted)
                }
                ForEach(rows) { row($0) }
            }
        }
        .sheet(item: $source) { opened in
            NavigationStack {
                ScrollView { Text(verbatim: opened.source.text).frame(maxWidth: .infinity, alignment: .leading).padding() }
                    .navigationTitle(opened.source.subject)
                    .toolbar { Button("Close") { source = nil } }
            }
        }
        .task(id: teamId + token) {
            supported = false
            rows = []
            source = nil
            while !Task.isCancelled {
                await refresh()
                try? await Task.sleep(for: .seconds(60))
            }
        }
    }

    private func row(_ watch: Watch) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(watch.title).font(.subheadline.weight(.medium))
                if let reference = watch.reference { Text(verbatim: "#\(reference)") }
            }
            Text(verbatim: watch.deadline).font(.caption).foregroundStyle(Theme.muted)
            if let status = watch.status { Text(status).font(.footnote).foregroundStyle(Theme.body) }
            ViewThatFits(in: .horizontal) {
                HStack { actions(watch) }
                VStack(alignment: .leading) { actions(watch) }
            }.disabled(saving)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 14)
        .padding(.top, 8)
        .raisedCard(cornerRadius: 14)
    }

    @ViewBuilder
    private func actions(_ watch: Watch) -> some View {
                if watch.state != "paused" {
                    Button("Open") { Task { await change(watch, "detail") } }.frame(minHeight: 44)
                }
                if watch.state == "unavailable" {
                    Button("Try again") { Task { await change(watch, "retry") } }.frame(minHeight: 44)
                } else if watch.state != "paused" && watch.state != "scheduled" {
                    Button("Snooze") { Task { await change(watch, "snooze") } }.frame(minHeight: 44)
                }
                Button("Dismiss") { Task { await change(watch, "dismiss") } }.frame(minHeight: 44)
    }

    private func refresh() async {
        guard !saving else { return }
        do {
            let data = try await AgentChatAPI.send("GET", base + "/state", token: token, body: Optional<JSONValue>.none)
            let state = try JSONDecoder().decode(JSONValue.self, from: data)
            guard !Task.isCancelled else { return }
            supported = state["active"]?.boolValue == true && state["mail"]?["managedFollowUps"]?.boolValue == true
            if !supported { rows = []; source = nil; return }
            let listed = try await AgentChatAPI.send("POST", base + "/follow-ups", token: token, body: JSONValue.object(["action": .string("list")]))
            let next = try JSONDecoder().decode(ListReply.self, from: listed).items
            guard !Task.isCancelled else { return }
            rows = next
            if let opened = source, !rows.contains(where: { $0.version == opened.id && $0.accountId == opened.accountId }) { source = nil }
            loadFailed = false
        } catch AgentChatAPI.Conflict.other(_, _, let status) where status == 403 || status == 404 || status == 409 {
            supported = false
            rows = []
            source = nil
        } catch {
            if !Task.isCancelled { rows = []; source = nil; loadFailed = true }
        }
    }

    private func change(_ watch: Watch, _ action: String) async {
        guard !saving else { return }
        saving = true
        var body: [String: JSONValue] = [
            "action": .string(action), "accountId": .string(watch.accountId),
            "messageId": .string(watch.messageId), "version": .string(watch.version),
        ]
        if action == "snooze" { body["until"] = .string(ISO8601DateFormatter().string(from: .now.addingTimeInterval(3600))) }
        writeFailed = false
        do {
            let result = try await AgentChatAPI.send("POST", base + "/follow-ups", token: token, body: JSONValue.object(body))
            if action == "detail", !Task.isCancelled {
                let message = try JSONDecoder().decode(Detail.self, from: result).source
                source = message.map { Opened(id: watch.version, accountId: watch.accountId, source: $0) }
            }
        } catch {
            if !Task.isCancelled { writeFailed = true }
        }
        saving = false
        await refresh()
    }
}
