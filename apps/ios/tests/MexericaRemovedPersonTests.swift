import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func json(_ text: String) -> JSONValue? { try? JSONDecoder().decode(JSONValue.self, from: Data(text.utf8)) }

/// A removed person (MEP-1272): the app's label, never the server's English name; an older
/// server sends no flag and the name is kept.
@main
enum MexericaRemovedPersonTests {
    static func main() throws {
        let removed = json(#"{"type":"user","id":"u1","displayName":"Removed person","removed":true}"#)
        check(MexericaRemovedPerson.isRemoved(removed), "a removed sender is removed")
        check(MexericaRemovedPerson.name(removed) == MexericaRemovedPerson.label, "a removed sender shows the app's label")

        let ada = json(#"{"type":"user","id":"u2","displayName":"Ada","avatarURL":"https://lh3.googleusercontent.com/a"}"#)
        check(!MexericaRemovedPerson.isRemoved(ada), "a sender without the flag is not removed")
        check(MexericaRemovedPerson.name(ada) == "Ada", "a sender without the flag keeps its name")

        for text in [#"{"displayName":"Ada","removed":false}"#, #"{"displayName":"Ada","removed":"true"}"#, #"{"displayName":"Ada","removed":1}"#] {
            check(!MexericaRemovedPerson.isRemoved(json(text)), "only an exact true removes: \(text)")
            check(MexericaRemovedPerson.name(json(text)) == "Ada", "only an exact true renames: \(text)")
        }
        check(MexericaRemovedPerson.name(nil) == nil, "no sender, no name")
        print("Removed person tests passed")
    }
}
