import Foundation

/// Sends a message's files in parts, asking the server which ones it still needs (MEP-725), so a
/// dropped connection costs one part and not the file.
struct ResumableUpload {
    struct File {
        let name: String
        let relPath: String
        let size: Int
        let type: String
        let read: (_ offset: Int, _ size: Int) throws -> Data
    }

    struct Plan: Decodable {
        struct Part: Decodable {
            let number: Int
            let offset: Int
            let size: Int
            /// Absent when the server already holds the part.
            let uploadUrl: String?
        }
        let contentType: String?
        let parts: [Part]
    }

    /// An authenticated `POST` under the team's file transfers.
    let call: (_ path: String, _ body: JSONValue?) async throws -> Data
    /// Sends one part to its link, counting its bytes from `offset`, and answers with the status.
    let put: (_ url: URL, _ data: Data, _ type: String?, _ offset: Int64) async throws -> Int
    var failure: (Error) -> DeliveryFailure = { DeliveryFailure($0) }

    /// Refused links or an unfinished group this many times in a row wait for a later try.
    private static let rounds = 3

    /// The group's id once the server has every file. `save` hears each change of the group,
    /// before any byte goes, and answers false when the message is no longer wanted.
    func run(_ files: [File], from saved: KeptSend.Transfer?, progress: Progress, save: (KeptSend.Transfer?) -> Bool) async throws -> String {
        progress.totalUnitCount = Int64(files.reduce(0) { $0 + $1.size })
        var saved = saved
        for _ in 0..<Self.rounds {
            let transfer: KeptSend.Transfer
            if let saved { transfer = saved } else {
                transfer = try await open(files)
                guard save(transfer) else { throw CancellationError() }
            }
            do {
                for _ in 0..<Self.rounds {
                    try await send(files, to: transfer, progress: progress)
                    if try await isReady(transfer) { return transfer.groupId }
                }
                throw DeliveryFailure.lost
            } catch {
                let failure = failure(error)
                guard !failure.unavailable, [404, 410].contains(failure.status) else { throw error }
                // The group lasts a day: past that the files start over in a new one.
                saved = nil
                guard save(nil) else { throw CancellationError() }
            }
        }
        throw DeliveryFailure.lost
    }

    private func open(_ files: [File]) async throws -> KeptSend.Transfer {
        struct Intent: Decodable {
            struct Item: Decodable { let id: String; let relPath: String }
            let groupId: String
            let files: [Item]
        }
        let intent = try JSONDecoder().decode(Intent.self, from: await call("", .object([
            "direction": .string("upload"),
            "files": .array(files.map { .object([
                "fileName": .string($0.name), "relPath": .string($0.relPath), "size": .number(Double($0.size)), "contentType": .string($0.type),
            ]) }),
        ])))
        let items = Dictionary(intent.files.map { ($0.relPath, $0.id) }, uniquingKeysWith: { first, _ in first })
        guard files.allSatisfy({ items[$0.relPath] != nil }) else { throw DeliveryFailure.lost }
        return .init(groupId: intent.groupId, items: items)
    }

    private func isReady(_ transfer: KeptSend.Transfer) async throws -> Bool {
        struct Ready: Decodable { let status: String }
        return try JSONDecoder().decode(Ready.self, from: await call("/\(transfer.groupId)/finalize", nil)).status == "ready"
    }

    private func send(_ files: [File], to transfer: KeptSend.Transfer, progress: Progress) async throws {
        var done: Int64 = 0
        for file in files {
            guard let item = transfer.items[file.relPath] else { throw DeliveryFailure(status: 410) }
            try await send(file, path: "/\(transfer.groupId)/files/\(item)/parts", after: done, progress: progress)
            done += Int64(file.size)
            progress.completedUnitCount = done
        }
    }

    private func send(_ file: File, path: String, after start: Int64, progress: Progress) async throws {
        var refused = 0
        asking: while refused < Self.rounds {
            let plan = try JSONDecoder().decode(Plan.self, from: await call(path, nil))
            guard plan.parts.reduce(0, { $0 + $1.size }) == file.size else { throw DeliveryFailure.lost }
            let missing = plan.parts.filter { $0.uploadUrl != nil }
            var sent = start + Int64(file.size - missing.reduce(0) { $0 + $1.size })
            progress.completedUnitCount = sent
            for part in missing {
                try Task.checkCancellation()
                guard let url = part.uploadUrl.flatMap(URL.init(string:)), url.scheme == "https" else { throw DeliveryFailure.lost }
                let data = try file.read(part.offset, part.size)
                guard data.count == part.size else { throw CocoaError(.fileReadCorruptFile) }
                guard (200..<300).contains(try await put(url, data, plan.contentType, sent)) else {
                    // Its link ran out, or the store refused it: the server says again what is missing.
                    refused += 1
                    continue asking
                }
                refused = 0
                sent += Int64(part.size)
                progress.completedUnitCount = sent
            }
            return
        }
        throw DeliveryFailure.lost
    }

    /// Reads part of a file without loading the rest.
    static func read(_ url: URL, _ offset: Int, _ size: Int) throws -> Data {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        try handle.seek(toOffset: UInt64(offset))
        return try handle.read(upToCount: size) ?? Data()
    }
}
