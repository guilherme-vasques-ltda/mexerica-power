import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
#if canImport(Glibc)
import Glibc
#elseif canImport(Darwin)
import Darwin
#endif

/// A local HTTP server: `/redirect/<status>/...` answers that status with a Location to `/stolen`,
/// `/stolen` and anything else answer 201. Every request it receives is kept.
nonisolated final class LocalServer: @unchecked Sendable {
    struct Seen: Equatable {
        let method: String
        let path: String
        let body: String
    }

    private let lock = NSLock()
    private var received: [Seen] = []
    private let socketFd: Int32
    let port: UInt16

    var seen: [Seen] {
        lock.lock()
        defer { lock.unlock() }
        return received
    }

    init() {
        #if canImport(Glibc)
        let fd = socket(AF_INET, Int32(SOCK_STREAM.rawValue), 0)
        #else
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        #endif
        var reuse: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &reuse, socklen_t(MemoryLayout<Int32>.size))
        var address = sockaddr_in()
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = 0
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        #if canImport(Darwin)
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        #endif
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        _ = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, length) } }
        _ = withUnsafeMutablePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(fd, $0, &length) }
        }
        port = UInt16(bigEndian: address.sin_port)
        listen(fd, 16)
        socketFd = fd
        Thread { [self] in serve() }.start()
    }

    var base: URL { URL(string: "http://127.0.0.1:\(port)")! }

    private func serve() {
        while true {
            let client = accept(socketFd, nil, nil)
            if client < 0 { return }
            handle(client)
            close(client)
        }
    }

    private func handle(_ client: Int32) {
        var bytes = [UInt8]()
        var buffer = [UInt8](repeating: 0, count: 4096)
        var headerEnd: Int?
        var contentLength = 0
        while true {
            if let end = headerEnd, bytes.count >= end + contentLength { break }
            let count = recv(client, &buffer, buffer.count, 0)
            if count <= 0 { break }
            bytes += buffer[0..<count]
            if headerEnd == nil, let range = String(decoding: bytes, as: UTF8.self).range(of: "\r\n\r\n") {
                let head = String(decoding: bytes, as: UTF8.self)[..<range.lowerBound]
                headerEnd = head.utf8.count + 4
                for line in head.split(separator: "\r\n") where line.lowercased().hasPrefix("content-length:") {
                    contentLength = Int(line.split(separator: ":")[1].trimmingCharacters(in: .whitespaces)) ?? 0
                }
            }
        }
        let text = String(decoding: bytes, as: UTF8.self)
        let requestLine = text.split(separator: "\r\n").first?.split(separator: " ") ?? []
        let method = requestLine.count > 1 ? String(requestLine[0]) : ""
        let path = requestLine.count > 1 ? String(requestLine[1]) : ""
        let body = headerEnd.map { String(decoding: bytes.dropFirst($0), as: UTF8.self) } ?? ""
        lock.lock()
        received.append(Seen(method: method, path: path, body: body))
        lock.unlock()
        var answer = "HTTP/1.1 201 Created\r\nContent-Type: application/json\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}"
        let parts = path.split(separator: "/")
        if parts.count > 1, parts[0] == "redirect", let status = Int(parts[1]) {
            answer = "HTTP/1.1 \(status) Moved\r\nLocation: http://127.0.0.1:\(port)/stolen\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        }
        _ = answer.utf8CString.withUnsafeBufferPointer { send(client, $0.baseAddress, $0.count - 1, 0) }
    }
}

nonisolated(unsafe) var failures = 0

func check(_ condition: Bool, _ message: String) {
    if !condition {
        failures += 1
        print("FAIL: \(message)")
    }
}

