import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The services a person can connect a bucket of her own from (MEP-1270), in the order the app shows them.
/// The server lists what it accepts; only the ones it lists and this app knows are offered.
nonisolated enum StorageService: String, CaseIterable, Sendable {
    case r2, aws, b2, bunny, mamute

    /// Amazon S3 takes a region; every other service takes the address of its server.
    var needsAddress: Bool { self != .aws }

    private var host: String {
        switch self {
        case .r2: #"^[a-f0-9]{32}(\.(eu|fedramp))?\.r2\.cloudflarestorage\.com$"#
        case .aws: "^$"
        case .b2: #"^s3\.[a-z0-9-]{1,40}\.backblazeb2\.com$"#
        case .bunny: #"^(de|ny|uk|sg|se|la|jh|syd)-s3\.storage\.bunnycdn\.com$"#
        case .mamute: #"^s3-[a-z]{2}(-[a-z]+)+-\d\.mamutecloud\.com$"#
        }
    }

    /// Only the server, on https: no path beyond "/", no port, no user, no query.
    func fits(address raw: String) -> Bool {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard needsAddress, !text.contains(where: { $0.isWhitespace || $0 == "\\" }), let url = URLComponents(string: text),
              url.scheme?.lowercased() == "https", let host = url.host?.lowercased(), url.user == nil, url.password == nil,
              url.port == nil, url.query == nil, url.fragment == nil, url.percentEncodedPath.isEmpty || url.percentEncodedPath == "/"
        else { return false }
        return MyStorageForm.matches(host, self.host)
    }

    var bucketHelp: String {
        switch self {
        case .r2: String(localized: "In the Cloudflare dashboard, open R2 Object Storage and copy the bucket's name.")
        case .aws: String(localized: "In the AWS console, open S3 and copy the bucket's name.")
        case .b2: String(localized: "In Backblaze, open B2 Cloud Storage, then Buckets, and copy the bucket's name.")
        case .bunny: String(localized: "Your storage zone's name. The zone must have been created with S3 compatibility turned on.")
        case .mamute: String(localized: "In the Mamute Cloud panel, open Object Storage and copy the bucket's name.")
        }
    }

    /// The help under the address, or under the region for Amazon S3.
    var placeHelp: String {
        switch self {
        case .r2: String(localized: "In R2, open the bucket and then Settings. Copy the S3 API address without the bucket name at the end. It looks like https://<account-id>.r2.cloudflarestorage.com.")
        case .aws: String(localized: "Shown next to the bucket in the S3 list, like us-east-1 or sa-east-1 (São Paulo).")
        case .b2: String(localized: "On the bucket's card, copy the Endpoint and put https:// in front. It looks like https://s3.us-west-004.backblazeb2.com.")
        case .bunny: String(localized: "https:// plus your zone's region code plus -s3.storage.bunnycdn.com, like https://de-s3.storage.bunnycdn.com. Codes: de Frankfurt, ny New York, uk London, sg Singapore, se Stockholm, la Los Angeles, jh Johannesburg, syd Sydney.")
        case .mamute: String(localized: "The S3 address of your region, like https://s3-us-east-1.mamutecloud.com.")
        }
    }

    var keysHelp: String {
        switch self {
        case .r2: String(localized: "In R2, open Manage API tokens and create a token with Object Read & Write for this bucket only. Copy the Access Key ID and the Secret Access Key. The secret is shown only once.")
        case .aws: String(localized: "In IAM, create a user that can only read, write and delete objects in this bucket. Under Security credentials, create an access key and copy both values. The secret is shown only once.")
        case .b2: String(localized: "In Application Keys, add a new key with Read and Write access to this bucket only. The keyID is the access key ID and the applicationKey is the secret. The secret is shown only once.")
        case .bunny: String(localized: "In the zone, open Access (FTP & API access). The access key ID is the zone's name and the secret is the zone's Password.")
        case .mamute: String(localized: "In the panel, create an access key for this bucket and copy both values. The secret is shown only once.")
        }
    }

    /// A word of caution shown with the service, when it has one.
    var warning: String? {
        self == .bunny ? String(localized: "Bunny still lists its S3 access as a preview. Keep a copy of important files elsewhere.") : nil
    }

    /// The service's logo, drawn on a white tile with a border.
    var asset: String { "connect-storage-\(rawValue)" }

    /// Who the service is good for, in one short line under its name.
    var summary: String {
        switch self {
        case .r2: String(localized: "No fee when your files are downloaded. Good for many files that are opened often.")
        case .aws: String(localized: "The most used. Good if your company already uses Amazon.")
        case .b2: String(localized: "Low price per GB. Good for backups and large files.")
        case .bunny: String(localized: "Simple and cheap, with servers around the world.")
        case .mamute: String(localized: "Cheap delivery of files anywhere, on AWS infrastructure.")
        }
    }

    /// The three steps that get a bucket and its keys ready in the service's panel.
    var steps: [String] {
        switch self {
        case .r2: [String(localized: "Create a bucket in R2 Object Storage."),
                   String(localized: "Create an API token with Object Read & Write for that bucket only."),
                   String(localized: "Copy the bucket name, the S3 address and the two keys here.")]
        case .aws: [String(localized: "Create a bucket in S3 and note its region."),
                    String(localized: "In IAM, create a user that can use only that bucket, and an access key for it."),
                    String(localized: "Copy the bucket name, the region and the two keys here.")]
        case .b2: [String(localized: "Create a private bucket in B2 Cloud Storage."),
                   String(localized: "In Application Keys, create a key with Read and Write for that bucket only."),
                   String(localized: "Copy the bucket name, the Endpoint and the two keys here.")]
        case .bunny: [String(localized: "Create a storage zone with S3 compatibility turned on."),
                      String(localized: "In the zone, open Access to see its password."),
                      String(localized: "Copy the zone name, the S3 address of its region and the password here.")]
        case .mamute: [String(localized: "Create a bucket in Object Storage."),
                       String(localized: "Create an access key for that bucket."),
                       String(localized: "Copy the bucket name, the S3 address of its region and the two keys here.")]
        }
    }

    /// The guide that shows how to get the keys, in Portuguese when the app is in Portuguese and in English otherwise.
    func guide(language: String) -> URL {
        let slug = switch self {
        case .r2: "r2"
        case .aws: "aws-s3"
        case .b2: "backblaze-b2"
        case .bunny: "bunny"
        case .mamute: "mamute"
        }
        let lang = language.lowercased().hasPrefix("pt") ? "pt-br" : "en"
        return URL(string: "https://docs.mexerica.app/\(lang)/storage/\(slug)")!
    }

    /// A short made-up example for the access key field: Bunny's is the zone's name.
    var keyIdExample: String {
        switch self {
        case .r2: "a1b2c3…"
        case .aws: "AKIA…"
        case .b2: "004a1b2c…"
        case .bunny: "team-files"
        case .mamute: "MAMU…"
        }
    }

    /// A made-up example for the address, or for the region on Amazon S3.
    var placeExample: String {
        switch self {
        case .r2: "https://…r2.cloudflarestorage.com"
        case .aws: "sa-east-1"
        case .b2: "https://s3.us-west-004.backblazeb2.com"
        case .bunny: "https://de-s3.storage.bunnycdn.com"
        case .mamute: "https://s3-us-east-1.mamutecloud.com"
        }
    }

    static let bucketExample = "team-files"

    static func example(_ text: String) -> String { String(localized: "Example: \(text)") }
}

