import Foundation
import Observation

struct InterviewCase: Hashable {
    let title: String
    let prompt: String
    let watch: String
}

enum InterviewStatus: String { case running, answered, failed, cancelled }
enum InterviewVerdict: String { case passed, improve }
enum InterviewFailure: String {
    case unsupported, offline, timeout
    case signIn = "sign_in"
    case noAnswer = "no_answer"
}

struct Interview: Identifiable, Equatable {
    let id: String
    let sample: InterviewCase
    let status: InterviewStatus
    let answer: String?
    let failure: InterviewFailure?
    let verdict: InterviewVerdict?
    let note: String?
    /// False once the Bot's instructions are no longer the ones that answered.
    let current: Bool
}

struct InterviewList: Equatable {
    /// False when this Bot's AI has no session without tools.
    let supported: Bool
    var items: [Interview]
}

struct InterviewAdjustment: Equatable {
    let instructions: String
    let proposed: String
}

/// Why the server refused, when it is something the person can act on.
enum InterviewRefusal: Error, Equatable {
    case failure(InterviewFailure)
    case running, limit, secret

    init?(code: String?) {
        switch code {
        case "interview_running": self = .running
        case "interview_limit": self = .limit
        case "secret_not_allowed": self = .secret
        default:
            guard let code, code.hasPrefix("interview_"), let failure = InterviewFailure(rawValue: String(code.dropFirst(10))) else { return nil }
            self = .failure(failure)
        }
    }
}

enum BotInterviewContract {
    struct Unreadable: Error {}
    static let textMax = 4000

    /// Only `botInterview: 1` counts: an older server offers nothing.
    static func offered(_ body: Data?) -> Bool {
        guard let body, let json = try? JSONDecoder().decode(JSONValue.self, from: body) else { return false }
        return json["botInterview"]?.numberValue == 1
    }

    /// An answer this app cannot read is an error, never an empty list.
    static func list(_ body: Data) throws -> InterviewList {
        let json = try JSONDecoder().decode(JSONValue.self, from: body)
        return InterviewList(supported: json["supported"]?.boolValue == true, items: try items(json).compactMap(interview))
    }

    static func item(_ body: Data) throws -> Interview {
        guard let item = try JSONDecoder().decode(JSONValue.self, from: body)["item"].flatMap(interview) else { throw Unreadable() }
        return item
    }

    static func suggestions(_ body: Data) throws -> [InterviewCase] {
        try items(try JSONDecoder().decode(JSONValue.self, from: body)).compactMap(sample)
    }

    static func adjustment(_ body: Data) throws -> InterviewAdjustment {
        let json = try JSONDecoder().decode(JSONValue.self, from: body)
        guard let instructions = json["instructions"]?.stringValue, let proposed = json["proposed"]?.stringValue else { throw Unreadable() }
        return InterviewAdjustment(instructions: instructions, proposed: proposed)
    }

    static func title(of prompt: String) -> String {
        let line = prompt.split(separator: "\n", omittingEmptySubsequences: true).first.map(String.init) ?? prompt
        return line.count > 60 ? line.prefix(59).trimmingCharacters(in: .whitespaces) + "…" : line
    }

    private static func items(_ json: JSONValue) throws -> [JSONValue] {
        guard let items = json["items"]?.arrayValue else { throw Unreadable() }
        return items
    }

    private static func sample(_ json: JSONValue) -> InterviewCase? {
        guard let title = json["title"]?.stringValue, let prompt = json["prompt"]?.stringValue else { return nil }
        return InterviewCase(title: title, prompt: prompt, watch: json["watch"]?.stringValue ?? "")
    }

    private static func interview(_ json: JSONValue) -> Interview? {
        guard let id = json["id"]?.stringValue, let sample = sample(json),
              let status = json["status"]?.stringValue.flatMap(InterviewStatus.init) else { return nil }
        return Interview(
            id: id, sample: sample, status: status, answer: json["answer"]?.stringValue,
            failure: json["failure"]?.stringValue.flatMap(InterviewFailure.init),
            verdict: json["verdict"]?.stringValue.flatMap(InterviewVerdict.init),
            note: json["note"]?.stringValue, current: json["current"]?.boolValue == true)
    }
}

