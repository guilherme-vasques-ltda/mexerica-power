import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

@main
enum ExternalImagePolicyTests {
    static func main() {
        let server = [URL(string: "https://api.example-server.test")!]
        func loads(_ address: String) -> Bool {
            guard let url = URL(string: address) else { return false }
            return ExternalImagePolicy.autoLoads(url, serverOrigins: server)
        }

        check(loads("https://api.example-server.test/files/a.png"), "our own server loads on its own")
        check(loads("https://API.Example-Server.test./files/a.png"), "case and a trailing dot do not change the server")
        check(loads("https://api.example-server.test:443/files/a.png"), "the default port is the same origin")

        for address in [
            "https://example.com/pixel.png?d=secret",
            "https://cdn.example-server.test/a.png",
            "https://example-server.test/a.png",
            "https://api.example-server.test:8443/a.png",
            "https://api.example-server.test.evil.test/a.png",
        ] {
            check(!loads(address), "another site waits for a tap: \(address)")
        }

        for address in [
            "https://api.example-server.test@evil.test/a.png",
            "https://api.example-server.test:pw@evil.test/a.png",
            "https://evil.test/https://api.example-server.test/a.png",
            "https://evil.test/?u=https://api.example-server.test/a.png",
            "https://evil.test\\@api.example-server.test/a.png",
        ] {
            check(!loads(address), "a look-alike address is not our server: \(address)")
        }

        for address in [
            "http://api.example-server.test/a.png",
            "file:///etc/hosts",
            "data:image/png;base64,AAAA",
            "//api.example-server.test/a.png",
        ] {
            check(!loads(address), "only https loads: \(address)")
        }

        check(loads("https://acct.r2.cloudflarestorage.com/bucket/o.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=abc"), "a signed R2 link loads")
        check(!loads("https://acct.r2.cloudflarestorage.com/bucket/o.png"), "an unsigned R2 link waits for a tap")
        check(!loads("https://r2.cloudflarestorage.com.evil.test/b/o.png?X-Amz-Signature=abc"), "a look-alike R2 host waits for a tap")
        check(!loads("http://acct.r2.cloudflarestorage.com/b/o.png?X-Amz-Signature=abc"), "a signed R2 link over http never loads")

        check(!ExternalImagePolicy.autoLoads(URL(string: "https://nuphos.ai/a.png")!, serverOrigins: [URL(string: "https://nuphos.ai")!]), "the origin's host stays blocked")
        check(!ExternalImagePolicy.autoLoads(URL(string: "https://api.mexerica.app/_reply-images/0123456789abcdef01234567")!,
                                              serverOrigins: [URL(string: "https://api.mexerica.app")!]), "a reply marker is never fetched")

        check(ExternalImagePolicy.cardHost(URL(string: "https://Example.com./pixel.png")!) == "example.com", "the card names the domain")
        check(ExternalImagePolicy.cardHost(URL(string: "http://example.com/a.png")!) == nil, "http gets no card")
        check(ExternalImagePolicy.cardHost(URL(string: "https://user:pw@example.com/a.png")!) == nil, "an address with credentials gets no card")
        check(ExternalImagePolicy.cardHost(URL(string: "https://cdn.nuphos.ai/a.png")!) == nil, "the origin's host gets no card")

        let a = URL(string: "https://tracker.example.test/a.png")!
        let b = URL(string: "https://tracker.example.test/b.png")!
        check(!ExternalImageApprovals.shared.contains(a), "nothing is approved at first")
        ExternalImageApprovals.shared.approve(a)
        check(ExternalImageApprovals.shared.contains(a), "a tap approves that image")
        check(!ExternalImageApprovals.shared.contains(b), "and only that image")

        print("ExternalImagePolicy tests passed")
    }
}
