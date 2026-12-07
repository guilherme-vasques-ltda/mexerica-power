import Foundation

/// The chat's inline HTML viewer (`nuphos-visualize` blocks) stays off on iOS, as on Android:
/// such a block shows as plain code until the viewer is turned on here on purpose.
enum MexericaVisualize {
    static let enabled = false
}
