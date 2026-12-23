import Foundation

@main
enum OutsideCheckTests {
    static func check(_ passed: Bool, _ what: String) {
        guard passed else { print("FAILED: \(what)"); exit(1) }
    }

    static func data(_ json: String) -> Data { Data(json.utf8) }

    static func key(_ provider: String, status: String = "ok", problem: String? = nil) -> String {
        let said = problem.map { #","problem":"\#($0)""# } ?? ""
        return #"{"provider":"\#(provider)","last4":"1234","status":"\#(status)","checkedAt":"2026-12-22T00:00:00.000Z"\#(said)}"#
    }

    static func state(_ enabled: String, _ keys: String...) -> OutsideCheckState? {
        OutsideCheckState.parse(data(#"{"enabled":\#(enabled),"keys":[\#(keys.joined(separator: ","))]}"#))
    }

    static func main() {
        offer()
        answers()
        problems()
        refusals()
        signals()
        print("Outside check and outside signals passed")
    }

    static func offer() {
        check(OutsideCheckState.readsPerDay(data(#"{"outsideCheck":{"readsPerDay":2000}}"#)) == 2000, "an offer says how many texts a day")
        for old in ["{}", #"{"outsideCheck":null}"#, #"{"outsideCheck":{}}"#, #"{"outsideCheck":{"readsPerDay":0}}"#,
                    #"{"outsideCheck":{"readsPerDay":"2000"}}"#, #"{"outsideCheck":{"readsPerDay":true}}"#, "<html>", ""] {
            check(OutsideCheckState.readsPerDay(data(old)) == nil, "nothing new shows for \(old)")
        }
    }

    static func answers() {
        let off = state("false")
        check(off?.enabled == false && off?.keys.isEmpty == true && off?.works("google") == false, "off and without keys")
        let on = state("true", key("google"), key("openai"))
        check(on?.enabled == true && on?.works("google") == true && on?.works("openai") == true && on?.problems.isEmpty == true, "on with both keys")
        check(state("true", key("google"), key("xai"))?.keys.map(\.provider) == ["google"], "another provider's key is left out")
        for broken in ["", "[]", "{}", #"{"enabled":true}"#, #"{"enabled":1,"keys":[]}"#, #"{"enabled":"true","keys":[]}"#, #"{"enabled":true,"keys":[{"provider":"google"}]}"#] {
            check(OutsideCheckState.parse(data(broken)) == nil, "a broken answer is never shown as off: \(broken)")
        }
    }

    static func problems() {
        check(state("true", key("google", problem: "refused"))?.problems == ["google": .refused], "a refused key")
        check(state("true", key("google", status: "invalid"))?.problems == ["google": .refused], "a key that stopped working")
        check(state("true", key("google"), key("openai", problem: "limit"))?.problems == ["openai": .limit], "no credit left")
        check(state("true", key("google", problem: "from_a_newer_server"))?.problems.isEmpty == true, "an unknown problem says nothing")
    }

    static func refusals() {
        check(OutsideCheckState.problem("outside_check_needs_key") == "Save a working Google key first.", "it asks for the key it needs")
        for unknown in [nil, "", "Room not found"] {
            check(OutsideCheckState.problem(unknown) == "Could not change the hidden order check", "the server's own words never show")
        }
    }

    static func signals() {
        func read(_ values: [String]) -> [OutsideSignal] { OutsideSignal.read(.array(values.map { .string($0) })) }
        check(read(["model_check", "from_a_newer_server", "override"]) == [.override, .modelCheck], "known reasons, in Desktop's order")
        check(read(["from_a_newer_server"]).isEmpty && OutsideSignal.read(nil).isEmpty && OutsideSignal.read(.string("override")).isEmpty, "nothing to say")
        check(read(OutsideSignal.allCases.map(\.rawValue)) == OutsideSignal.allCases, "every reason survives being stored and read again")
        check(OutsideSignal.read(OutsideSignal.json([.hiddenText])) == [.hiddenText], "what is sent back is what was read")
        check(Set(OutsideSignal.allCases.map(\.reason)).count == OutsideSignal.allCases.count, "each reason has its own words")
    }
}
