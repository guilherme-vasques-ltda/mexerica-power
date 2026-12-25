import Foundation
import Observation

@MainActor
enum LaunchCache {
    static func accountKey(_ token: String) -> String { String(token.hashValue) }
}

private nonisolated final class ReportChanges: @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0

    var value: Int { lock.withLock { count } }
    func changed() { lock.withLock { count += 1 } }
}

@main
@MainActor
enum LiveCallDiagnosticsTests {
    static func main() async {
        let token = "test-session-one"
        let other = "test-session-two"
        func report() -> String? { LiveCallDiagnostics.report(for: token) }
        func begin(_ origin: LiveCallAttempt.Origin = .phone) -> LiveCallAttempt {
            LiveCallDiagnostics.begin(for: token, origin: origin)
        }
        precondition(report() == nil)
        let blocked = begin()
        let finishedChanges = ReportChanges()
        withObservationTracking { _ = report() } onChange: { finishedChanges.changed() }
        blocked.advance(.permission)
        blocked.frame(.captured)
        precondition(report() == nil && finishedChanges.value == 0)
        blocked.finish(.failed(.permissionNotGranted))
        precondition(finishedChanges.value == 1)
        precondition(report()?.contains("origin=phone\nstage=permission\nend=permissionNotGranted") == true)
        precondition(LiveCallDiagnostics.report(for: other) == nil && LiveCallDiagnostics.report(for: nil) == nil)
        precondition(report()?.contains(token) == false)

        let startedChanges = ReportChanges()
        withObservationTracking { _ = report() } onChange: { startedChanges.changed() }
        let stale = begin()
        precondition(report() == nil && startedChanges.value == 1)
        let call = begin()
        stale.finish(.server(.provider))
        precondition(report() == nil)
        call.advance(.post)
        call.advance(.socket)
        call.advance(.ready)
        call.advance(.audio)
        call.route(.init(inputs: [.carAudio], outputs: [.carAudio]))
        call.path(.wifi)
        call.advance(.live)
        call.advance(.ready)
        let events: [LiveCallAttempt.Frame] = [.captured, .sent, .received, .played]
        precondition(call.needsInputSignal && call.needsCaptureSignal)
        call.observedCaptureSignal()
        await withTaskGroup(of: Void.self) { group in
            for event in events {
                group.addTask {
                    for index in 0..<20 { call.frame(event, signal: index == 5) }
                }
            }
        }
        precondition(!call.needsInputSignal && !call.needsCaptureSignal)
        call.frame(.silenceSent)
        call.route(.init(inputs: [.builtIn], outputs: [.builtIn]))
        call.finish(.failed(.configurationChanged), at: .route)
        let completed = report()
        let timed = completed?.split(separator: "\n").last { $0.hasPrefix("msAt=") }.map(String.init) ?? ""
        #if targetEnvironment(simulator)
        let environment = "simulator"
        #elseif os(iOS)
        let environment = "device"
        #else
        let environment = "unknown"
        #endif
        // How long each stage took from the tap, in the order reached, and when the voice was first heard.
        let marks = timed.dropFirst(5).split(separator: ",").map { $0.split(separator: ":") }
        precondition(marks.map { String($0[0]) } == ["post", "socket", "ready", "audio", "live", "voice"])
        let took = marks.compactMap { Int($0[1]) }
        precondition(took.count == marks.count && took == took.sorted())
        precondition(completed == """
            live-call/v1
            origin=phone
            stage=route
            end=configurationChanged
            previousStage=live
            environment=\(environment)
            devicePath=wifi
            input=carAudio output=carAudio
            lastInput=builtIn lastOutput=builtIn
            micCaptured=20 micSent=20 audioReceived=20 audioPlayed=20
            echoSilenceSent=1
            captureSignal=1 micSignal=1 micSentSignal=1
            audioSignal=1 audioPlayedSignal=1
            \(timed)
            """)
        call.frame(.sent)
        call.finish(.local)
        precondition(report() == completed)

        let echo = begin(.carPlay)
        echo.route(.init(inputs: [.builtIn], outputs: [.carAudio]))
        echo.observedCaptureSignal()
        echo.frame(.captured)
        echo.frame(.silenceSent, signal: true)
        echo.frame(.received, signal: true)
        echo.finish(.failed(.inputConverter), at: .recovery)
        precondition(report()?.contains("origin=carPlay\nstage=recovery\nend=inputConverter") == true)
        precondition(report()?.contains("micCaptured=1 micSent=0 audioReceived=1 audioPlayed=0") == true)
        precondition(report()?.contains("captureSignal=1 micSignal=0 micSentSignal=0") == true)
        precondition(report()?.contains("audioSignal=1 audioPlayedSignal=0") == true)

        let phone = begin()
        phone.route(.init(inputs: [.builtIn], outputs: [.bluetooth]))
        phone.frame(.captured, signal: true)
        phone.frame(.received)
        phone.finish(.failed(.missingTap), at: .audio)
        precondition(report()?.contains("origin=phone\nstage=audio\nend=missingTap") == true)
        precondition(report()?.contains("input=builtIn output=bluetooth") == true)
        precondition(report()?.contains("micSignal=1 micSentSignal=0") == true)
        precondition(report()?.contains("audioSignal=0 audioPlayedSignal=0") == true)

        let next = begin()
        next.advance(.ready)
        next.finish(.server(.init(code: "provider")), at: .server)
        precondition(report()?.contains("stage=server\nend=provider") == true)
        let unknown = begin()
        unknown.finish(.server(.init(code: "private text from a future server")), at: .server)
        precondition(report()?.contains("stage=server\nend=unknown") == true)
        precondition(report()?.contains("private text") == false)
        precondition(report()?.contains("micCaptured=0 micSent=0 audioReceived=0 audioPlayed=0") == true)
        precondition(report()?.contains("micSignal=0") == true)
        let disconnected = begin(.carPlay)
        disconnected.advance(.live)
        disconnected.finish(.disconnected, at: .local)
        precondition(report()?.contains("stage=local\nend=disconnected") == true)
        LiveCallDiagnostics.sessionChanged(to: token)
        precondition(report() != nil)
        LiveCallDiagnostics.sessionChanged(to: other)
        LiveCallDiagnostics.sessionChanged(to: token)
        precondition(report() == nil, "switching back must not recover a report")
        let signedOut = begin()
        LiveCallDiagnostics.sessionChanged(to: nil)
        signedOut.finish(.local, at: .local)
        precondition(report() == nil, "late completion after sign-out must not publish")

        print("Live call diagnostics tests passed")
    }
}
