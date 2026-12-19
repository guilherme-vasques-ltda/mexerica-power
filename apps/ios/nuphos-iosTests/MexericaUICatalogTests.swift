import Foundation
import Testing
@testable import nuphos_ios

enum MexericaUICatalogTests {
    @Test static func announcedIdsAreCatalogIdsEachOnce() {
        for id in MexericaUICatalog.announced {
            #expect(id.range(of: "^[a-z0-9]+(-[a-z0-9]+)*@[1-9][0-9]*$", options: .regularExpression) != nil, "\(id)")
        }
        #expect(Set(MexericaUICatalog.announced).count == MexericaUICatalog.announced.count)
    }
}
