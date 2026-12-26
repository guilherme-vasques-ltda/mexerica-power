// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
import UniformTypeIdentifiers

/// Uses the same authenticated transport and consent gate as chat.
enum WorkspaceAPI {
    static func request<T: Decodable>(_ path: String, query: [URLQueryItem] = [], token: String, method: String = "GET", body: JSONValue? = nil) async throws -> T {
        let data = try await AgentChatAPI.send(method, path, query: query, token: token, body: body, timeout: 60)
        return try JSONDecoder().decode(T.self, from: data)
    }

    struct TeamEnvelope: Decodable {
        let team: Team
        var alreadyMember: Bool? = nil
    }
    struct TeamsEnvelope: Decodable { let teams: [Team] }
    struct Login: Decodable {
        let attemptId: String
        let state: String
        let authorizationUrl: String?
        let verificationUri: String?
        let userCode: String?
        let error: String?
        let codeSubmitted: Bool?
        /// One step of a sign-in that asks before it authorizes (OpenCode).
        var step: Step? = nil
        var modelState: ModelState? = nil
        private enum CodingKeys: String, CodingKey {
            case attemptId, state, authorizationUrl, verificationUri, userCode, error, codeSubmitted, step, modelState
        }

        init(attemptId: String, state: String, authorizationUrl: String?, verificationUri: String?, userCode: String?,
             error: String?, codeSubmitted: Bool?, step: Step? = nil, modelState: ModelState? = nil) {
            self.attemptId = attemptId
            self.state = state
            self.authorizationUrl = authorizationUrl
            self.verificationUri = verificationUri
            self.userCode = userCode
            self.error = error
            self.codeSubmitted = codeSubmitted
            self.step = step
            self.modelState = modelState
        }

        init(from decoder: Decoder) throws {
            let fields = try decoder.container(keyedBy: CodingKeys.self)
            attemptId = try fields.decode(String.self, forKey: .attemptId)
            state = try fields.decode(String.self, forKey: .state)
            authorizationUrl = try fields.decodeIfPresent(String.self, forKey: .authorizationUrl)
            verificationUri = try fields.decodeIfPresent(String.self, forKey: .verificationUri)
            userCode = try fields.decodeIfPresent(String.self, forKey: .userCode)
            error = try fields.decodeIfPresent(String.self, forKey: .error)
            codeSubmitted = try fields.decodeIfPresent(Bool.self, forKey: .codeSubmitted)
            step = try fields.decodeIfPresent(Step.self, forKey: .step)
            modelState = state == "connected" ? try? fields.decode(ModelState.self, forKey: .modelState) : nil
        }

        struct ModelState: Decodable, Equatable {
            enum Availability: String, Decodable { case available, unavailable, unknown }
            let savedModel: String
            let availability: Availability

            private enum CodingKeys: String, CodingKey { case savedModel, availability }

            init(from decoder: Decoder) throws {
                let fields = try decoder.container(keyedBy: CodingKeys.self)
                savedModel = try fields.decode(String.self, forKey: .savedModel)
                availability = try fields.decode(Availability.self, forKey: .availability)
                guard savedModel.range(of: #"^[a-zA-Z0-9_.:/@\[\]-]{1,200}$"#, options: .regularExpression) == savedModel.startIndex..<savedModel.endIndex else {
                    throw DecodingError.dataCorruptedError(forKey: .savedModel, in: fields, debugDescription: "Invalid model ID")
                }
            }
        }

        var pending: Bool { state == "starting" || state == "awaiting_authorization" }
        /// The model a Pi sign-in kept that the runtime no longer offers; only a list without it proves that.
        func unavailableSavedModel(provider: RuntimeInstance.Provider) -> String? {
            guard provider == .pi, state == "connected", let modelState, modelState.availability == .unavailable else { return nil }
            return modelState.savedModel
        }
        /// The failure as the person reads it: the server's fixed words for a Pi sign-in in the app's language.
        var errorText: String? {
            error == "Sign-in did not complete. Start again and finish the sign-in, or check the API key if you entered one."
                ? String(localized: "Sign-in did not complete. Start again and finish the sign-in, or check the API key if you entered one.")
                : error
        }
        var url: URL? {
            guard let raw = step?.url ?? authorizationUrl ?? verificationUri, let url = URL(string: raw), url.scheme == "https" else { return nil }
            return url
        }
        /// Whether the sign-in waits for something the user types, picks or pastes.
        var needsAnswer: Bool {
            guard pending, codeSubmitted != true else { return false }
            if let step { return step.kind != "browser" || step.paste != nil }
            return authorizationUrl != nil
        }

        struct Step: Decodable, Equatable {
            struct Option: Decodable, Equatable, Identifiable {
                let value: String
                let label: String
                let hint: String?
                var id: String { value }
                /// The note beside the option, with the runtime's fixed English ones in the app's language.
                var hintText: String? {
                    switch hint {
                    case "API key": return String(localized: "API key")
                    case "Account": return String(localized: "Account")
                    default: return hint
                    }
                }
            }
            /// `choose`, `input` or `browser`.
            let kind: String
            let message: String?
            let options: [Option]?
            let placeholder: String?
            let secret: Bool?
            let url: String?
            let instructions: String?
            /// `code` or `address` when the page hands something back.
            let paste: String?
            /// The question as the person reads it: the app words the runtime's fixed English ones.
            var title: String? {
                switch message {
                case "Choose a model": return String(localized: "Select model")
                case "Choose a model provider": return String(localized: "Select model provider")
                default:
                    guard kind == "input", secret == true, let message, message.hasSuffix(" API key"), message.count <= 68,
                          message.range(of: #"[.:?!]\s"#, options: .regularExpression) == nil else { return message }
                    let vendor = String(message.dropLast(" API key".count))
                    guard let first = vendor.first, !first.isWhitespace, !vendor.contains("\n") else { return message }
                    return String(localized: "\(vendor) API key")
                }
            }
        }
    }