/// A service as the server offers it: its name and whether it is still being tested.
nonisolated struct StorageServiceOption: Equatable, Identifiable, Sendable {
    let service: StorageService
    let label: String
    let testing: Bool

    var id: String { service.rawValue }
}

/// The person's own bucket in a team, as the page shows it. Never a key: only the last characters of its id.
nonisolated struct MyStorageConnection: Equatable, Sendable {
    let service: String
    let bucket: String
    let region: String?
    let endpoint: String?
    let keyTail: String
    let state: StorageConnection.State
}

/// What `GET /agent/teams/:teamId/mexerica-storage/connection` says: the connection, if any, and the services offered.
nonisolated struct MyStorage: Equatable, Sendable {
    let connection: MyStorageConnection?
    let services: [StorageServiceOption]

    /// A connection that was retired, or one this app cannot read, is no connection: the form is shown.
    var active: MyStorageConnection? { connection?.state == .retired ? nil : connection }

    func label(_ service: String) -> String {
        services.first { $0.service.rawValue == service }?.label ?? service
    }

    static func parse(_ data: Data?) -> MyStorage? {
        guard let root = BotStorageJSON.object(data) else { return nil }
        let listed = (root["services"] as? [Any] ?? []).compactMap { $0 as? [String: Any] }
        let services = StorageService.allCases.compactMap { service -> StorageServiceOption? in
            guard let raw = listed.first(where: { $0["id"] as? String == service.rawValue }),
                  let label = raw["label"] as? String, !label.isEmpty,
                  raw["endpoint"] as? String == (service.needsAddress ? "required" : "none") else { return nil }
            return StorageServiceOption(service: service, label: label, testing: BotStorageJSON.isTrue(raw["testing"]))
        }
        return MyStorage(connection: connection(root["connection"]), services: services)
    }

    static func connection(_ raw: Any?) -> MyStorageConnection? {
        guard let o = raw as? [String: Any], o["id"] is String, let service = o["service"] as? String,
              let bucket = o["bucket"] as? String, let tail = o["accessKeyIdTail"] as? String,
              let state = (o["state"] as? String).flatMap(StorageConnection.State.init(rawValue:)) else { return nil }
        return MyStorageConnection(service: service, bucket: bucket, region: o["region"] as? String,
                                   endpoint: o["endpoint"] as? String, keyTail: tail, state: state)
    }
}

