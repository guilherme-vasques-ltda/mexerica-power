import Charts
import SwiftUI

struct PieChartSlice: Identifiable, Equatable, Sendable {
    let id: String
    let label: String
    let value: Double
    let percentage: Double
}

struct PieChartData: Equatable, Sendable {
    static let maxSlices = 12

    let slices: [PieChartSlice]
    let total: Double

    /// Validates a pie/donut chart payload (1 series, values >= 0, total > 0) and groups slices above 12 into `otherLabel`.
    static func from(_ chart: ToolCard.Chart, otherLabel: String) -> PieChartData? {
        guard chart.series.count == 1, let seriesKey = chart.series.first?.key else { return nil }
        var entries: [(label: String, value: Double)] = []
        var total = 0.0
        for row in chart.rows {
            guard let v = row[seriesKey]?.numberValue, v.isFinite, v >= 0 else { return nil }
            let rawLabel = row[chart.xKey].map(Self.text)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            entries.append((rawLabel.isEmpty ? "—" : rawLabel, v))
            total += v
        }
        guard total > 0 else { return nil }
        entries.sort { $0.value > $1.value }

        let grouped: [(label: String, value: Double)]
        if entries.count > maxSlices {
            let head = Array(entries.prefix(maxSlices - 1))
            let tailSum = entries.dropFirst(maxSlices - 1).reduce(0.0) { $0 + $1.value }
            grouped = head + [(otherLabel, tailSum)]
        } else {
            grouped = entries
        }

        let slices = grouped.enumerated().map { index, entry in
            let pct = (entry.value / total * 1000).rounded() / 10
            return PieChartSlice(id: "\(index)-\(entry.label)", label: entry.label, value: entry.value, percentage: pct)
        }
        return PieChartData(slices: slices, total: total)
    }

    static func formatValue(_ value: Double) -> String {
        if value.rounded() == value {
            return String(Int(value))
        }
        return String(format: "%.2f", value)
    }

    private static func text(_ value: JSONValue) -> String {
        switch value {
        case .string(let s): s
        case .number(let n): n.rounded() == n ? String(Int(n)) : String(n)
        case .bool(let b): String(b)
        default: ""
        }
    }
}

struct PieChartBody: View {
    let data: PieChartData
    let isDonut: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ZStack {
                Charts.Chart(data.slices) { slice in
                    SectorMark(
                        angle: .value(slice.label, slice.value),
                        innerRadius: isDonut ? .ratio(0.56) : .ratio(0),
                        angularInset: 1.5
                    )
                    .foregroundStyle(by: .value("Slice", slice.label))
                    .cornerRadius(3)
                }
                .chartLegend(.hidden)
                .frame(minHeight: 190)

                if isDonut {
                    VStack(spacing: 2) {
                        Text(String(localized: "Total"))
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                        Text(PieChartData.formatValue(data.total))
                            .font(.subheadline.weight(.semibold).monospacedDigit())
                    }
                }
            }

            VStack(alignment: .leading, spacing: 4) {
                ForEach(data.slices) { slice in
                    HStack(spacing: 6) {
                        Text(slice.label)
                            .font(.caption)
                            .lineLimit(1)
                        Spacer(minLength: 8)
                        Text("\(PieChartData.formatValue(slice.value)) (\(String(format: "%.1f", slice.percentage))%)")
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(.secondary)
                    }
                }
            }
        }
    }
}