    /// Uploads photos and files straight to the transfer store, so the chat
    /// request only carries a reference however large the attachments are.
    static func upload(token: String, team: String, attachments: [ComposerAttachment], progress: Progress, kept: String? = nil) async throws -> TransferUpload {
        struct Intent: Decodable {
            struct File: Decodable { let relPath: String; let uploadUrl: String }
            let groupId: String
            let files: [File]
        }
        struct Ready: Decodable { let status: String }
        let files = try attachments.enumerated().map { index, attachment -> (relPath: String, name: String, size: Int, type: String) in
            let size: Int
            let type: String
            switch attachment.kind {
            case .image(let data):
                size = data.count
                type = "image/jpeg"
            case .file(let url):
                size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
            }
            guard size > 0, size <= 100 * 1024 * 1024 else {
                throw NuphosAPI.Failure.http(400, message: String(localized: "Choose files between 1 byte and 100 MiB."), serverCode: nil)
            }
            return ("\(index + 1)-" + attachment.uploadName.replacingOccurrences(of: "/", with: "_"), attachment.uploadName, size, type)
        }
        // Mexerica (MEP-725): in parts that go on from where they stopped, when the server offers it.
        if let group = try await MexericaOfflineSend.shared.upload(token: token, team: team, files: files, attachments: attachments, progress: progress, kept: kept) {
            return TransferUpload(groupId: group, files: files.map { .init(fileName: $0.name, size: $0.size) })
        }
        let path = "teams/\(team)/file-transfers"
        let intent: Intent = try await request(path, token: token, method: "POST", body: .object([
            "direction": .string("upload"),
            "files": .array(files.map { file in .object(["fileName": .string(file.name), "relPath": .string(file.relPath), "size": .number(Double(file.size)), "contentType": .string(file.type)]) })
        ]))
        guard intent.files.count == files.count else { throw NuphosAPI.Failure.invalidResponse }
        progress.totalUnitCount = Int64(files.reduce(0) { $0 + $1.size })
        var sent: Int64 = 0
        for item in intent.files {
            guard let index = files.firstIndex(where: { $0.relPath == item.relPath }), let url = URL(string: item.uploadUrl), url.scheme == "https" else { throw NuphosAPI.Failure.invalidResponse }
            var request = URLRequest(url: url)
            request.httpMethod = "PUT"
            request.setValue(files[index].type, forHTTPHeaderField: "Content-Type")
            // Presigned storage requests never receive the Nuphos bearer token.
            let response = try await put(request, attachments[index].kind, progress: progress, offset: sent)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                throw NuphosAPI.Failure.http(502, message: String(localized: "Couldn't upload \(files[index].name). Your message has not been sent; try again."), serverCode: nil)
            }
            sent += Int64(files[index].size)
            progress.completedUnitCount = sent
        }
        let ready: Ready = try await request(path + "/\(intent.groupId)/finalize", token: token, method: "POST")
        guard ready.status == "ready" else { throw NuphosAPI.Failure.http(409, message: String(localized: "Files are not ready yet. Please retry."), serverCode: nil) }
        return TransferUpload(groupId: intent.groupId, files: files.map { .init(fileName: $0.name, size: $0.size) })
    }

    /// Sends one file to the store. Ten seconds without a byte moving is a
    /// stall, as is a dropped network; the file goes again, up to three tries
    /// in all, before the message fails. The presigned URL outlives the tries.
    static func put(_ request: URLRequest, _ body: ComposerAttachment.Kind, progress: Progress, offset: Int64, idle: TimeInterval = 10) async throws -> URLResponse {
        var request = request
        request.timeoutInterval = idle
        var tries = 0
        while true {
            tries += 1
            let tracker = UploadProgress(progress: progress, offset: offset)
            do {
                switch body {
                case .image(let data): return try await URLSession.shared.upload(for: request, from: data, delegate: tracker).1
                case .file(let file): return try await URLSession.shared.upload(for: request, fromFile: file, delegate: tracker).1
                }
            } catch let error as URLError where tries < 3 && [.timedOut, .networkConnectionLost, .notConnectedToInternet, .cannotConnectToHost].contains(error.code) {
                progress.completedUnitCount = offset
                try await Task.sleep(for: .seconds(2))
            }
        }
    }
}

/// Counts one upload's sent bytes into the message's overall progress, after
/// the files already sent. It writes the count itself: a child Progress only
/// raises its parent's completedUnitCount once the child finishes, so the
/// bar would sit empty for the whole of a single file.
nonisolated final class UploadProgress: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    let progress: Progress
    let offset: Int64

    init(progress: Progress, offset: Int64) {
        self.progress = progress
        self.offset = offset
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64, totalBytesSent: Int64, totalBytesExpectedToSend: Int64) {
        progress.completedUnitCount = offset + totalBytesSent
    }
}

extension Progress {
    /// How much of a message's files is out, or nil while there is no share to
    /// show: the size is not known yet, or every byte is out and the server is answering.
    nonisolated var uploadedFraction: Double? {
        guard totalUnitCount > 0, completedUnitCount < totalUnitCount else { return nil }
        return Double(completedUnitCount) / Double(totalUnitCount)
    }
}
