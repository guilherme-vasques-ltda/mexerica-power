// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// Compact brand credit shown at the bottom of presentation and sign-in screens.
struct MadeInBrazilFooter: View {
    private static let authorURL = URL(string: "https://x.com/ga_vasques")!
    var textColor: Color = Theme.muted
    var linkColor: Color = Theme.heading

    var body: some View {
        VStack(spacing: 3) {
            HStack(spacing: 5) {
                Text(verbatim: "Made in Brazil")
                BrazilFlagMark()
                Text(verbatim: "- por Guilherme Vasques")
            }
            Link(destination: Self.authorURL) {
                HStack(spacing: 4) {
                    XSocialMark()
                    Text(verbatim: "@ga_vasques").underline()
                }
                .fontWeight(.semibold)
                .foregroundStyle(linkColor)
            }
            .accessibilityLabel("X @ga_vasques")
        }
        .font(.caption2)
        .foregroundStyle(textColor)
        .frame(maxWidth: .infinity)
    }
}

private struct BrazilFlagMark: View {
    var body: some View {
        Canvas { ctx, size in
            let rect = CGRect(origin: .zero, size: size)
            let green = Path(roundedRect: rect, cornerRadius: 2)
            ctx.fill(green, with: .color(Color(red: 0.0, green: 0.608, blue: 0.227)))

            var diamond = Path()
            diamond.move(to: CGPoint(x: size.width * 0.5, y: size.height * 0.12))
            diamond.addLine(to: CGPoint(x: size.width * 0.88, y: size.height * 0.5))
            diamond.addLine(to: CGPoint(x: size.width * 0.5, y: size.height * 0.88))
            diamond.addLine(to: CGPoint(x: size.width * 0.12, y: size.height * 0.5))
            diamond.closeSubpath()
            ctx.fill(diamond, with: .color(Color(red: 1.0, green: 0.875, blue: 0.0)))

            let diameter = size.height * 0.45
            let circle = CGRect(
                x: (size.width - diameter) / 2,
                y: (size.height - diameter) / 2,
                width: diameter,
                height: diameter
            )
            ctx.fill(Path(ellipseIn: circle), with: .color(Color(red: 0.0, green: 0.153, blue: 0.463)))
        }
        .frame(width: 16, height: 11)
        .accessibilityHidden(true)
    }
}

private struct XSocialMark: View {
    var body: some View {
        Canvas { ctx, size in
            let w = size.width
            let h = size.height
            var path = Path()
            path.move(to: CGPoint(x: w * 0.12, y: h * 0.10))
            path.addLine(to: CGPoint(x: w * 0.88, y: h * 0.90))
            path.move(to: CGPoint(x: w * 0.88, y: h * 0.10))
            path.addLine(to: CGPoint(x: w * 0.12, y: h * 0.90))
            ctx.stroke(path, with: .foreground, style: StrokeStyle(lineWidth: 1.5, lineCap: .round))
        }
        .frame(width: 10, height: 10)
        .accessibilityHidden(true)
    }
}