/// Each call throws `InterviewRefusal` when the server says why it refused.
protocol BotInterviewServer {
    func offered() async -> Bool
    func list() async throws -> InterviewList
    func suggest(locale: String) async throws -> [InterviewCase]
    /// `id` names the request: sending it again never runs the case twice.
    func start(id: String, _ sample: InterviewCase) async throws -> Interview
    func cancel(_ id: String) async throws -> Interview
    func pass(_ id: String) async throws -> Interview
    func adjust(_ id: String, note: String) async throws -> InterviewAdjustment
    /// Keeps new instructions as any other edit does.
    func save(_ instructions: String) async throws
}

/// A Bot's interview on screen.
@Observable
final class BotInterviewModel {
    enum Page: Equatable {
        case cases
        case write(InterviewCase?)
        case tried(String)
        case adjust(String)
    }
    enum Work { case load, suggest, start, cancel, review, adjust, save }
    enum Problem: Equatable {
        case failed(Work)
        case refused(InterviewRefusal)
    }

    private(set) var offered = false
    private(set) var list: InterviewList?
    private(set) var drafts: [InterviewCase] = []
    private(set) var page = Page.cases
    /// What the person is writing, by suggested case (nil for their own) and by tried case: leaving a page keeps it.
    private var texts: [InterviewCase?: InterviewCase] = [:]
    private var notes: [String: String] = [:]
    private(set) var proposal: InterviewAdjustment?
    private(set) var work: Work?
    private(set) var problem: Problem?
    @ObservationIgnored private let server: BotInterviewServer

    init(server: BotInterviewServer) { self.server = server }

    /// Only one case runs at a time.
    var running: Bool { list?.items.contains { $0.status == .running } == true }
    var shown: Interview? {
        switch page {
        case .tried(let id), .adjust(let id): list?.items.first { $0.id == id }
        default: nil
        }
    }

    func text(_ draft: InterviewCase?) -> InterviewCase {
        texts[draft] ?? draft ?? InterviewCase(title: "", prompt: "", watch: "")
    }
    func write(_ draft: InterviewCase?, prompt: String? = nil, watch: String? = nil) {
        let now = text(draft)
        texts[draft] = InterviewCase(title: now.title, prompt: prompt ?? now.prompt, watch: watch ?? now.watch)
    }
    func note(_ item: Interview) -> String { notes[item.id] ?? item.note ?? "" }
    func writeNote(_ id: String, _ note: String) { notes[id] = note }

    func askOffer() async { offered = await server.offered() }
    func load() async { await doing(.load) { list = try await server.list() } }

    /// Reads a running case again, in silence: the next round asks anew.
    func refresh() async { if let now = try? await server.list() { list = now } }

    func go(_ to: Page) {
        guard work == nil else { return }
        page = to
        proposal = nil
        problem = nil
    }

    func back() {
        if case .adjust(let id) = page { go(.tried(id)) } else { go(.cases) }
    }

    func suggest(locale: String) async {
        await doing(.suggest) {
            let fresh = try await server.suggest(locale: locale)
            drafts = fresh + drafts.filter { texts[$0] != nil && !fresh.contains($0) }
        }
    }

    func start(_ sample: InterviewCase, draft: InterviewCase? = nil) async {
        let written = texts[draft]
        await doing(.start) {
            let item = try await server.start(id: UUID().uuidString.lowercased(), sample)
            put(item)
            drafts.removeAll { $0 == draft }
            if case .write = page, texts[draft] == written { texts[draft] = nil }
            proposal = nil
            page = .tried(item.id)
        }
    }

    func cancel(_ id: String) async { await doing(.cancel) { put(try await server.cancel(id)) } }
    func pass(_ id: String) async { await doing(.review) { put(try await server.pass(id)) } }

    func adjust(_ id: String, note: String) async {
        await doing(.adjust) { proposal = try await server.adjust(id, note: note) }
        await refresh()
    }

    /// Saves the new text, then runs the same case with it.
    func accept() async {
        guard let item = shown, let text = proposal?.proposed else { return }
        var saved = false
        await doing(.save) {
            try await server.save(text)
            saved = true
            notes[item.id] = nil
        }
        if saved { await start(item.sample) }
    }

    private func put(_ item: Interview) {
        var now = list ?? InterviewList(supported: true, items: [])
        if let at = now.items.firstIndex(where: { $0.id == item.id }) { now.items[at] = item } else { now.items.insert(item, at: 0) }
        list = now
    }

    private func doing(_ what: Work, _ block: () async throws -> Void) async {
        guard work == nil else { return }
        work = what
        problem = nil
        do { try await block() } catch let refusal as InterviewRefusal { problem = .refused(refusal) } catch {
            if !Task.isCancelled { problem = .failed(what) }
        }
        work = nil
    }
}
