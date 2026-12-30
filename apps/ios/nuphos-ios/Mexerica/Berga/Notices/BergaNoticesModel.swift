import Foundation
import Observation

/// Berga's notices for one person and team: what the server lists, and one change at a time.
@Observable
@MainActor
final class BergaNoticesModel {
    enum Failure { case save, rulesFull }

    /// Nil reads; a body changes. The server answers both with the whole list.
    typealias Send = (_ change: JSONValue?) async throws -> JSONValue?

    /// 403 or 404: an older server has no such route, or what was changed already left.
    struct Missing: Error {}
    struct RulesFull: Error {}

    /// Nil until the server answers; the section stays hidden.
    private(set) var notices: BergaNotices?
    private(set) var loadFailed = false
    private(set) var saving = false
    private(set) var failure: Failure?
    /// The rule the last answer made, until the person goes on or undoes it.
    private(set) var created: LearnedRule?
    private(set) var agendaDraft: BergaMeetingAgendaDraft?
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var send: Send?
    @ObservationIgnored private var scope = ""

    /// Uses `send` for `scope` (person and team); a different scope forgets what was shown.
    func use(scope: String, _ send: @escaping Send) {
        guard scope != self.scope else { return }
        self.scope = scope
        self.send = send
        generation += 1
        notices = nil
        loadFailed = false
        saving = false
        failure = nil
        created = nil
        agendaDraft = nil
    }

    /// A failed read keeps what is shown.
    func refresh() async {
        if !saving { await read() }
    }

    private func read() async {
        guard let send else { return }
        generation += 1
        let mine = generation
        do {
            let next = try BergaNotices(try await send(nil))
            guard mine == generation else { return }
            notices = next
            loadFailed = false
        } catch is Missing {
            guard mine == generation else { return }
            notices = nil
            loadFailed = false
        } catch {
            if mine == generation, !Task.isCancelled { loadFailed = true }
        }
    }

    func dismiss(_ notice: BergaNotice) async {
        await change("dismissId", .string(notice.id), told: notices?.told(notice))
    }

    /// Opening the summary restarts its pace; the server needs nothing from the other notices.
    func opened(_ notice: BergaNotice) async {
        if notice.isSummary { await change("openedId", .string(notice.id), told: notices?.told(notice)) }
    }

    func answer(_ notice: BergaNotice, _ answer: NoticeAnswer) async {
        guard notice.answers.contains(answer) else { return }
        await change("answer", .object(["id": .string(notice.id), "answer": .string(answer.rawValue)]))
    }

    func undo(_ rule: LearnedRule) async { await change("undoRule", .string(rule.id)) }

    /// The summary every day, even unread, or back to its own pace.
    func keepDaily(_ on: Bool) async { await change("preferences", .object(["keepDaily": .bool(on)])) }

    func openAgenda(_ offer: BergaMeetingAgendaOffer) async {
        await change("meetingAgenda", .object(["id": .string(offer.id), "intent": .string(offer.ready ? "open" : "prepare")]))
    }

    func saveAgenda(_ draft: BergaMeetingAgendaDraft, body: String) async {
        await change("meetingAgenda", .object([
            "id": .string(draft.id), "intent": .string("save"),
            "revision": .number(Double(draft.revision)), "body": .string(body),
        ]))
    }

    func closeAgenda() { agendaDraft = nil }

    private func change(_ key: String, _ value: JSONValue, told: [String]? = nil) async {
        guard let send, !saving else { return }
        generation += 1
        let mine = generation
        saving = true
        failure = nil
        created = nil
        var body = [key: value]
        if let told { body["told"] = .array(told.map(JSONValue.string)) }
        do {
            let response = try await send(.object(body))
            let next = try BergaNotices(response)
            guard mine == generation else { return }
            if key == "meetingAgenda" {
                guard let draft = response?["meetingAgendaDraft"].flatMap(BergaMeetingAgendaDraft.init) else { throw BergaNotices.Invalid() }
                agendaDraft = value["intent"]?.stringValue == "save" && draft.conflict == nil ? nil : draft
            }
            notices = next
            created = next.created
        } catch is Missing {
            // It already left, here or on another device: show what is there now.
            guard mine == generation else { return }
            let current = scope
            await read()
            guard current == scope else { return }
            if key == "meetingAgenda" { failure = .save }
        } catch {
            guard mine == generation else { return }
            failure = error is RulesFull ? .rulesFull : .save
        }
        saving = false
    }
}
