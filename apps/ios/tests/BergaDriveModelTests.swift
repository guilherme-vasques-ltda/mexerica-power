import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func parse(_ json: String) -> BergaDrive? { BergaDriveModel.parse(Data(json.utf8)) }

/// What the person lets Berga do by voice in one call: read strictly, shown only when it is in force,
/// and sent only whole. Made-up ids only.
@main
enum BergaDriveModelTests {
    static func main() throws {
        let none = #"{"version":1,"actions":["task","event"],"minutes":[15,30,60]}"#
        let active = #"{"version":1,"actions":["task","event"],"minutes":[15,30,60],"active":{"teamId":"t1","bots":["b1"],"actions":["task"],"expiresAt":"2026-12-18T12:30:00.000Z","used":false}}"#
        let noon = ISO8601DateFormatter().date(from: "2026-12-18T12:00:00Z")!

        // Nothing given yet: the choices, and nothing in force.
        check(parse(none) == BergaDrive(version: 1, actions: ["task", "event"], minutes: [15, 30, 60], active: nil), "the choices are read, with nothing in force")
        check(BergaDriveModel.live(parse(none), teamId: "t1", now: noon) == nil, "nothing given is nothing in force")

        // Given: in force for its team until it lapses, by the clock and never by reading it.
        let given = parse(active)
        check(given?.active == .init(teamId: "t1", bots: ["b1"], actions: ["task"], expiresAt: noon.addingTimeInterval(1800), used: false), "what was given is read whole")
        check(BergaDriveModel.live(given, teamId: "t1", now: noon)?.bots == ["b1"], "in force for its team")
        check(BergaDriveModel.live(given, teamId: "t2", now: noon) == nil && BergaDriveModel.live(given, teamId: nil, now: noon) == nil, "another team, or none, has nothing in force")
        check(BergaDriveModel.live(given, teamId: "t1", now: noon.addingTimeInterval(1800)) == nil, "lapsed at its time")
        check(parse(active.replacingOccurrences(of: #""used":false"#, with: #""used":true"#))?.active?.used == true, "a call already took it")
        check(parse(active.replacingOccurrences(of: ".000Z", with: "Z"))?.active != nil, "a time without fractions is read too")

        // Read strictly: a wrong type anywhere is no answer.
        for wrong in [
            "", "[]", #"{"version":true,"actions":[],"minutes":[]}"#, #"{"version":1.5,"actions":[],"minutes":[]}"#,
            #"{"version":"1","actions":[],"minutes":[]}"#, #"{"version":1,"actions":"task","minutes":[15]}"#,
            #"{"version":1,"actions":["task"],"minutes":[15,"30"]}"#, #"{"version":1,"actions":["task"],"minutes":[0]}"#,
            #"{"version":1,"actions":["task"],"minutes":[true]}"#,
            active.replacingOccurrences(of: #""used":false"#, with: #""used":0"#),
            active.replacingOccurrences(of: #""teamId":"t1""#, with: #""teamId":"""#),
            active.replacingOccurrences(of: "2026-12-18T12:30:00.000Z", with: "soon"),
            active.replacingOccurrences(of: #""bots":["b1"]"#, with: #""bots":"b1""#),
            active.replacingOccurrences(of: #""active":{"#, with: #""active":[{"#).replacingOccurrences(of: "}}", with: "}]}"),
        ] {
            check(parse(wrong) == nil, "not an answer: \(wrong.prefix(60))")
        }

        // Another version of the choice is not this app's: nothing is shown as in force and nothing is offered.
        let later = parse(active.replacingOccurrences(of: #"{"version":1"#, with: #"{"version":2"#))
        check(later?.version == 2 && BergaDriveModel.live(later, teamId: "t1", now: noon) == nil, "a later version is not shown as in force")
        check(BergaDriveModel.offered(later).isEmpty && !BergaDriveModel.canGive(later, actions: ["task"], minutes: 15, understood: true), "nor offered or sent")

        // Only kinds this app can name are offered, in its own order; one the server adds later is left out.
        let more = parse(#"{"version":1,"actions":["message","event","task"],"minutes":[15]}"#)
        check(BergaDriveModel.offered(more) == ["task", "event"], "known kinds only, in this app's order")
        check(BergaDriveModel.offered(parse(#"{"version":1,"actions":["event"],"minutes":[15]}"#)) == ["event"], "a kind the server does not take is not offered")
        check(BergaDriveModel.offered(nil).isEmpty, "no answer, nothing offered")

        // Sent only whole: an action, a time the server takes, and the person's own word.
        let offer = parse(none)
        check(BergaDriveModel.canGive(offer, actions: ["task"], minutes: 30, understood: true), "whole: it can be sent")
        check(!BergaDriveModel.canGive(offer, actions: ["task"], minutes: 30, understood: false), "not without saying they understood")
        check(!BergaDriveModel.canGive(offer, actions: [], minutes: 30, understood: true), "not without an action")
        check(!BergaDriveModel.canGive(offer, actions: ["task"], minutes: nil, understood: true) && !BergaDriveModel.canGive(offer, actions: ["task"], minutes: 45, understood: true), "not without a time the server takes")
        check(!BergaDriveModel.canGive(offer, actions: ["task", "message"], minutes: 30, understood: true), "not with a kind that is not offered")
        check(!BergaDriveModel.canGive(nil, actions: ["task"], minutes: 30, understood: true), "not before the choices are read")

        // The body carries the version, the person's word, and the kinds in this app's order.
        let body = BergaDriveModel.body(bots: ["b1", "b2"], actions: ["event", "task"], minutes: 15)
        check(body["version"] as? Int == 1 && body["heard"] as? Bool == true && body["minutes"] as? Int == 15, "version, word and time")
        check(body["bots"] as? [String] == ["b1", "b2"] && body["actions"] as? [String] == ["task", "event"], "Bots and kinds")
        check(BergaDriveModel.parse(try JSONSerialization.data(withJSONObject: body)) == nil, "what is sent is not mistaken for an answer")

        check(BergaDriveModel.known.allSatisfy { BergaDriveModel.actionName($0) != $0 }, "each kind has words of its own")
        print("berga-drive-model-tests: ok")
    }
}
