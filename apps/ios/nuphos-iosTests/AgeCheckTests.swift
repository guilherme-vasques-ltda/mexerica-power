import Testing
@testable import nuphos_ios

@MainActor
struct AgeCheckTests {
    @Test func eachRange() {
        let policy = AgeCheckPolicy()
        #expect(policy.verdict(.from(nil)) == .tooYoung)
        #expect(policy.verdict(.from(13)) == .tooYoung)
        #expect(policy.verdict(.from(16)) == .opens)
        #expect(policy.verdict(.from(18)) == .opens)
        #expect(policy.verdict(.notRequired) == .opens)
        #expect(AgeCheckPolicy(minimumAge: 18).verdict(.from(16)) == .tooYoung)
    }

    @Test func noAnswerFollowsThePolicy() {
        for answer in [AgeAnswer.declined, .unavailable] {
            #expect(AgeCheckPolicy().verdict(answer) == .opens)
            #expect(AgeCheckPolicy(whenDeclined: .closes, whenUnavailable: .closes).verdict(answer) == .unconfirmed)
        }
    }

    @Test func offNeverAsks() async {
        #expect(!AgeCheckPolicy.current.isOn)
        let check = AgeCheck(policy: AgeCheckPolicy()) { _ in
            Issue.record("Asked while off")
            return .from(nil)
        }
        await check.start()
        #expect(check.verdict == .opens)
    }

    @Test func asksOncePerLaunchAndAgainOnRequest() async {
        var answers = [AgeAnswer.from(13), .from(16)]
        let check = AgeCheck(policy: AgeCheckPolicy(isOn: true)) { _ in answers.removeFirst() }
        await check.start()
        await check.start()
        #expect(answers.count == 1)
        #expect(check.verdict == .tooYoung)
        await check.check()
        #expect(check.verdict == .opens)
        #expect(!check.asking)
    }
}
