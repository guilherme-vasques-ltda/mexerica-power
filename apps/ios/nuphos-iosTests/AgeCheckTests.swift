import Testing
@testable import nuphos_ios

@MainActor
struct AgeCheckTests {
    @Test func eachRange() {
        let policy = AgeCheckPolicy()
        #expect(policy.verdict(.range(from: nil, to: 13)) == .tooYoung)
        #expect(policy.verdict(.range(from: nil, to: nil)) == .tooYoung)
        #expect(policy.verdict(.range(from: 13, to: 16)) == .tooYoung)
        #expect(policy.verdict(.range(from: nil, to: 12)) == .tooYoung)
        #expect(policy.verdict(.range(from: 13, to: 15)) == .tooYoung)
        #expect(policy.verdict(.range(from: 16, to: 17)) == .opens)
        #expect(policy.verdict(.range(from: 16, to: 18)) == .opens)
        #expect(policy.verdict(.range(from: 18, to: nil)) == .opens)
        #expect(policy.verdict(.notRequired) == .opens)
        #expect(AgeCheckPolicy(minimumAge: 18).verdict(.range(from: 16, to: 18)) == .tooYoung)
    }

    @Test func noAnswerAndARangeThatCrossesFollowThePolicy() {
        for answer in [AgeAnswer.declined, .unavailable] {
            #expect(AgeCheckPolicy().verdict(answer) == .opens)
            #expect(AgeCheckPolicy(whenDeclined: .closes, whenUnavailable: .closes).verdict(answer) == .unconfirmed)
        }
        for answer in [AgeAnswer.range(from: 15, to: 18), .range(from: nil, to: 18), .range(from: 13, to: nil)] {
            #expect(AgeCheckPolicy().verdict(answer) == .unconfirmed)
            #expect(AgeCheckPolicy(whenRangeCrosses: .opens).verdict(answer) == .opens)
        }
    }

    @Test func theLawQuestionHasALimit() async {
        struct Failure: Error {}
        #expect(await AgeCheck.inTime(.seconds(5)) { true } == true)
        #expect(await AgeCheck.inTime(.seconds(5)) { false } == false)
        #expect(await AgeCheck.inTime(.seconds(5)) { throw Failure() } == nil)
        // Never answers, not even when cancelled.
        #expect(await AgeCheck.inTime(.milliseconds(50)) { await withUnsafeContinuation { (_: UnsafeContinuation<Bool, Never>) in } } == nil)
    }

    @Test func offNeverAsks() async {
        #expect(!AgeCheckPolicy.current.isOn)
        let check = AgeCheck(policy: AgeCheckPolicy()) { _ in
            Issue.record("Asked while off")
            return .unavailable
        }
        #expect(!check.waiting)
        await check.start()
        #expect(check.verdict == .opens)
    }

    @Test func asksUntilThereIsAnAnswerAndAgainOnRequest() async {
        var answers = [AgeAnswer.unavailable, .range(from: 13, to: 16), .range(from: 16, to: 18)]
        let check = AgeCheck(policy: AgeCheckPolicy(isOn: true)) { _ in answers.removeFirst() }
        #expect(check.waiting)
        await check.start()
        #expect(!check.waiting)
        #expect(check.verdict == .opens)
        await check.start()
        await check.start()
        #expect(answers.count == 1)
        #expect(check.verdict == .tooYoung)
        await check.check()
        #expect(check.verdict == .opens)
        #expect(!check.asking)
    }
}
