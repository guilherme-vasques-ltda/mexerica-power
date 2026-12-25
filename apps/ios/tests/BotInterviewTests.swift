import Foundation

/// A Bot's interview (MEP-1793): what the server's routes.mongo.test.ts pins, and one a version behind.
@main
struct BotInterviewTests {
    struct Offline: Error {}
    static let sample = InterviewCase(title: "Late", prompt: "Where is it?", watch: "")

    @MainActor static var failures = 0

    @MainActor static func check(_ ok: Bool, _ what: String) {
        if !ok { failures += 1; print("FAIL: \(what)") }
    }

    static func tried(_ id: String, _ status: InterviewStatus, verdict: InterviewVerdict? = nil) -> Interview {
        Interview(id: id, sample: sample, status: status, answer: status == .answered ? "Which order?" : nil, failure: nil,
                  verdict: verdict, note: nil, current: true)
    }

    @MainActor final class Server: BotInterviewServer {
        var items: [Interview] = []
        var refusal: Error?
        var calls: [String] = []

        private func answer<T>(_ call: String, _ value: T) throws -> T {
            calls.append(call)
            if let refusal { throw refusal }
            return value
        }

        func offered() async -> Bool { true }
        func list() async throws -> InterviewList { InterviewList(supported: true, items: items) }
        func suggest(locale: String) async throws -> [InterviewCase] { try answer("suggest \(locale)", [sample]) }
        func start(id: String, _ sample: InterviewCase) async throws -> Interview {
            let item = try answer("start \(sample.prompt)", tried(id, .running))
            items.insert(item, at: 0)
            return item
        }
        func cancel(_ id: String) async throws -> Interview { try answer("cancel", tried(id, .cancelled)) }
        func pass(_ id: String) async throws -> Interview { try answer("pass", tried(id, .answered, verdict: .passed)) }
        func adjust(_ id: String, note: String) async throws -> InterviewAdjustment {
            try answer("adjust \(note)", InterviewAdjustment(instructions: "a", proposed: "b"))
        }
        func save(_ instructions: String) async throws { try answer("save \(instructions)", ()) }
    }

    @MainActor static func contract() throws {
        for body in ["{}", "{\"botInterview\":true}", "{\"botInterview\":2}", "<html>"] {
            check(!BotInterviewContract.offered(Data(body.utf8)), "\(body) is a server without interviews")
        }
        check(!BotInterviewContract.offered(nil), "no answer is a server without interviews")
        check(BotInterviewContract.offered(Data("{\"botInterview\":1}".utf8)), "version one offers them")
        let body = """
        {"supported":true,"items":[{"id":"a","title":"T","prompt":"P","watch":"W","status":"answered","answer":"A","verdict":"passed","current":false},
        {"id":"b","title":"T","prompt":"P","watch":"","status":"failed","failure":"sign_in","current":true},{"id":"c","title":"T","prompt":"P","status":"paused"}]}
        """
        let list = try BotInterviewContract.list(Data(body.utf8))
        check(list.supported && list.items.map(\.id) == ["a", "b"], "a case in an unknown state is left out")
        check(list.items[0].verdict == .passed && !list.items[0].current, "a verdict of earlier instructions")
        check(list.items[1].failure == .signIn, "why it failed")
        check((try? BotInterviewContract.list(Data("{}".utf8))) == nil, "a strange answer is not an empty list")
        check(InterviewRefusal(code: "interview_offline") == .failure(.offline) && InterviewRefusal(code: "interview_running") == .running
            && InterviewRefusal(code: "not_found") == nil, "refusals the person can act on")
        check(BotInterviewContract.title(of: String(repeating: "a", count: 80)).count == 60, "a title fits the list")
    }

    @MainActor static func flow() async {
        let server = Server()
        let model = BotInterviewModel(server: server)
        await model.askOffer()
        await model.load()
        await model.suggest(locale: "pt-BR")
        check(model.offered && model.drafts == [sample] && server.calls == ["suggest pt-BR"], "suggesting runs no case")
        await model.start(sample, draft: sample)
        check(model.running && model.drafts.isEmpty && model.shown?.status == .running, "the case runs and is on screen")
        let id = model.shown?.id ?? ""
        server.items = [tried(id, .answered)]
        await model.refresh()
        check(!model.running && model.shown?.answer == "Which order?", "the answer arrives")
        await model.pass(id)
        check(model.shown?.verdict == .passed, "passed")
        model.go(.adjust(id))
        await model.adjust(id, note: "ask")
        check(model.proposal?.proposed == "b" && !server.calls.contains("save b"), "the new text is shown before it is saved")
        await model.accept()
        check(server.calls.suffix(2) == ["save b", "start Where is it?"] && model.shown?.id != id, "saved, then the same case runs again")
    }

    @MainActor static func writing() async {
        let server = Server()
        server.items = [tried("a", .answered)]
        let model = BotInterviewModel(server: server)
        await model.load()
        model.go(.write(nil))
        model.write(nil, prompt: "Half a ques")
        model.write(nil, watch: "Its tone")
        model.back()
        model.go(.adjust("a"))
        model.writeNote("a", "Ask fir")
        model.back()
        model.back()
        await model.suggest(locale: "en")
        check(model.text(nil).prompt == "Half a ques" && model.text(nil).watch == "Its tone", "a case half written outlives the other pages")
        check(model.shown == nil && model.note(server.items[0]) == "Ask fir", "so does what should be different")
        model.go(.write(sample))
        model.write(sample, prompt: "Where is it now?")
        model.back()
        await model.suggest(locale: "en")
        check(model.drafts == [sample] && model.text(sample).prompt == "Where is it now?", "new suggestions keep a changed one")
        model.go(.write(sample))
        await model.start(model.text(sample), draft: sample)
        check(model.text(sample) == sample && model.text(nil).prompt == "Half a ques", "a case that ran leaves its own text only")
    }

    @MainActor static func refusals() async {
        let server = Server()
        server.items = [tried("a", .answered)]
        let model = BotInterviewModel(server: server)
        await model.load()
        model.go(.adjust("a"))
        await model.adjust("a", note: "ask")
        server.refusal = Offline()
        await model.accept()
        check(model.problem == .failed(.save) && !server.calls.contains("start Where is it?"), "a text not saved runs nothing")
        server.refusal = InterviewRefusal.running
        await model.start(sample)
        check(model.problem == .refused(.running) && model.work == nil, "a refusal is said and frees the screen")
    }

    @MainActor static func main() async throws {
        try contract()
        await flow()
        await writing()
        await refusals()
        if failures > 0 { exit(1) }
        print("bot interview tests passed")
    }
}
