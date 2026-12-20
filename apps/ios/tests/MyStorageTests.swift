import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// "Connect my storage" and "Upload file" (MEP-1270): what the app reads of the server and sends to it, both ways.
// An old server (404, {}, no botStorageS3) shows nothing; its errors keep their own words; a field it adds is ignored.

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func data(_ json: String) -> Data { Data(json.utf8) }

/// Answers each request from a table by "METHOD path ending" and records method, path, query and body; 404 for the rest.
nonisolated final class MyStorageServer: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var answers: [String: (Int, String)] = [:]
    nonisolated(unsafe) static var seen: [String] = []
    nonisolated(unsafe) static var headers: [[String: String]] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let method = request.httpMethod ?? ""
        let path = request.url?.path ?? ""
        let body = request.httpBody ?? request.httpBodyStream.map(Self.read) ?? Data()
        let query = request.url?.query.map { "?\($0)" } ?? ""
        Self.seen.append("\(method) \(path)\(query)" + (body.isEmpty ? "" : " " + String(decoding: body, as: UTF8.self)))
        Self.headers.append(request.allHTTPHeaderFields ?? [:])
        let (status, text) = Self.answers.first { "\(method) \(path)".hasSuffix($0.key) }?.value ?? (404, "")
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: [:])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(text.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    private static func read(_ stream: InputStream) -> Data {
        stream.open()
        defer { stream.close() }
        var out = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        while stream.hasBytesAvailable {
            let n = stream.read(&buffer, maxLength: buffer.count)
            if n <= 0 { break }
            out.append(buffer, count: n)
        }
        return out
    }
}

private let services = #"[{"id":"r2","label":"Cloudflare R2","endpoint":"required"},{"id":"aws","label":"Amazon S3","endpoint":"none"},{"id":"b2","label":"Backblaze B2","endpoint":"required"},{"id":"bunny","label":"Bunny Storage","endpoint":"required","testing":true},{"id":"mamute","label":"Mamute Cloud","endpoint":"required"},{"id":"s3","label":"S3","endpoint":"required"},{"id":"later","label":"Later","endpoint":"required"}]"#
private let connection = #"{"id":"c1","service":"r2","bucket":"fotos-da-familia","region":"auto","endpoint":"https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com","accessKeyIdTail":"7Q2K","state":"ok","createdAt":"2026-12-19T10:00:00.000Z","updatedAt":"2026-12-19T10:00:00.000Z","later":1}"#
private let file = #"{"id":"f1","folder":"recebidos","name":"recibo.pdf","size":11,"state":"pending","createdAt":"2026-12-19T10:00:00.000Z","updatedAt":"2026-12-19T10:00:00.000Z"}"#

