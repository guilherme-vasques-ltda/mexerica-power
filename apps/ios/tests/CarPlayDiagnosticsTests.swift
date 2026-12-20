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
enum CarPlayDiagnosticsTests {
    static func main() async {
        let token = "test-session-one"
        let other = "test-session-two"
        func report() -> String? { CarPlayDiagnostics.report(for: token) }
        precondition(report() == nil)
        let blocked = CarPlayDiagnostics.begin(for: token)
        let finishedChanges = ReportChanges()
        withObservationTracking { _ = report() } onChange: { finishedChanges.changed() }
        blocked.advance(.permission)
        blocked.frame(.captured)
        precondition(report() == nil && finishedChanges.value == 0)
        blocked.finish(.failed(.permissionNotGranted))
        precondition(finishedChanges.value == 1)
        precondition(report()?.contains("stage=permission\nend=permissionNotGranted") == true)
        precondition(CarPlayDiagnostics.report(for: other) == nil && CarPlayDiagnostics.report(for: nil) == nil)
        precondition(report()?.contains(token) == false)

        let startedChanges = ReportChanges()
        withObservationTracking { _ = report() } onChange: { startedChanges.changed() }
        let stale = CarPlayDiagnostics.begin(for: token)
        precondition(report() == nil && startedChanges.value == 1)
        let call = CarPlayDiagnostics.begin(for: token)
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
        let events: [CarPlayAttempt.Frame] = [.captured, .sent, .received, .played]
        precondition(call.needsInputSignal)
        await withTaskGroup(of: Void.self) { group in
            for event in events {
                group.addTask {
                    for index in 0..<20 { call.frame(event, inputSignal: index == 5) }
                }
            }
        }
        precondition(!call.needsInputSignal)
        call.frame(.silenceSent)
        call.route(.init(inputs: [.builtIn], outputs: [.builtIn]))
        call.finish(.failed(.configurationChanged), at: .route)
        let completed = report()
        precondition(completed == """
            carplay/v1
            stage=route
            end=configurationChanged
            previousStage=live
            devicePath=wifi
            input=carAudio output=carAudio
            lastInput=builtIn lastOutput=builtIn
            micCaptured=20 micSent=20 audioReceived=20 audioPlayed=20
            echoSilenceSent=1 micSignal=1
            """)
        call.frame(.sent)
        call.finish(.local)
        precondition(report() == completed)

        let next = CarPlayDiagnostics.begin(for: token)
        next.advance(.ready)
        next.finish(.server(.init(code: "provider")), at: .server)
        precondition(report()?.contains("stage=server\nend=provider") == true)
        let unknown = CarPlayDiagnostics.begin(for: token)
        unknown.finish(.server(.init(code: "private text from a future server")), at: .server)
        precondition(report()?.contains("stage=server\nend=unknown") == true)
        precondition(report()?.contains("private text") == false)
        precondition(report()?.contains("micCaptured=0 micSent=0 audioReceived=0 audioPlayed=0") == true)
        precondition(report()?.contains("micSignal=0") == true)
        let disconnected = CarPlayDiagnostics.begin(for: token)
        disconnected.advance(.live)
        disconnected.finish(.disconnected, at: .local)
        precondition(report()?.contains("stage=local\nend=disconnected") == true)
        CarPlayDiagnostics.sessionChanged(to: token)
        precondition(report() != nil)
        CarPlayDiagnostics.sessionChanged(to: other)
        CarPlayDiagnostics.sessionChanged(to: token)
        precondition(report() == nil, "switching back must not recover a report")
        let signedOut = CarPlayDiagnostics.begin(for: token)
        CarPlayDiagnostics.sessionChanged(to: nil)
        signedOut.finish(.local, at: .local)
        precondition(report() == nil, "late completion after sign-out must not publish")

        print("CarPlay diagnostics tests passed")
    }
}