/// The form that connects a bucket, checked with the server's own rules before it is sent.
nonisolated struct MyStorageForm: Equatable, Sendable {
    enum Field: Sendable { case bucket, address, region, accessKeyId, secret }

    var service: StorageService
    var bucket = ""
    var address = ""
    var region = ""
    var accessKeyId = ""
    var secret = ""
    /// Changing a connection that exists: the keys are typed again.
    var changing = false

    init(service: StorageService) { self.service = service }

    /// The form for "Change": the service, bucket and address or region come back; the keys never do.
    init?(changing connection: MyStorageConnection) {
        guard let service = StorageService(rawValue: connection.service) else { return nil }
        self.service = service
        bucket = connection.bucket
        if service.needsAddress { address = connection.endpoint ?? "" } else { region = connection.region ?? "" }
        changing = true
    }

    /// The whole text matches, with nothing after it: not even a final line break.
    static func matches(_ text: String, _ pattern: String) -> Bool {
        text.range(of: pattern, options: .regularExpression) == text.startIndex..<text.endIndex
    }

    static func validBucket(_ text: String) -> Bool { matches(text, "^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$") }
    static func validRegion(_ text: String) -> Bool { matches(text, "^[a-z]{2}(-[a-z]+)+-[0-9]$") }
    static func validKeyId(_ text: String) -> Bool { matches(text, "^[A-Za-z0-9+/=_.-]{4,256}$") }
    static func validSecret(_ text: String) -> Bool { matches(text, "^[^\\s]{8,512}$") }

    private func clean(_ text: String) -> String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

    func valid(_ field: Field) -> Bool {
        switch field {
        case .bucket: Self.validBucket(clean(bucket))
        case .address: !service.needsAddress || service.fits(address: address)
        case .region: service.needsAddress || Self.validRegion(clean(region))
        case .accessKeyId: Self.validKeyId(clean(accessKeyId))
        case .secret: Self.validSecret(secret)
        }
    }

    /// What to say under a field: only once something is typed, or for a change waiting on its secret.
    func problem(_ field: Field, label: String) -> String? {
        switch field {
        case .bucket where !clean(bucket).isEmpty && !valid(.bucket):
            String(localized: "Use only lowercase letters, numbers, dots and dashes.")
        case .address where !clean(address).isEmpty && !valid(.address):
            String(localized: "This address does not look like \(label).")
        case .secret where changing && secret.isEmpty:
            String(localized: "Enter the secret key again to save the change.")
        default: nil
        }
    }

    var ready: Bool { [Field.bucket, .address, .region, .accessKeyId, .secret].allSatisfy(valid) }

    /// The body of the `PUT`: the region for Amazon S3, the address for the others, never both.
    func body() -> [String: String] {
        var body = ["service": service.rawValue, "bucket": clean(bucket), "accessKeyId": clean(accessKeyId), "secretAccessKey": secret]
        if service.needsAddress { body["endpoint"] = clean(address) } else { body["region"] = clean(region) }
        return body
    }
}

