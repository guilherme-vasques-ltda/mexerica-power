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

        // A redirect leaves only for our own server or a signed link, or stays within the site that was chosen.
        func follows(_ from: String, _ to: String) -> Bool {
            ExternalImagePolicy.followsRedirect(from: URL(string: from)!, to: URL(string: to)!, serverOrigins: server)
        }
        check(follows("https://api.example-server.test/a", "https://api.example-server.test/b"), "our server may redirect within itself")
        check(!follows("https://api.example-server.test/a", "https://tracker.example.com/pixel.png"), "our server may not send the load to another site")
        check(follows("https://tracker.example.com/a", "https://tracker.example.com/b"), "the site the person chose may redirect within itself")
        check(follows("https://Tracker.example.com./a", "https://tracker.example.com/b"), "case and a trailing dot are the same site")
        check(!follows("https://tracker.example.com/a", "https://other.example.com/b"), "a chosen site may not send the load to another site")
        check(!follows("https://tracker.example.com/a", "http://tracker.example.com/b"), "a redirect never drops to http")
        check(!follows("https://tracker.example.com/a", "https://cdn.nuphos.ai/b"), "a redirect never reaches the origin's host")
        check(follows("https://tracker.example.com/a", "https://api.example-server.test/b"), "a chosen site may redirect to our own server")
        check(follows("https://tracker.example.com/a", "https://acct.r2.cloudflarestorage.com/b/o.png?X-Amz-Signature=abc"), "or to a signed attachment link")

        let a = URL(string: "https://tracker.example.test/a.png")!
        let b = URL(string: "https://tracker.example.test/b.png")!
        check(!ExternalImageApprovals.shared.contains(a), "nothing is approved at first")
        ExternalImageApprovals.shared.approve(a)
        check(ExternalImageApprovals.shared.contains(a), "a tap approves that image")
        check(!ExternalImageApprovals.shared.contains(b), "and only that image")

        // Every image a message carries, however it is written, is judged by the same rules: only ours loads by itself.
        let text = """
        ![a](https://tracker-one.example.com/a.png)
        <img src="https://tracker-two.example.com/b.png" width="40">
        Inline ![c](https://tracker-three.example.com/c.png) text [![d](https://tracker-four.example.com/d.png)](https://example.com)
        | A | B |
        |---|---|
        | ![e](https://tracker-five.example.com/e.png) | <img src="https://api.example-server.test/files/own.png"> |
        """
        let urls = MarkdownImages.segments(of: text).compactMap { segment -> URL? in
            if case .image(let url, _) = segment { return url }
            return nil
        }
        check(urls.count == 6, "six images in the message, got \(urls)")
        check(urls.filter { ExternalImagePolicy.autoLoads($0, serverOrigins: server) }.map(\.lastPathComponent) == ["own.png"], "only our own image loads by itself")
        check(urls.filter { !ExternalImagePolicy.autoLoads($0, serverOrigins: server) }.allSatisfy { ExternalImagePolicy.cardHost($0) != nil }, "every other one gets a card")
        print("ExternalImagePolicy tests passed")
    }
}
