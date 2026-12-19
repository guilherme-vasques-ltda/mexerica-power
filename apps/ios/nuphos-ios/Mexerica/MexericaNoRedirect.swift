import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Sends a call that carries a secret (a sign-in's code and state, or an MCP server's header values)
/// without following redirects (MEP-159): a 3xx answer is an error, so the body never reaches another
/// address. Uses its own ephemeral session, with the completion-handler form of the task.
nonisolated enum MexericaNoRedirect {
    struct Redirected: Error, Equatable {
        let status: Int
    }

    final class Refuser: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    static let session = URLSession(configuration: .ephemeral, delegate: Refuser(), delegateQueue: nil)

    static func request(_ method: String, _ url: URL, token: String, headers: [String: String], body: Data,
                        timeout: TimeInterval = 30) -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
        request.setValue("application/json", forHTTPHeaderField: "accept")
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.timeoutInterval = timeout
        request.httpBody = body
        return request
    }

    /// The network task of one download, cancelled with the Swift task that awaits it; one already cancelled never starts.
    final class Running: @unchecked Sendable {
        private let lock = NSLock()
        private var task: URLSessionTask?
        private var continuation: CheckedContinuation<HTTPURLResponse, Error>?
        private var cancelled = false

        func start(_ task: URLSessionTask, _ continuation: CheckedContinuation<HTTPURLResponse, Error>) {
            lock.lock()
            let stop = cancelled
            if !stop {
                self.task = task
                self.continuation = continuation
            }
            lock.unlock()
            if stop {
                task.cancel()
                continuation.resume(throwing: CancellationError())
            } else {
                task.resume()
            }
        }

        /// Answers the awaiting task once; an answer after a cancel that never started the task is dropped.
        func finish(_ result: Result<HTTPURLResponse, Error>) {
            lock.lock()
            let continuation = continuation
            self.continuation = nil
            lock.unlock()
            continuation?.resume(with: result)
        }

        func cancel() {
            lock.lock()
            cancelled = true
            let task = task
            lock.unlock()
            task?.cancel()
        }
    }

    /// Streams the answer to `request` into a temporary file and moves it to `target` only on a 2xx, so a
    /// large body never sits in memory; a redirect throws `Redirected` and is never followed. Cancelling the
    /// awaiting task cancels the network task, and nothing is moved. Any other answer's body goes to `errorBody`
    /// when one is given, for its error code.
    static func download(for request: URLRequest, to target: URL, errorBody: URL? = nil,
                         session: URLSession = session) async throws -> HTTPURLResponse {
        let running = Running()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                running.start(session.downloadTask(with: request) { file, response, error in
                    if let error {
                        running.finish(.failure(error))
                    } else if let http = response as? HTTPURLResponse, let file {
                        if (300..<400).contains(http.statusCode) {
                            running.finish(.failure(Redirected(status: http.statusCode)))
                        } else if (200..<300).contains(http.statusCode) {
                            do {
                                if FileManager.default.fileExists(atPath: target.path) { try FileManager.default.removeItem(at: target) }
                                try FileManager.default.moveItem(at: file, to: target)
                                running.finish(.success(http))
                            } catch { running.finish(.failure(error)) }
                        } else {
                            if let errorBody { try? FileManager.default.moveItem(at: file, to: errorBody) }
                            running.finish(.success(http))
                        }
                    } else {
                        running.finish(.failure(URLError(.badServerResponse)))
                    }
                }, continuation)
            }
        } onCancel: {
            running.cancel()
        }
    }

    /// Sends `file` as the body of `request`, streamed from disk so a large file never sits in memory; a redirect
    /// throws `Redirected` and is never followed.
    static func upload(for request: URLRequest, fromFile file: URL, session: URLSession = session) async throws -> (Data, HTTPURLResponse) {
        try await withCheckedThrowingContinuation { continuation in
            session.uploadTask(with: request, fromFile: file) { data, response, error in
                if let error {
                    continuation.resume(throwing: error)
                } else if let http = response as? HTTPURLResponse {
                    if (300..<400).contains(http.statusCode) {
                        continuation.resume(throwing: Redirected(status: http.statusCode))
                    } else {
                        continuation.resume(returning: (data ?? Data(), http))
                    }
                } else {
                    continuation.resume(throwing: URLError(.badServerResponse))
                }
            }.resume()
        }
    }

    /// The answer to `request`; a redirect throws `Redirected` and is never followed.
    static func data(for request: URLRequest, session: URLSession = session) async throws -> (Data, HTTPURLResponse) {
        try await withCheckedThrowingContinuation { continuation in
            session.dataTask(with: request) { data, response, error in
                if let error {
                    continuation.resume(throwing: error)
                } else if let http = response as? HTTPURLResponse {
                    if (300..<400).contains(http.statusCode) {
                        continuation.resume(throwing: Redirected(status: http.statusCode))
                    } else {
                        continuation.resume(returning: (data ?? Data(), http))
                    }
                } else {
                    continuation.resume(throwing: URLError(.badServerResponse))
                }
            }.resume()
        }
    }
}
