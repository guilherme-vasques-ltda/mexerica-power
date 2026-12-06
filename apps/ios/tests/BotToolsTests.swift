import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private struct Failed: Error {}

private final class FakeServer: BotToolsServer {
    var offer: BotTools.Offer?
    var answer: Result<BotTools?, Error>
    var saveError: Error?
    var noTranslation = false
    var saved: [BotTools] = []

    init(offer: BotTools.Offer?, answer: Result<BotTools?, Error> = .success(BotTools())) {
        self.offer = offer
        self.answer = answer
    }

    func offer() async -> BotTools.Offer? { offer }
    func tools() async throws -> BotTools? { try answer.get() }
    func save(_ tools: BotTools) async throws -> BotTools {
        saved.append(tools)
        if let saveError { throw saveError }
        var answer = tools
        if noTranslation { answer.translation = false }
        return answer
    }
    func message(for error: Error) -> String { "failed" }
}

private func data(_ json: String) -> Data { Data(json.utf8) }

@main
enum BotToolsTests {
    static func main() async {
        // The offer: only `botTools: 1` in a version 1 transcription offer shows the card.
        check(BotTools.offer(data(#"{"transcription":{"version":1,"managed":true,"botTools":1}}"#)) == BotTools.Offer(translation: false), "botTools 1 offered, no translation")
        check(BotTools.offer(data(#"{"transcription":{"version":1,"botTools":1},"translation":{"version":1,"maxChars":10}}"#)) == BotTools.Offer(translation: true), "translation announced")
        check(BotTools.offer(data(#"{"transcription":{"version":1,"botTools":1},"translation":{"version":2}}"#)) == BotTools.Offer(translation: false), "another translation version: no switch")
        for older in ["{}", "", "<html>", #"{"transcription":{"version":1,"managed":true}}"#,
                      #"{"transcription":{"version":1,"botTools":2}}"#, #"{"transcription":{"version":2,"botTools":1}}"#,
                      #"{"error":{"code":"not_found"}}"#] {
            check(BotTools.offer(data(older)) == nil, "\(older) hides the card")
        }

        // The tools: both values or nothing; the PUT always sends both, and only them.
        check(BotTools.parse(data(#"{"tools":{"transcription":true,"translation":false,"future":1}}"#)) == BotTools(transcription: true, translation: false), "tools decode")
        check(BotTools.parse(data(#"{"tools":{"transcription":true}}"#)) == nil, "a missing value is no answer")
        check(BotTools().body == ["transcription": false, "translation": false], "both off by default, both sent")

        // An older server: nothing asked past the offer, no card.
        let old = FakeServer(offer: nil)
        let hidden = BotToolsModel(server: old)
        await hidden.load()
        check(hidden.tools == nil, "older server: no card")

        // A newer server with someone else's bot (404 reads as nil): no card.
        let other = BotToolsModel(server: FakeServer(offer: BotTools.Offer(translation: true), answer: .success(nil)))
        await other.load()
        check(other.tools == nil, "not the owner: no card")
        let broken = BotToolsModel(server: FakeServer(offer: BotTools.Offer(translation: true), answer: .failure(Failed())))
        await broken.load()
        check(broken.tools == nil, "unreadable tools: no card")

        // The owner: both start off and change apart.
        let plain = BotToolsModel(server: FakeServer(offer: BotTools.Offer(translation: false)))
        await plain.load()
        check(plain.tools == BotTools() && !plain.offersTranslation, "no translation offer: transcription switch only")
        let server = FakeServer(offer: BotTools.Offer(translation: true))
        let model = BotToolsModel(server: server)
        await model.load()
        check(model.tools == BotTools() && model.offersTranslation, "both start off")
        await model.set { $0.transcription = true }
        check(model.tools == BotTools(transcription: true, translation: false) && server.saved.last == model.tools, "transcription alone")

        // A failed save puts the switch back and says why.
        server.saveError = Failed()
        await model.set { $0.translation = true }
        check(model.tools == BotTools(transcription: true, translation: false) && model.error == "failed", "failed save: back to before")
        check(server.saved.last?.body == ["transcription": true, "translation": true], "the PUT carried both values")

        // The server's answer wins: no translation configured turns it back off.
        server.saveError = nil
        server.noTranslation = true
        await model.set { $0.translation = true }
        check(model.tools == BotTools(transcription: true, translation: false) && model.error == nil, "the server's answer wins")
        print("bot tools tests passed")
    }
}
