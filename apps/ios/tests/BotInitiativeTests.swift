import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private struct Failed: Error {}

private final class FakeServer: BotInitiativeServer {
    var answer: Result<BotInitiative?, Error>
    var saveError: Error?
    var saved: [Bool] = []

    init(_ answer: Result<BotInitiative?, Error>) { self.answer = answer }

    func read() async throws -> BotInitiative? { try answer.get() }
    func save(enabled: Bool) async throws -> BotInitiative {
        saved.append(enabled)
        if let saveError { throw saveError }
        return decode(sent(enabled: enabled))!
    }
}

/// The body of the server's `presentInitiative` (apps/backend/src/mexerica/bot-initiative/routes.ts).
private func sent(available: Bool = true, enabled: Bool = false, turnedOffAt: String = "null", quietEnd: Int = 480) -> String {
    #"{"version":1,"available":\#(available),"enabled":\#(enabled),"quietStart":1320,"quietEnd":\#(quietEnd),"timeZone":null,"#
        + #""turnedOffAt":\#(turnedOffAt),"limits":{"perBot":4,"perPerson":6,"asksPerBot":4,"ignored":3},"decisions":[],"future":1}"#
}

/// While the account is being deleted, from a server that says so.
private let deleting = sent(available: false, enabled: true).replacingOccurrences(of: #""version":1"#, with: #""version":1,"deletionPending":true"#)

private func decode(_ json: String) -> BotInitiative? { try? JSONDecoder().decode(BotInitiative.self, from: Data(json.utf8)) }

@main
enum BotInitiativeTests {
    static func main() async {
        let off = decode(sent())!
        check(!off.enabled && off.canChange && !off.hasQuietHours && off.limits.perBot == 4 && off.limits.perPerson == 6, "starts off")
        check(decode(sent(turnedOffAt: #""2026-12-23T10:00:00.000Z""#))?.turnedOffAt != nil, "says when it gave up")
        for broken in ["{}", "", "<html>", #"{"available":true,"enabled":"no"}"#] {
            check(decode(broken) == nil, "\(broken) is no answer, never off")
        }
        check(decode(sent(available: false))!.canChange == false, "without a private chat it cannot be turned on")
        check(decode(sent(available: false, enabled: true))!.canChange, "one already on can still be turned off")
        check(decode(deleting)!.deletionPending == true && decode(deleting)!.canChange, "an account being deleted is said, and it can be turned off")
        check(decode(sent())!.deletionPending == nil, "a server that does not say is read as before")
        check(decode(sent(enabled: true))!.hasQuietHours && !decode(sent(enabled: true, quietEnd: 1320))!.hasQuietHours, "same start and end: no quiet hours")

        // An older server, or someone else's Bot: no card, and no error.
        let old = BotInitiativeModel(server: FakeServer(.success(nil)))
        await old.load()
        check(old.choice == nil && !old.unread, "older server: no card")
        await old.set(true)
        check(old.choice == nil, "nothing to change on an older server")

        // An unreadable answer is said, and trying again recovers.
        let shaky = FakeServer(.failure(Failed()))
        let retried = BotInitiativeModel(server: shaky)
        await retried.load()
        check(retried.choice == nil && retried.unread, "a failure is said, never shown as off")
        shaky.answer = .success(off)
        await retried.load()
        check(retried.choice == off && !retried.unread, "trying again shows it")

        let server = FakeServer(.success(off))
        let model = BotInitiativeModel(server: server)
        await model.load()
        await model.set(true)
        check(model.choice?.enabled == true && server.saved == [true] && !model.failed, "turned on")
        server.saveError = Failed()
        await model.set(false)
        check(model.choice?.enabled == true && model.failed && !model.busy, "a refused save puts the switch back")
        server.saveError = nil
        await model.set(false)
        check(model.choice?.enabled == false && !model.failed, "turned off")
        print("bot initiative tests passed")
    }
}