/// Where a file may be sent from the app: a Bot's own folder, and subfolders only under "gerados"; never the trash.
nonisolated func botUploadFolderAllowed(_ folder: String?) -> Bool {
    guard let folder else { return false }
    let parts = folder.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
    guard let root = parts.first, botFolders.contains(root), parts.dropFirst().allSatisfy({ !$0.isEmpty }) else { return false }
    return parts.count == 1 || root == "gerados"
}

/// Copies a picked photo or video into a folder of its own under [base], so it is sent from disk.
/// When the copy fails, the folder is removed too.
nonisolated func botUploadCopy(_ file: URL, into base: URL = FileManager.default.temporaryDirectory) throws -> URL {
    let folder = base.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let target = folder.appendingPathComponent(botSavedName(file.lastPathComponent))
    do {
        try FileManager.default.copyItem(at: file, to: target)
    } catch {
        try? FileManager.default.removeItem(at: folder)
        throw error
    }
    return target
}

/// The answer to asking for an upload: the new file and the short link its bytes are sent to, on this app's own server only.
nonisolated struct UploadTicket: Equatable, Sendable {
    let file: StoredFile
    let url: URL

    static func parse(_ data: Data?, server: URL) -> UploadTicket? {
        guard let root = BotStorageJSON.object(data), let raw = root["file"], let file = BotStorageJSON.file(raw),
              let upload = root["upload"] as? [String: Any], upload["method"] as? String == "PUT",
              let link = upload["url"] as? String, let url = botObjectURL(link, server: server) else { return nil }
        return UploadTicket(file: file, url: url)
    }
}

/// The person's own bucket in a team, and sending a file into a Bot's folder (MEP-1270).
nonisolated extension BotStorageAPI {
    func myStorage() async throws -> MyStorage {
        guard let read = MyStorage.parse(try await teamCall("GET", "connection")) else { throw Failed(status: 200) }
        return read
    }

    /// The server writes, reads and deletes a test file in the bucket before it saves; changing is the same call again.
    func connect(_ form: MyStorageForm) async throws -> MyStorageConnection? {
        MyStorage.connection(BotStorageJSON.object(try await teamCall("PUT", "connection", json: form.body()))?["connection"])
    }

    /// New files go back to the server's own place; nothing in the bucket is deleted.
    func disconnect() async throws { _ = try await teamCall("DELETE", "connection") }

    /// Asks for an upload into [folder], then streams [file] to the short signed link, without the sign-in.
    func upload(_ file: URL, name: String, folder: String, contentType: String?) async throws -> StoredFile {
        let size = (try FileManager.default.attributesOfItem(atPath: file.path)[.size] as? NSNumber)?.int64Value ?? 0
        var body: [String: Any] = ["folder": folder, "name": name, "size": size]
        if let contentType { body["contentType"] = contentType }
        let (path, query) = try BotStoragePaths.at(bot: bot, teamId: teamId, "files")
        guard let url = BotStoragePaths.url(base, path, query) else { throw URLError(.badURL) }
        let answer = try await Self.send(session, Self.json(Self.request(url, method: "POST", token: token, clientHeader: clientHeader,
                                                                         consentVersion: consentVersion), body))
        guard let ticket = UploadTicket.parse(answer, server: base) else { throw RefusedLink() }
        var put = URLRequest(url: ticket.url)
        put.httpMethod = "PUT"
        put.timeoutInterval = 600
        put.setValue(contentType ?? "application/octet-stream", forHTTPHeaderField: "Content-Type")
        try Task.checkCancellation()
        let (data, response) = try await MexericaNoRedirect.upload(for: put, fromFile: file, session: session)
        guard (200..<300).contains(response.statusCode) else { throw Failed.from(response.statusCode, data) }
        return BotStorageJSON.object(data)?["file"].flatMap(BotStorageJSON.file) ?? ticket.file
    }

    /// The words to show for a failure: the server's own message, already in the person's language, or nil.
    static func message(_ error: Error) -> String? {
        guard let message = (error as? Failed)?.message?.trimmingCharacters(in: .whitespacesAndNewlines), !message.isEmpty else { return nil }
        return message
    }
}