@main
struct MyStorageTests {
    static func main() async {
        // Capabilities: only an exact true shows "Connect my storage"; an old server (404, {}) or one without it shows nothing.
        for old in ["", "{}", #"{"botStorage":true,"botStorageMove":true}"#, #"{"botStorage":true,"botStorageS3":"true"}"#,
                    #"{"botStorage":true,"botStorageS3":1}"#, #"{"botStorageS3":true}"#] {
            check(!StorageCapabilities.parse(data(old)).s3, "\(old) shows no Connect my storage")
        }
        check(StorageCapabilities.parse(data(#"{"botStorage":true,"botStorageMove":true,"botStorageS3":true}"#)).s3, "botStorageS3 true shows it")

        // The connection page: the services this app knows, in its own order; s3 and unknown ones stay out.
        guard let read = MyStorage.parse(data(#"{"connection":"# + connection + #","services":"# + services + #","later":true}"#)) else {
            return check(false, "a connection is read")
        }
        check(read.services.map(\.service) == [.r2, .aws, .b2, .bunny, .mamute], "five services, in the app's order: \(read.services)")
        check(read.services.filter(\.testing).map(\.service) == [.bunny], "only Bunny is being tested")
        check(read.connection == MyStorageConnection(service: "r2", bucket: "fotos-da-familia", region: "auto",
                                                     endpoint: "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
                                                     keyTail: "7Q2K", state: .ok), "the connection is read, never a key")
        check(read.label("r2") == "Cloudflare R2" && read.label("s3") == "s3", "a service's name comes from the server's list")
        let empty = MyStorage.parse(data(#"{"connection":null,"services":"# + services + "}"))
        check(empty?.connection == nil && empty?.active == nil && empty?.services.count == 5, "no connection shows the form")
        check(MyStorage.parse(data("{}")) == MyStorage(connection: nil, services: []), "{} reads as nothing to offer")
        check(MyStorage.parse(data("nonsense")) == nil && MyStorage.parse(nil) == nil, "an unreadable answer is refused")
        let reconnect = MyStorage.parse(data(#"{"connection":"# + connection.replacingOccurrences(of: #""state":"ok""#, with: #""state":"reconnect""#) + "}"))
        check(reconnect?.active?.state == .reconnect, "a bucket to connect again is still shown")
        let retired = MyStorage.parse(data(#"{"connection":"# + connection.replacingOccurrences(of: #""state":"ok""#, with: #""state":"retired""#) + "}"))
        check(retired?.connection != nil && retired?.active == nil, "a retired bucket shows the form")
        for broken in [#""state":"paused""#, #""state":1"#] {
            let raw = connection.replacingOccurrences(of: #""state":"ok""#, with: broken)
            check(MyStorage.parse(data(#"{"connection":"# + raw + "}"))?.connection == nil, "\(broken) is no connection")
        }
        check(MyStorage.parse(data(#"{"connection":"# + connection.replacingOccurrences(of: #""accessKeyIdTail":"7Q2K","#, with: "") + "}"))?.connection == nil,
              "a connection without its key tail is not read")
        let wrongKind = MyStorage.parse(data(#"{"services":[{"id":"aws","label":"Amazon S3","endpoint":"required"},{"id":"r2","label":"","endpoint":"required"}]}"#))
        check(wrongKind?.services.isEmpty == true, "a service whose address rule or name does not match the app's is left out")

        // Validation, with the server's own rules.
        for good in ["fotos-da-familia", "abc", "a.b-c", "x0" + String(repeating: "a", count: 60) + "z"] {
            check(MyStorageForm.validBucket(good), "\(good) is a bucket")
        }
        for bad in ["", "ab", "Fotos", "-abc", "abc-", "a_b", "a b", String(repeating: "a", count: 64)] {
            check(!MyStorageForm.validBucket(bad), "\(bad) is not a bucket")
        }
        check(MyStorageForm.validRegion("us-east-1") && MyStorageForm.validRegion("sa-east-1") && MyStorageForm.validRegion("ap-southeast-2"), "regions")
        for bad in ["", "auto", "us-east", "US-EAST-1", "useast1", "us-east-12", "https://s3.amazonaws.com"] {
            check(!MyStorageForm.validRegion(bad), "\(bad) is not a region")
        }
        check(MyStorageForm.validKeyId("abcd") && MyStorageForm.validKeyId("AKIA+/=_.-0123") && MyStorageForm.validKeyId(String(repeating: "a", count: 256)), "key ids")
        for bad in ["abc", "ab cd", "chave#1", String(repeating: "a", count: 257)] { check(!MyStorageForm.validKeyId(bad), "\(bad) is not a key id") }
        check(MyStorageForm.validSecret("12345678") && MyStorageForm.validSecret(String(repeating: "s", count: 512)), "secrets")
        for bad in ["1234567", "1234 5678", "12345678\n", String(repeating: "s", count: 513)] { check(!MyStorageForm.validSecret(bad), "a bad secret is refused") }

        let addresses: [(StorageService, String, Bool)] = [
            (.r2, "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com", true),
            (.r2, "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/", true),
            (.r2, "https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com", true),
            (.r2, "https://0123456789abcdef0123456789abcdef.fedramp.r2.cloudflarestorage.com", true),
            (.r2, "https://0123456789ABCDEF0123456789ABCDEF.r2.cloudflarestorage.com", true),
            (.r2, "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/fotos-da-familia", false),
            (.r2, "http://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com", false),
            (.r2, "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com:8443", false),
            (.r2, "https://user@0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com", false),
            (.r2, "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com?x=1", false),
            (.r2, "https://0123456789abcdef.r2.cloudflarestorage.com", false),
            (.r2, "https://0123456789abcdef0123456789abcdef.us.r2.cloudflarestorage.com", false),
            (.r2, "https://s3.us-west-004.backblazeb2.com", false),
            (.b2, "https://s3.us-west-004.backblazeb2.com", true),
            (.b2, "https://s3.backblazeb2.com", false),
            (.b2, "https://evil.com/s3.us-west-004.backblazeb2.com", false),
            (.bunny, "https://de-s3.storage.bunnycdn.com", true),
            (.bunny, "https://syd-s3.storage.bunnycdn.com/", true),
            (.bunny, "https://xx-s3.storage.bunnycdn.com", false),
            (.bunny, "https://storage.bunnycdn.com", false),
            (.mamute, "https://s3-us-east-1.mamutecloud.com", true),
            (.mamute, "https://s3.mamutecloud.com", false),
            (.mamute, "https://s3-us-east-1.mamutecloud.com.evil.com", false),
            (.aws, "https://s3.amazonaws.com", false),
        ]
        for (service, address, fits) in addresses {
            check(service.fits(address: address) == fits, "\(service) \(address) fits: \(fits)")
        }

        // The form: the body of the PUT, region for Amazon S3 and address for the others, never both; trimmed.
        var form = MyStorageForm(service: .r2)
        check(!form.ready && form.problem(.bucket, label: "Cloudflare R2") == nil, "an empty form is not ready and says nothing yet")
        form.bucket = " fotos-da-familia "
        form.address = "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com"
        form.accessKeyId = "AKIAEXEMPLO7Q2K"
        form.secret = "segredo-ficticio"
        check(form.ready, "a full form is ready")
        check(form.body() == ["service": "r2", "bucket": "fotos-da-familia", "endpoint": "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
                              "accessKeyId": "AKIAEXEMPLO7Q2K", "secretAccessKey": "segredo-ficticio"], "the PUT body: \(form.body())")
        form.bucket = "Fotos"
        check(form.problem(.bucket, label: "") == "Use only lowercase letters, numbers, dots and dashes." && !form.ready, "a bad bucket says how to fix it")
        form.bucket = "fotos-da-familia"
        form.address = "https://s3.us-west-004.backblazeb2.com"
        check(form.problem(.address, label: "Cloudflare R2") == "This address does not look like Cloudflare R2." && !form.ready, "another service's address is refused")
        var aws = MyStorageForm(service: .aws)
        aws.bucket = "fotos-da-familia"
        aws.region = "sa-east-1"
        aws.address = "https://ignored.example"
        aws.accessKeyId = "AKIAEXEMPLO7Q2K"
        aws.secret = "segredo-ficticio"
        check(aws.ready && aws.body()["region"] == "sa-east-1" && aws.body()["endpoint"] == nil, "Amazon S3 sends only the region")
        aws.region = "auto"
        check(!aws.ready, "Amazon S3 needs a real region")

        // Change: the service, bucket and address or region come back; the keys never do, and the secret is asked again.
        guard let connected = read.connection, var change = MyStorageForm(changing: connected) else { return check(false, "a change form opens") }
        check(change.service == .r2 && change.bucket == "fotos-da-familia" && change.address == connected.endpoint && change.region.isEmpty
              && change.accessKeyId.isEmpty && change.secret.isEmpty && change.changing, "change brings back all but the keys")
        check(change.problem(.secret, label: "") == "Enter the secret key again to save the change." && !change.ready, "a change waits for the secret")
        change.accessKeyId = "AKIAEXEMPLO7Q2K"
        change.secret = "segredo-ficticio"
        check(change.ready && change.problem(.secret, label: "") == nil, "a change with its keys is ready")
        let awsChange = MyStorageForm(changing: MyStorageConnection(service: "aws", bucket: "b-1", region: "us-east-1", endpoint: nil, keyTail: "abcd", state: .ok))
        check(awsChange?.region == "us-east-1" && awsChange?.address.isEmpty == true, "an Amazon S3 change brings back its region")
        check(MyStorageForm(changing: MyStorageConnection(service: "s3", bucket: "b-1", region: nil, endpoint: nil, keyTail: "abcd", state: .ok)) == nil,
              "a service this app does not offer opens no change form")

        // Help under each field, for each service; Bunny warns that it is a preview.
        for service in StorageService.allCases {
            check(!service.bucketHelp.isEmpty && !service.placeHelp.isEmpty && !service.keysHelp.isEmpty, "\(service) has help")
        }
        check(StorageService.allCases.filter { $0.warning != nil } == [.bunny], "only Bunny warns")
        check(StorageService.allCases.filter { !$0.needsAddress } == [.aws], "only Amazon S3 takes a region")

        // Upload folders: a Bot's folder, subfolders only under gerados, never the trash.
        for good in ["recebidos", "gerados", "whatsapp", "conversas", "backups", "exportacoes", "gerados/artifacts", "gerados/artifacts/2026"] {
            check(botUploadFolderAllowed(good), "\(good) takes uploads")
        }
        for bad in [nil, "", "lixeira", "recebidos/x", "backups/2026", "gerados/", "gerados//a", "/gerados", "artifacts"] as [String?] {
            check(!botUploadFolderAllowed(bad), "\(bad ?? "trash") takes no upload")
        }

        // Upload tickets: only this server's own ticket link, by PUT.
        let base = URL(string: "https://example.test/api")!
        let ticket = #"{"file":"# + file + #","upload":{"method":"PUT","url":"https://example.test/api/mexerica-storage/objects/tk_1.a-b","expiresAt":"2026-12-19T10:05:00.000Z"}}"#
        check(UploadTicket.parse(data(ticket), server: base)?.url.absoluteString == "https://example.test/api/mexerica-storage/objects/tk_1.a-b", "a ticket is read")
        for bad in [ticket.replacingOccurrences(of: "example.test", with: "evil.test"),
                    ticket.replacingOccurrences(of: #""method":"PUT""#, with: #""method":"POST""#),
                    ticket.replacingOccurrences(of: "tk_1.a-b", with: "tk?x=1"),
                    ticket.replacingOccurrences(of: "https://example.test", with: "http://example.test"),
                    #"{"file":"# + file + "}"] {
            check(UploadTicket.parse(data(bad), server: base) == nil, "a ticket elsewhere is refused: \(bad.suffix(90))")
        }

        // The routes, on a stub server.
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [MyStorageServer.self]
        let session = URLSession(configuration: configuration, delegate: MexericaNoRedirect.Refuser(), delegateQueue: nil)
        let api = BotStorageAPI(token: "tok", teamId: "team", bot: "bot", base: base, session: session)
        MyStorageServer.answers = [
            "GET /api/agent/teams/team/mexerica-storage/connection": (200, #"{"connection":null,"services":"# + services + "}"),
            "PUT /api/agent/teams/team/mexerica-storage/connection": (200, #"{"connection":"# + connection + "}"),
            "DELETE /api/agent/teams/team/mexerica-storage/connection": (200, #"{"ok":true}"#),
        ]
        MyStorageServer.seen = []
        let got = try? await api.myStorage()
        check(got?.services.count == 5 && got?.connection == nil, "the page reads the connection")
        let saved = try? await api.connect(form.with(address: "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com"))
        check(saved?.bucket == "fotos-da-familia" && saved?.keyTail == "7Q2K", "a saved connection comes back without its key")
        do { try await api.disconnect() } catch { check(false, "disconnecting answers ok") }
        check(MyStorageServer.seen.count == 3, "three calls: \(MyStorageServer.seen)")
        check(MyStorageServer.seen[0] == "GET /api/agent/teams/team/mexerica-storage/connection", "GET: \(MyStorageServer.seen[0])")
        let put = MyStorageServer.seen[1]
        check(put.hasPrefix("PUT /api/agent/teams/team/mexerica-storage/connection {"), "PUT: \(put.prefix(70))")
        let sent = BotStorageJSON.object(Data(put.drop(while: { $0 != "{" }).utf8)) as? [String: String]
        check(sent == form.with(address: "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com").body(), "the PUT sends the form's body")
        check(MyStorageServer.headers[1]["Content-Type"] == "application/json" && MyStorageServer.headers[1]["Authorization"] == "Bearer tok", "the PUT is JSON, signed in")
        check(MyStorageServer.seen[2] == "DELETE /api/agent/teams/team/mexerica-storage/connection", "DELETE: \(MyStorageServer.seen[2])")

        // Errors keep the server's own words and code; an old server's English message is shown as it comes.
        let errors: [(Int, String, String?, String?)] = [
            (400, #"{"error":{"code":"storage_bucket_not_found","message":"Não encontramos esse bucket."}}"#, "storage_bucket_not_found", "Não encontramos esse bucket."),
            (400, #"{"error":{"code":"storage_keys_refused","message":"O serviço recusou as chaves."}}"#, "storage_keys_refused", "O serviço recusou as chaves."),
            (403, #"{"error":{"code":"storage_person_only","message":"Só a pessoa logada no app pode fazer isso."}}"#, "storage_person_only", "Só a pessoa logada no app pode fazer isso."),
            (400, #"{"error":{"code":"invalid_request","message":"  "}}"#, "invalid_request", nil),
            (502, #"{"error":{"code":"storage_connection_failed","message":"Could not reach the bucket"}}"#, "storage_connection_failed", "Could not reach the bucket"),
            (404, "", nil, nil),
            (500, "<html>oops</html>", nil, nil),
        ]
        for (status, body, code, message) in errors {
            MyStorageServer.answers["PUT /api/agent/teams/team/mexerica-storage/connection"] = (status, body)
            do {
                _ = try await api.connect(form)
                check(false, "\(status) fails")
            } catch {
                check((error as? BotStorageAPI.Failed)?.code == code, "\(status) keeps its code")
                check(BotStorageAPI.message(error) == message, "\(status) shows \(message ?? "no message")")
            }
        }
        check(BotStorageAPI.message(URLError(.notConnectedToInternet)) == nil, "a network failure has no server words")
        MyStorageServer.answers["GET /api/agent/teams/team/mexerica-storage/connection"] = (404, "")
        do { _ = try await api.myStorage(); check(false, "an old server's 404 fails") } catch {}
        MyStorageServer.answers["GET /api/agent/teams/team/mexerica-storage/connection"] = (200, "[]")
        do { _ = try await api.myStorage(); check(false, "an unreadable answer fails") } catch {}
        MyStorageServer.seen = []
        do { _ = try await BotStorageAPI(token: "tok", teamId: nil, bot: "bot", base: base, session: session).myStorage(); check(false, "no team, no page") } catch {}
        do { try await BotStorageAPI(token: "tok", teamId: "../x", bot: "bot", base: base, session: session).disconnect(); check(false, "unsafe team") } catch {}
        check(MyStorageServer.seen.isEmpty, "a refused team id never reaches the server")

        // Upload: ask for the link with the file's size, then PUT the bytes from disk, without the sign-in.
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let local = folder.appendingPathComponent("recibo.pdf")
        try? Data("hello world".utf8).write(to: local)
        let done = file.replacingOccurrences(of: #""state":"pending""#, with: #""state":"ready""#)
        MyStorageServer.answers = [
            "POST /api/agent/bots/bot/mexerica-storage/files": (201, ticket),
            "PUT /api/mexerica-storage/objects/tk_1.a-b": (200, #"{"file":"# + done + "}"),
        ]
        MyStorageServer.seen = []
        MyStorageServer.headers = []
        let uploaded = try? await api.upload(local, name: "recibo.pdf", folder: "recebidos", contentType: "application/pdf")
        check(uploaded?.name == "recibo.pdf" && uploaded?.ready == true, "the uploaded file comes back ready")
        check(MyStorageServer.seen.count == 2, "two calls: \(MyStorageServer.seen)")
        let ask = MyStorageServer.seen.first ?? ""
        check(ask.hasPrefix("POST /api/agent/bots/bot/mexerica-storage/files?teamId=team {"), "the ask: \(ask)")
        let asked = BotStorageJSON.object(Data(ask.drop(while: { $0 != "{" }).utf8))
        check(asked?["folder"] as? String == "recebidos" && asked?["name"] as? String == "recibo.pdf"
              && (asked?["size"] as? NSNumber)?.intValue == 11 && asked?["contentType"] as? String == "application/pdf", "the ask names folder, name, size and type")
        // The bytes themselves are checked against a real local server in MexericaNoRedirectTests.
        check(MyStorageServer.seen.last?.hasPrefix("PUT /api/mexerica-storage/objects/tk_1.a-b") == true, "the bytes go to the ticket link: \(MyStorageServer.seen.last ?? "")")
        check(MyStorageServer.headers.last?["Authorization"] == nil && MyStorageServer.headers.last?["Content-Type"] == "application/pdf",
              "the PUT carries no sign-in, only the type")

        // Upload errors: the server's limit in its own words, a link elsewhere, and a refused PUT.
        MyStorageServer.answers["POST /api/agent/bots/bot/mexerica-storage/files"] = (413, #"{"error":{"code":"storage_file_too_large","message":"O arquivo passa do limite de 100 MB."}}"#)
        do { _ = try await api.upload(local, name: "recibo.pdf", folder: "recebidos", contentType: nil); check(false, "too large fails") } catch {
            check(BotStorageAPI.message(error) == "O arquivo passa do limite de 100 MB.", "the limit is shown in the server's words")
        }
        MyStorageServer.answers["POST /api/agent/bots/bot/mexerica-storage/files"] = (201, ticket.replacingOccurrences(of: "example.test/api", with: "evil.test"))
        MyStorageServer.seen = []
        do { _ = try await api.upload(local, name: "recibo.pdf", folder: "recebidos", contentType: nil); check(false, "a link elsewhere fails") } catch {
            check(error is BotStorageAPI.RefusedLink, "a link elsewhere is refused")
        }
        check(MyStorageServer.seen.count == 1, "no bytes go to a link elsewhere")
        MyStorageServer.answers["POST /api/agent/bots/bot/mexerica-storage/files"] = (201, ticket)
        MyStorageServer.answers["PUT /api/mexerica-storage/objects/tk_1.a-b"] = (403, #"{"error":{"code":"storage_ticket_expired","message":"O link expirou."}}"#)
        do { _ = try await api.upload(local, name: "recibo.pdf", folder: "recebidos", contentType: nil); check(false, "a refused PUT fails") } catch {
            check((error as? BotStorageAPI.Failed)?.code == "storage_ticket_expired" && BotStorageAPI.message(error) == "O link expirou.", "a refused PUT keeps its words")
        }
        // The cards: each service has its logo, a line of who it is good for, three steps, examples and its guide.
        let catalog = (try? JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: "Shared/Localizable.xcstrings")))) as? [String: Any]
        let strings = catalog?["strings"] as? [String: Any] ?? [:]
        func translated(_ key: String) -> Bool {
            let locales = (strings[key] as? [String: Any])?["localizations"] as? [String: Any] ?? [:]
            return ["es", "fr", "id", "ja", "ko", "pt-BR", "th", "zh-Hans", "zh-Hant"].allSatisfy { locales[$0] != nil }
        }
        for key in ["How to connect %@", "How to get the keys", "Access key", "Secret key", "Example: %@", "Where do I find this?",
                    "Your Bots' new files go to a storage space of yours. Mexerica tests it before saving.", "You pay the service directly."] {
            check(translated(key), "\"\(key)\" is translated in every language")
        }
        let slugs: [StorageService: String] = [.r2: "r2", .aws: "aws-s3", .b2: "backblaze-b2", .bunny: "bunny", .mamute: "mamute"]
        for service in StorageService.allCases {
            check(service.steps.count == 3, "\(service) has three steps")
            check(Set(service.steps).count == 3 && !service.summary.isEmpty, "\(service) has its own steps and summary")
            for text in [service.summary] + service.steps { check(translated(text), "\"\(text)\" is translated in every language") }
            check(service.steps.allSatisfy { !$0.contains("(") && $0.count <= 70 }, "\(service)'s steps are short, with nothing in parentheses")
            for help in [service.bucketHelp, service.placeHelp, service.keysHelp] { check(translated(help), "\"\(help)\" is translated in every language") }
            let slug = slugs[service]!
            check(service.guide(language: "pt-BR").absoluteString == "https://docs.mexerica.app/pt-br/storage/\(slug)", "\(service) guide in Portuguese")
            check(service.guide(language: "pt").absoluteString == "https://docs.mexerica.app/pt-br/storage/\(slug)", "\(service) guide for pt")
            for other in ["en", "es", "ja", "zh-Hans"] {
                check(service.guide(language: other).absoluteString == "https://docs.mexerica.app/en/storage/\(slug)", "\(service) guide in English for \(other)")
            }
            check(service.needsAddress ? service.fits(address: service.placeExample.replacingOccurrences(of: "…", with: "0123456789abcdef0123456789abcdef."))
                                       : MyStorageForm.validRegion(service.placeExample), "\(service)'s example looks like its address or region")
            check(!service.keyIdExample.isEmpty, "\(service) has an access key example")
            let folder = URL(fileURLWithPath: "nuphos-ios/Assets.xcassets/\(service.asset).imageset")
            let files = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
            check(files.contains("Contents.json") && files.contains { $0.hasPrefix(service.asset + ".") }, "\(service) has its logo")
            for svg in files where svg.hasSuffix(".svg") {
                let text = (try? String(contentsOf: folder.appendingPathComponent(svg), encoding: .utf8)) ?? ""
                check(!text.contains("currentColor") && !text.contains("1em"), "\(svg) draws the same in light and dark at a fixed size")
            }
        }
        check(MyStorageForm.validBucket(StorageService.bucketExample), "the bucket example is a valid name")
        check(StorageService.example("team-files") == "Example: team-files", "the example reads as one")

        // A picked photo is copied to a folder of its own; a failed copy leaves no folder behind.
        let scratch = FileManager.default.temporaryDirectory.appendingPathComponent("upload-copy-\(UUID().uuidString)", isDirectory: true)
        try? FileManager.default.createDirectory(at: scratch, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: scratch) }
        do {
            _ = try botUploadCopy(scratch.appendingPathComponent("missing.jpg"), into: scratch)
            check(false, "copying a missing file fails")
        } catch {
            check((try? FileManager.default.contentsOfDirectory(atPath: scratch.path))?.isEmpty == true, "a failed copy removes its folder")
        }
        let source = scratch.appendingPathComponent("praia.jpg")
        try? Data("jpg".utf8).write(to: source)
        let copied = try? botUploadCopy(source, into: scratch)
        check(copied.flatMap { try? Data(contentsOf: $0) } == Data("jpg".utf8), "the photo is copied")
        check(copied?.deletingLastPathComponent().deletingLastPathComponent().standardizedFileURL.path == scratch.standardizedFileURL.path,
              "the copy sits in a folder of its own")

        print("MyStorageTests passed")
    }
}

private extension MyStorageForm {
    func with(address: String) -> MyStorageForm {
        var copy = self
        copy.address = address
        return copy
    }
}
