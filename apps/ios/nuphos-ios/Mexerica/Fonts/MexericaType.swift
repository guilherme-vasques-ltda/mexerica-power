import CoreText
import SwiftUI

/// Keep the desktop's rounded letterforms at phone sizes. Use the variable
/// weight axis so the title can be fuller than the short labels underneath.
struct MexericaType: ViewModifier {
    @ScaledMetric private var size: CGFloat
    let weight: CGFloat
    private let spacing: CGFloat

    init(_ size: CGFloat, relativeTo style: Font.TextStyle, weight: CGFloat, spacing: CGFloat = 0) {
        _size = ScaledMetric(wrappedValue: size, relativeTo: style)
        self.weight = weight
        self.spacing = spacing
    }

    func body(content: Content) -> some View {
        // The font's registered PostScript name is the first instance in Nunito.ttf.
        let base = CTFontDescriptorCreateWithNameAndSize("Nunito-ExtraLight" as CFString, size)
        let descriptor = CTFontDescriptorCreateCopyWithVariation(base, NSNumber(value: 0x77676874), weight) // wght
        let font = CTFontCreateWithFontDescriptor(descriptor, size, nil)
        content.font(Font(font)).tracking(spacing * size)
    }
}