@main
struct MexericaNoRedirectTests {
    static func main() async {
        let server = LocalServer()
        let state = "STATE-MARK-41c2", code = "CODE-MARK-9e07"
        let secret = #"{"state":"\#(state)","code":"\#(code)"}"#

        let marker = "MARKER-7f3a9c-secret-value"
        let mcp = #"{"name":"Homelab","url":"https://mcp.example.com/mcp","headers":[{"name":"Authorization","value":"Bearer \#(marker)"}]}"#
        let calls = [("the sign-in's completion", "teams/t/composio-connections/complete", secret, [state, code]),
                     ("an MCP server's create call", "teams/t/mcp-servers", mcp, [marker])]
        for (call, route, body, secrets) in calls {
            for status in [301, 302, 303, 307, 308] {
                let path = "/redirect/\(status)/\(route)"
                let before = server.seen.count
                let request = MexericaNoRedirect.request("POST", server.base.appending(path: path), token: "tok", headers: [:],
                                                         body: Data(body.utf8))
                var refused: Error?
                do { _ = try await MexericaNoRedirect.data(for: request) } catch { refused = error }
                try? await Task.sleep(nanoseconds: 200_000_000)
                let after = Array(server.seen.dropFirst(before))
                check(refused as? MexericaNoRedirect.Redirected == .init(status: status), "a \(status) to \(call) fails")
                check(after.map(\.path) == [path], "after a \(status) to \(call), the redirect's target receives nothing")
                check(after.filter { seen in secrets.contains { seen.body.contains($0) } }.count == 1,
                      "after a \(status) to \(call), its secret is sent once, to the server alone")
            }
        }

        let before = server.seen.count
        let request = MexericaNoRedirect.request("POST", server.base.appending(path: "/teams/t/composio-connections/complete"),
                                                 token: "tok", headers: ["x-atlas-client": "test"], body: Data(secret.utf8))
        let answered = try? await MexericaNoRedirect.data(for: request)
        check(answered?.1.statusCode == 201 && answered.map { String(decoding: $0.0, as: UTF8.self) } == #"{"ok":true}"#,
              "the plain call still answers")
        check(server.seen.dropFirst(before).map(\.body) == [secret], "the plain call sends its body once")
        let created = try? await MexericaNoRedirect.data(for: MexericaNoRedirect.request(
            "POST", server.base.appending(path: "/teams/t/mcp-servers"), token: "tok", headers: [:], body: Data(mcp.utf8)))
        check(created?.1.statusCode == 201 && server.seen.last?.body == mcp, "a server is still created")
        check(request.value(forHTTPHeaderField: "authorization") == "Bearer tok"
              && request.value(forHTTPHeaderField: "x-atlas-client") == "test"
              && request.value(forHTTPHeaderField: "content-type") == "application/json", "the call's headers")

        // A download through a real URLSession with the refusing delegate: the 3xx is an error, its target never asked,
        // and nothing is written; a plain answer lands whole.
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        for status in [301, 302, 303, 307, 308] {
            let path = "/redirect/\(status)/mexerica-storage/objects/t1"
            let start = server.seen.count
            let target = folder.appendingPathComponent("hop-\(status)")
            var refused: Error?
            do { _ = try await MexericaNoRedirect.download(for: URLRequest(url: server.base.appending(path: path)), to: target) } catch { refused = error }
            try? await Task.sleep(nanoseconds: 200_000_000)
            check(refused as? MexericaNoRedirect.Redirected == .init(status: status), "a \(status) download fails")
            check(server.seen.dropFirst(start).map(\.path) == [path], "after a \(status) download, the redirect's target receives nothing")
            check(!FileManager.default.fileExists(atPath: target.path), "a \(status) download leaves no file")
        }
        let landed = folder.appendingPathComponent("plain")
        let plain = try? await MexericaNoRedirect.download(for: URLRequest(url: server.base.appending(path: "/mexerica-storage/objects/t1")), to: landed)
        check(plain?.statusCode == 201 && (try? String(contentsOf: landed, encoding: .utf8)) == #"{"ok":true}"#, "a plain download lands whole")

        // An upload streamed from a file (MEP-1270): the 3xx is an error and its target never receives the bytes;
        // a plain answer gets the whole file once.
        let source = folder.appendingPathComponent("recibo.pdf")
        try? Data("bytes-from-disk-5b1e".utf8).write(to: source)
        for status in [301, 302, 303, 307, 308] {
            let path = "/redirect/\(status)/mexerica-storage/objects/u1"
            let start = server.seen.count
            var put = URLRequest(url: server.base.appending(path: path))
            put.httpMethod = "PUT"
            var refused: Error?
            do { _ = try await MexericaNoRedirect.upload(for: put, fromFile: source) } catch { refused = error }
            try? await Task.sleep(nanoseconds: 200_000_000)
            check(refused as? MexericaNoRedirect.Redirected == .init(status: status), "a \(status) upload fails")
            check(server.seen.dropFirst(start).map(\.path) == [path], "after a \(status) upload, the redirect's target receives nothing")
        }
        var put = URLRequest(url: server.base.appending(path: "/mexerica-storage/objects/u1"))
        put.httpMethod = "PUT"
        let start = server.seen.count
        let sent = try? await MexericaNoRedirect.upload(for: put, fromFile: source)
        check(sent?.1.statusCode == 201 && server.seen.dropFirst(start).map(\.body) == ["bytes-from-disk-5b1e"]
              && server.seen.last?.method == "PUT", "a plain upload sends the file's bytes once")
        try? FileManager.default.removeItem(at: folder)

        if failures > 0 { exit(1) }
        print("MexericaNoRedirectTests passed")
    }
}
