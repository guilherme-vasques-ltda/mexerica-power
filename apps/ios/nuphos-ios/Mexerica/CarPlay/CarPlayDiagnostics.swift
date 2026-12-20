import Foundation

#if ((os(iOS) && canImport(CarPlay)) || CARPLAY_DIAGNOSTICS_TEST) && !NUPHOS_SHARE_EXTENSION
@MainActor
enum CarPlayDiagnostics {
    private static var latest: CarPlayAttempt?

    static var report: String? { latest?.report }

    static func begin() -> CarPlayAttempt {
        let attempt = CarPlayAttempt()
        latest = attempt
        return attempt
    }
}
#endif

nonisolated final class CarPlayAttempt: @unchecked Sendable {
    enum Stage: String, CaseIterable {
        case preflight, permission, post, socket, ready, audio, live, interruption, route, local, server
    }

    enum Failure: String {
        case signedOut, unavailable, notSetUp, noComputer, consent, screenUnavailable
        case permissionNotGranted, permissionDenied, transport, timeout, provider, protocolMismatch, refused
        case audioSetup, interrupted, routeChanged, routeUnavailable, configurationChanged
    }

    enum ServerReason: String {
        case silence, goodbye, limit, hangup, dropped, provider, key, busy, `protocol`, server, consent, connection, unknown

        init(code: String) { self = Self(rawValue: code) ?? .unknown }
    }

    enum End {
        case local
        case failed(Failure)
        case server(ServerReason)

        var code: String {
            switch self {
            case .local: "local"
            case .failed(let reason): reason.rawValue
            case .server(let reason): reason.rawValue
            }
        }
    }

    enum Port: String { case carAudio, builtIn, bluetooth, wired, usb, airPlay, other }
    enum Path: String { case wifi, cellular, wired, multiple, unavailable, other }
    enum Frame { case captured, sent, silenceSent, received, played }

    struct Route: Equatable {
        var inputs: [Port]
        var outputs: [Port]

        var input: String { inputs.isEmpty ? "none" : inputs.map(\.rawValue).joined(separator: ",") }
        var output: String { outputs.isEmpty ? "none" : outputs.map(\.rawValue).joined(separator: ",") }
    }

    private struct Snapshot {
        var stage: Stage = .preflight
        var previousStage: Stage?
        var end: End?
        var path: Path?
        var route: Route?
        var lastRoute: Route?
        var captured = 0
        var inputSignal = false
        var sent = 0
        var silenceSent = 0
        var received = 0
        var played = 0
    }

    private let lock = NSLock()
    private var snapshot = Snapshot()

    func advance(_ stage: Stage) {
        lock.withLock {
            guard snapshot.end == nil,
                  let current = Stage.allCases.firstIndex(of: snapshot.stage),
                  let next = Stage.allCases.firstIndex(of: stage), next > current else { return }
            snapshot.stage = stage
        }
    }

    func finish(_ end: End, at stage: Stage? = nil) {
        lock.withLock {
            guard snapshot.end == nil else { return }
            if let stage, stage != snapshot.stage {
                snapshot.previousStage = snapshot.stage
                snapshot.stage = stage
            }
            snapshot.end = end
        }
    }

    func path(_ path: Path) {
        lock.withLock { if snapshot.end == nil { snapshot.path = path } }
    }

    func route(_ route: Route) {
        lock.withLock {
            guard snapshot.end == nil else { return }
            if snapshot.route == nil { snapshot.route = route }
            snapshot.lastRoute = route
        }
    }

    var needsInputSignal: Bool { lock.withLock { snapshot.end == nil && !snapshot.inputSignal } }

    func frame(_ frame: Frame, inputSignal: Bool = false) {
        lock.withLock {
            guard snapshot.end == nil else { return }
            switch frame {
            case .captured:
                snapshot.captured += 1
                snapshot.inputSignal = snapshot.inputSignal || inputSignal
            case .sent: snapshot.sent += 1
            case .silenceSent: snapshot.silenceSent += 1
            case .received: snapshot.received += 1
            case .played: snapshot.played += 1
            }
        }
    }

    var report: String {
        let sample = lock.withLock { snapshot }
        var lines = ["carplay/v1", "stage=\(sample.stage.rawValue)", "end=\(sample.end?.code ?? "pending")"]
        if let previous = sample.previousStage { lines.append("previousStage=\(previous.rawValue)") }
        lines.append("devicePath=\(sample.path?.rawValue ?? "unknown")")
        if let route = sample.route { lines.append("input=\(route.input) output=\(route.output)") }
        if let route = sample.lastRoute, route != sample.route {
            lines.append("lastInput=\(route.input) lastOutput=\(route.output)")
        }
        lines.append("micCaptured=\(sample.captured) micSent=\(sample.sent) audioReceived=\(sample.received) audioPlayed=\(sample.played)")
        lines.append("echoSilenceSent=\(sample.silenceSent) micSignal=\(sample.inputSignal ? 1 : 0)")
        return lines.joined(separator: "\n")
    }
}
