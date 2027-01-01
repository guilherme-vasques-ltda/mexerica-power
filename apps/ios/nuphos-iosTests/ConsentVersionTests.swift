import Testing
@testable import nuphos_ios

/// A server one version behind refuses a notice it does not know, so it is sent the one it answered with.
struct ConsentVersionTests {
    @Test func namesTheNoticeTheServerKnows() {
        let shown = AccountAPI.shownConsentVersion
        #expect(AccountAPI.consentVersion(server: nil) == shown)
        #expect(AccountAPI.consentVersion(server: shown) == shown)
        #expect(AccountAPI.consentVersion(server: "2026-09-28") == "2026-09-28")
        #expect(AccountAPI.consentVersion(server: "2099-01-01") == shown)
    }
}
