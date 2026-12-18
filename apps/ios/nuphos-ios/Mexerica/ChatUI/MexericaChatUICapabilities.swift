import Foundation

/// Inline UI catalog IDs this iOS build can render natively.
/// Phase 3 (MEP-1106) adds native block IDs here as each renderer lands.
enum MexericaChatUICapabilities {
    static let supportedCatalog: [String] = []

    /// Reads the server's `GET /agent/bots/capabilities` announcement for inline UI blocks (MEP-52).
    static func serverSupportsRenderUI(_ payload: [String: JSONValue]?) -> Bool {
        payload?["chatUiRender"]?.boolValue == true
    }
}
