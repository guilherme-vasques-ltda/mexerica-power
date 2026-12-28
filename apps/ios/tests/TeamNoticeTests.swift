import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private struct Failed: Error {}

private func answer(_ text: String, _ revision: String = "one", in seconds: TimeInterval = 3600, version: Int = 1) -> Data {
    let until = Date.now.addingTimeInterval(seconds).formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true))
    return Data(#"{"version":\#(version),"maxChars":200,"notice":{"text":"\#(text)","until":"\#(until)","revision":"\#(revision)"}}"#.utf8)
}

@main
enum TeamNoticeTests {
    static func main() async {
        check(TeamNotice.parse(answer("Oi <b>"))?.text == "Oi <b>", "reads the text as it is")
        check(TeamNotice.parse(Data(#"{"version":1,"maxChars":200,"notice":{"text":"Oi","until":"2999-12-30T02:59:59.999Z","revision":"r"}}"#.utf8)) != nil,
              "reads the server's date")
        for body in [Data("{}".utf8), Data("<html>".utf8), Data(#"{"version":1,"maxChars":200,"notice":null}"#.utf8),
                     answer("Oi", version: 2), answer(""), answer("Oi", in: -1)] {
            check(TeamNotice.parse(body) == nil, "\(String(decoding: body, as: UTF8.self)) shows nothing")
        }

        var closed: String?
        var body: Data? = answer("Oi")
        let read: () async throws -> Data = { if let body { return body } else { throw Failed() } }
        let model = TeamNoticeModel(read: read, closed: { closed }, close: { closed = $0 })
        await model.load()
        check(model.notice?.text == "Oi", "shows it")
        body = nil
        await model.load()
        check(model.notice?.text == "Oi", "a failure keeps the screen")
        model.dismiss()
        check(model.notice == nil && closed == "one", "closes on this device")
        body = answer("Oi")
        await model.load()
        check(model.notice == nil, "stays closed")
        body = answer("Voltamos segunda", "two")
        await model.load()
        check(model.notice?.text == "Voltamos segunda", "another notice shows again")

        body = nil
        let old = TeamNoticeModel(read: read, closed: { nil }, close: { _ in })
        await old.load()
        check(old.notice == nil, "an older server shows nothing")
        print("Team notice tests passed")
    }
}
