import Foundation

#if os(Linux)
// Foundation on Linux has no String(localized:); tests built there read the English text.
extension String {
    init(localized value: String) { self = value }
}
#endif
