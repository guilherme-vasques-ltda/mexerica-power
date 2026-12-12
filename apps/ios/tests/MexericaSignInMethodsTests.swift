import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private typealias Methods = MexericaSignInMethods

private func links(_ text: String) throws -> Methods.Links { try JSONDecoder().decode(Methods.Links.self, from: Data(text.utf8)) }

@main
enum MexericaSignInMethodsTests {
    static func main() throws {
        // Only a server that announces account links gets the list; any other answer keeps the old page.
        check(Methods.offered(header: "1"), "announced")
        check(!Methods.offered(header: nil) && !Methods.offered(header: "0") && !Methods.offered(header: ""), "not announced")

        // The current server: removal is offered for what is linked.
        let current = try links(#"{"providers":[{"provider":"google","name":"Google","linked":true},{"provider":"apple","name":"Apple","linked":false},{"provider":"oidc","name":"Logto","linked":true}],"unlink":true}"#)
        check(current.providers.map(\.provider) == ["google", "apple", "oidc"], "every provider listed")
        check(current.removable(current.providers[0]) && current.removable(current.providers[2]), "linked ones can be removed")
        check(!current.removable(current.providers[1]), "an unlinked one is connected, not removed")

        // A server from before removal (MEP-388) sends no `unlink`: connect only, never DELETE.
        let older = try links(#"{"providers":[{"provider":"google","name":"Google","linked":true}]}"#)
        check(!older.unlink && !older.removable(older.providers[0]), "no removal without unlink")

        // A newer server with a field or provider this build does not know still reads; a malformed name is dropped.
        let newer = try links(#"{"providers":[{"provider":"github","name":"GitHub","linked":false,"extra":1},{"provider":"../x","name":"X","linked":false}],"unlink":true,"more":[]}"#)
        check(newer.providers.map(\.provider) == ["github"], "unknown provider kept, unsafe path segment dropped")
        let empty = try links(#"{"providers":[],"unlink":true}"#)
        check(empty.providers.isEmpty, "server without email sign-in offers nothing")

        check(Methods.path("google") == "social/account-links/google", "remove path")
        check(Methods.path("apple", "start") == "social/account-links/apple/start", "start path")
        check(Methods.path("oidc", "complete") == "social/account-links/oidc/complete", "complete path")

        // The browser's return counts only for this attempt, and only with a code.
        check(Methods.code(from: ["code": "c1", "state": "s1"], expectedState: "s1") == "c1", "code accepted")
        check(Methods.code(from: ["code": "c1", "state": "other"], expectedState: "s1") == nil, "other attempt refused")
        check(Methods.code(from: ["code": "c1"], expectedState: "s1") == nil, "missing state refused")
        check(Methods.code(from: ["code": "", "state": "s1"], expectedState: "s1") == nil, "empty code refused")
        check(Methods.code(from: ["code": "c1", "state": "s1", "error": "sign_in_failed"], expectedState: "s1") == nil, "error refused")

        // A change that needs a recent sign-in asks for one; everything else is a plain failure.
        check(Methods.failure(NuphosAPI.Failure.signInRequired) == .signInAgain, "reauth_required sign_in")
        check(Methods.failure(NuphosAPI.Failure.sessionRequired) == .signInAgain, "session_required")
        check(Methods.failure(NuphosAPI.Failure.http(409, message: "last_sign_in_method", serverCode: nil)) == .failed, "409")
        check(Methods.failure(NuphosAPI.Failure.http(404, message: nil, serverCode: nil)) == .failed, "404")
        check(Methods.failure(Methods.Failure.cancelled) == .cancelled, "cancelled stays quiet")
        check(Methods.failure(URLError(.timedOut)) == .failed, "network")

        print("MexericaSignInMethodsTests passed")
    }
}
