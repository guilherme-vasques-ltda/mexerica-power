import Foundation
import Testing
@testable import nuphos_ios

enum PieChartTests {
    private static func makePart(type: String, seriesCount: Int = 1, rows: [[String: JSONValue]]) -> ChatPart.ToolPart {
        let series = (0..<seriesCount).map { i in
            JSONValue.object(["key": .string(i == 0 ? "value" : "extra\(i)"), "label": .string("S\(i)")])
        }
        let payload: [String: JSONValue] = [
            "type": .string(type),
            "title": .string("Share by channel"),
            "xKey": .string("channel"),
            "series": .array(series),
            "data": .array(rows.map(JSONValue.object)),
        ]
        return ChatPart.ToolPart(
            toolCallId: "call-1",
            toolName: "render_chart",
            isDynamic: false,
            state: .outputAvailable,
            input: .object(payload),
            output: .object(payload)
        )
    }

    @Test static func decodesValidPieAndDonut() {
        let rows: [[String: JSONValue]] = [
            ["channel": .string("Direct"), "value": .number(25)],
            ["channel": .string("Organic"), "value": .number(75)],
        ]
        guard case .chart(_, let chart) = ToolCard(makePart(type: "donut", rows: rows)) else {
            Issue.record("Expected ToolCard.chart")
            return
        }
        let data = PieChartData.from(chart, otherLabel: "Other")
        #expect(data?.total == 100)
        #expect(data?.slices.first?.label == "Organic")
        #expect(data?.slices.first?.percentage == 75)
    }

    @Test static func rejectsInvalidPieSoBarFallbackCanRun() {
        let negativeRows: [[String: JSONValue]] = [
            ["channel": .string("A"), "value": .number(10)],
            ["channel": .string("B"), "value": .number(-5)],
        ]
        if case .chart(_, let negChart) = ToolCard(makePart(type: "pie", rows: negativeRows)) {
            #expect(PieChartData.from(negChart, otherLabel: "Other") == nil)
        }
        let twoSeriesRows: [[String: JSONValue]] = [
            ["channel": .string("A"), "value": .number(10), "extra1": .number(5)],
        ]
        if case .chart(_, let multiChart) = ToolCard(makePart(type: "pie", seriesCount: 2, rows: twoSeriesRows)) {
            #expect(PieChartData.from(multiChart, otherLabel: "Other") == nil)
        }
    }

    @Test static func groupsSlicesBeyondTwelveIntoOther() {
        let rows: [[String: JSONValue]] = (1...15).map { i in
            ["channel": .string("Ch \(i)"), "value": .number(Double(i))]
        }
        guard case .chart(_, let chart) = ToolCard(makePart(type: "pie", rows: rows)) else {
            Issue.record("Expected ToolCard.chart")
            return
        }
        let data = PieChartData.from(chart, otherLabel: "Other")
        #expect(data?.slices.count == 12)
        #expect(data?.slices.last?.label == "Other")
        #expect(data?.slices.last?.value == 10)
    }
}
