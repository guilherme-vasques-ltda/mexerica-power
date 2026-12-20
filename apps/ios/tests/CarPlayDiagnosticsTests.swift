import Foundation

@main
@MainActor
enum CarPlayDiagnosticsTests {
    static func main() async {
        precondition(CarPlayDiagnostics.report == nil)
        let blocked = CarPlayDiagnostics.begin()
        blocked.advance(.permission)
        blocked.finish(.failed(.permissionNotGranted))
        precondition(CarPlayDiagnostics.report?.contains("stage=permission\nend=permissionNotGranted") == true)

        let call = CarPlayDiagnostics.begin()
        blocked.finish(.server(.provider))
        precondition(CarPlayDiagnostics.report?.contains("stage=preflight\nend=pending") == true)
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

        print("CarPlay diagnostics tests passed")
    }
}
