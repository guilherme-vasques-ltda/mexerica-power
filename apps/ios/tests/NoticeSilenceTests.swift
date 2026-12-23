import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func answer(_ until: String) -> JSONValue? {
    try? JSONDecoder().decode(JSONValue.self, from: Data(#"{"version":1,"silencedUntil":\#(until)}"#.utf8))
}

/// Do not disturb: what the server's answer means, and what the row does when it cannot reach it.
@main
enum NoticeSilenceTests {
    struct Offline: Error {}

    static func main() async {
        contract()
        await model()
        print("Notice silence tests passed")
    }

    static func contract() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let hour = now.addingTimeInterval(3_600)
        let iso = hour.formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true))
        check(NoticeSilence.parse(answer("\"\(iso)\"")) == .until(hour), "reads the server's date")
        check(NoticeSilence.parse(answer("\"manual\"")) == .byHand, "reads until turned off")
        check(NoticeSilence.parse(answer("null")) == .off, "null is off")
        check(NoticeSilence.parse(answer("\"soon\"")) == .off, "an unreadable value is off")
        check(NoticeSilence.parse(nil) == .off, "no body is off")
        check(NoticeSilence.until(hour).active(at: now) == .until(hour), "a future end is in force")
        check(NoticeSilence.until(hour).active(at: hour) == .off, "an end that passed is off")
        check(NoticeSilence.until(now.addingTimeInterval(26 * 3_600)).active(at: now) == .off, "over 25 hours is off")
        check(NoticeSilence.byHand.active(at: .distantFuture) == .byHand, "by hand never ends alone")

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Sao_Paulo")!
        for (from, day) in [(7, 1), (8, 2), (23, 2)] {
            let start = calendar.date(from: DateComponents(year: 2027, month: 3, day: 1, hour: from))!
            let end = NoticeSilence.morning(after: start, calendar: calendar)!
            check(calendar.dateComponents([.day, .hour, .minute], from: end) == DateComponents(day: day, hour: 8, minute: 0),
                  "from \(from):00 the morning is 8:00 on day \(day)")
        }
    }

    @MainActor static func model() async {
        let model = NoticeSilenceModel()
        await model.load { _ in throw NoticeSilenceModel.MissingRoute() }
        check(model.silence == nil && model.failure == nil, "an older server hides the row")
        await model.load { _ in throw Offline() }
        check(model.silence == nil && model.failure == .load, "offline offers to try again")
        await model.load { _ in answer("null") }
        check(model.silence == .off && model.failure == nil, "off once loaded")

        var asked: [NoticeSilence.Choice?] = []
        let saved = await model.choose(.manual) { asked.append($0); return answer("\"manual\"") }
        check(asked == [.manual] && saved == .byHand && model.silence == .byHand, "keeps what the server saved")
        let failed = await model.choose(.off) { _ in throw Offline() }
        check(failed == nil && model.silence == .byHand && model.failure == .save, "a failed change keeps the silence")

        let end = Date.now.addingTimeInterval(3_600)
        let iso = end.formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true))
        _ = await model.choose(.oneHour) { _ in answer("\"\(iso)\"") }
        model.refresh(now: end.addingTimeInterval(1))
        check(model.silence == .off && !model.saving, "it turns itself back when it ends")
    }
}
