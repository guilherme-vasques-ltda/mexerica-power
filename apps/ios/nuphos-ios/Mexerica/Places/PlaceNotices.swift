#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import Foundation
import UIKit

/// Tells the server that a border was crossed. First right away, in the few seconds iOS gives an app it
/// woke; without internet, such as in a garage, iOS keeps the notice and delivers it when the network is
/// back, with the app closed too. A server that cannot answer now is asked once more the same way,
/// minutes later. The notice's id makes it start once, whichever way it arrives.
@MainActor
final class PlaceNotices: NSObject {
    static let shared = PlaceNotices()

    private static let session = "mexerica.places"
    private static let serverRest: TimeInterval = 5 * 60
    /// Handed by iOS when it opens the app to hear how the kept notices went.
    var finished: (() -> Void)?

    private var sending: Set<String> = []
    private var answers: [Int: Data] = [:]
    private lazy var later: URLSession = {
        let settings = URLSessionConfiguration.background(withIdentifier: Self.session)
        settings.sessionSendsLaunchEvents = true
        settings.isDiscretionary = false
        settings.timeoutIntervalForResource = PlaceBook.staleAfter
        return URLSession(configuration: settings, delegate: self, delegateQueue: .main)
    }()

    static func owns(_ identifier: String) -> Bool { identifier == session }

    /// Listens again to what iOS kept from an earlier run of the app.
    func resume() { _ = later }

    /// What it came to, or nil while it is still to be delivered.
    func send(_ start: PlaceStart, token: String) async -> PlaceStart.Outcome? {
        guard sending.insert(start.id).inserted else { return nil }
        defer { sending.remove(start.id) }
        var held = UIBackgroundTaskIdentifier.invalid
        let release = {
            guard held != .invalid else { return }
            UIApplication.shared.endBackgroundTask(held)
            held = .invalid
        }
        held = UIApplication.shared.beginBackgroundTask(withName: "Place notice", expirationHandler: release)
        defer { release() }
        guard let body = try? PlaceNoticeRequest.body(start) else { return .refused }
        var request = request(start, token: token)
        do {
            request.httpBody = body
            request.timeoutInterval = 15
            let (data, response) = try await URLSession.shared.data(for: request, delegate: LiveCallNoRedirect.shared)
            let outcome = PlaceNoticeRequest.outcome(status: (response as? HTTPURLResponse)?.statusCode ?? 0, data: data)
            if outcome == nil { await keep(start, body: body, token: token, after: Self.serverRest) }
            return outcome
        } catch {
            await keep(start, body: body, token: token)
            return nil
        }
    }

    func cancel() {
        later.getAllTasks { tasks in tasks.forEach { $0.cancel() } }
    }

    private func keep(_ start: PlaceStart, body: Data, token: String, after wait: TimeInterval = 0) async {
        guard await !later.allTasks.contains(where: { $0.taskDescription == start.id }) else { return }
        let file = FileManager.default.temporaryDirectory.appending(path: "place-\(start.id).json")
        do { try body.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) } catch { return }
        let task = later.uploadTask(with: request(start, token: token), fromFile: file)
        task.taskDescription = start.id
        if wait > 0 { task.earliestBeginDate = .now.addingTimeInterval(wait) }
        task.resume()
    }

    private func request(_ start: PlaceStart, token: String) -> URLRequest {
        var request = URLRequest(url: NuphosAPI.baseURL(for: token).appending(path: PlaceNoticeRequest.path(start)))
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
        request.setValue("application/json", forHTTPHeaderField: "accept")
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue(AgentChatAPI.clientVersion, forHTTPHeaderField: "x-atlas-client")
        request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-mexerica-ai-consent-version")
        request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-nuphos-ai-consent-version")
        request.setValue("1", forHTTPHeaderField: "x-mexerica-legal-consent")
        return request
    }
}

/// The session's queue is the main one.
extension PlaceNotices: URLSessionDataDelegate {
    nonisolated func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        let task = dataTask.taskIdentifier
        MainActor.assumeIsolated { if answers[task, default: Data()].count + data.count <= 64 * 1024 { answers[task, default: Data()] += data } }
    }

    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        let (id, start) = (task.taskIdentifier, task.taskDescription)
        let status = error == nil ? (task.response as? HTTPURLResponse)?.statusCode : nil
        MainActor.assumeIsolated {
            let data = answers.removeValue(forKey: id) ?? Data()
            guard let start else { return }
            try? FileManager.default.removeItem(at: FileManager.default.temporaryDirectory.appending(path: "place-\(start).json"))
            PlaceMonitor.shared.told(start, status.flatMap { PlaceNoticeRequest.outcome(status: $0, data: data) })
        }
    }

    nonisolated func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        MainActor.assumeIsolated {
            finished?()
            finished = nil
        }
    }
}
#endif
