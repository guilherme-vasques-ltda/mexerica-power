import Foundation
import Observation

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
        precondition(CarPlayDiagnostics.report == nil)
        let blocked = CarPlayDiagnostics.begin()
        let finishedChanges = ReportChanges()
        withObservationTracking { _ = CarPlayDiagnostics.report } onChange: { finishedChanges.changed() }
        blocked.advance(.permission)
        blocked.frame(.captured)
        precondition(CarPlayDiagnostics.report == nil && finishedChanges.value == 0)
        blocked.finish(.failed(.permissionNotGranted))
        precondition(finishedChanges.value == 1)
        precondition(CarPlayDiagnostics.report?.contains("stage=permission\nend=permissionNotGranted") == true)

        let startedChanges = ReportChanges()
        withObservationTracking { _ = CarPlayDiagnostics.report } onChange: { startedChanges.changed() }
        let stale = CarPlayDiagnostics.begin()
        precondition(CarPlayDiagnostics.report == nil && startedChanges.value == 1)
        let call = CarPlayDiagnostics.begin()
        stale.finish(.server(.provider))
        precondition(CarPlayDiagnostics.report == nil)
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
        let report = CarPlayDiagnostics.report
        precondition(report == """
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
        precondition(CarPlayDiagnostics.report == report)

        let next = CarPlayDiagnostics.begin()
        next.advance(.ready)
        next.finish(.server(.init(code: "provider")), at: .server)
        precondition(CarPlayDiagnostics.report?.contains("stage=server\nend=provider") == true)
        let unknown = CarPlayDiagnostics.begin()
        unknown.finish(.server(.init(code: "private text from a future server")), at: .server)
        precondition(CarPlayDiagnostics.report?.contains("stage=server\nend=unknown") == true)
        precondition(CarPlayDiagnostics.report?.contains("private text") == false)
        precondition(CarPlayDiagnostics.report?.contains("micCaptured=0 micSent=0 audioReceived=0 audioPlayed=0") == true)
        precondition(CarPlayDiagnostics.report?.contains("micSignal=0") == true)
        let disconnected = CarPlayDiagnostics.begin()
        disconnected.advance(.live)
        disconnected.finish(.disconnected, at: .local)
        precondition(CarPlayDiagnostics.report?.contains("stage=local\nend=disconnected") == true)

        print("CarPlay diagnostics tests passed")
    }
}
