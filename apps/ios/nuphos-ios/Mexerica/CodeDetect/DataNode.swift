import Foundation

/// Data as it was written: numbers stay text, names may repeat and keep their order.
indirect enum DataNode: Equatable, Sendable {
    struct Entry: Equatable, Sendable { let name: String, node: DataNode }

    /// "bare" is a value written without quotes.
    case value(String, bare: Bool)
    case items([DataNode], of: String?)
    case group([Entry])

    var count: Int {
        switch self {
        case .value: 0
        case .items(let items, _): items.count
        case .group(let entries): entries.count
        }
    }

    var isValue: Bool { if case .value = self { true } else { false } }
}

/// Reads JSON the shape already knows to be right.
private struct JsonReader {
    let units: CodeUnits
    var at: Int

    // Space, comma and colon.
    private mutating func skip() { while [32, 9, 13, 10, 44, 58].contains(units[at]) { at += 1 } }

    private mutating func word() -> String {
        var out: CodeUnits = []
        at += 1
        while units[at] != 34 {
            let unit = units[at]
            at += 1
            guard unit == 92 else { out.append(unit); continue }
            let next = units[at]
            at += 1
            switch next {
            case 98: out.append(8)
            case 102: out.append(12)
            case 110: out.append(10)
            case 114: out.append(13)
            case 116: out.append(9)
            case 117:
                let code = at + 4 <= units.count ? UInt16(units.text(at, at + 4), radix: 16) : nil
                if let code { out.append(code); at += 4 } else { out += [92, 117] }
            default: out.append(next)
            }
        }
        at += 1
        return out.text(0, out.count)
    }

    mutating func read() -> DataNode {
        skip()
        switch units[at] {
        case 34: return .value(word(), bare: false)
        case 123:
            var entries: [DataNode.Entry] = []
            at += 1
            skip()
            while units[at] != 125 {
                let name = word()
                entries.append(.init(name: name, node: read()))
                skip()
            }
            at += 1
            return .group(entries)
        case 91:
            var items: [DataNode] = []
            at += 1
            skip()
            while units[at] != 93 { items.append(read()); skip() }
            at += 1
            return .items(items, of: nil)
        default:
            let from = at
            while at < units.count, ![32, 9, 13, 10, 44, 125, 93].contains(units[at]) { at += 1 }
            return .value(units.text(from, at), bare: true)
        }
    }
}

struct DataTable: Equatable {
    let columns: [String]
    let rows: [[DataNode?]]
    private static let maxColumns = 24

    /// A list whose items have mostly the same names; nil when it reads better as a list.
    init?(_ items: [DataNode]) {
        guard items.count >= 2 else { return nil }
        var places: [String: Int] = [:], columns: [String] = [], rows: [[DataNode?]] = []
        for item in items {
            guard case .group(let entries) = item else { return nil }
            var row = [DataNode?](repeating: nil, count: Self.maxColumns)
            for entry in entries {
                let column = places[entry.name] ?? columns.count
                guard column < Self.maxColumns, row[column] == nil else { return nil }
                if column == columns.count { places[entry.name] = column; columns.append(entry.name) }
                row[column] = entry.node
            }
            rows.append(row)
        }
        guard columns.count >= 2, items.allSatisfy({ $0.count * 2 >= columns.count }) else { return nil }
        self.columns = columns
        self.rows = rows.map { Array($0.prefix(columns.count)) }
    }
}

enum DataReader {
    /// One value, or a list when the block has one value after another; nil when any of it is not JSON.
    static func json(_ source: String) -> DataNode? {
        let units = CodeUnits(of: source)
        var items: [DataNode] = [], at = 0
        while true {
            while at < units.count, CodeUnits.isSpace(units[at]) { at += 1 }
            guard at < units.count else { break }
            guard units[at] == 123 || units[at] == 91 else { return nil }
            let scan = JsonShape.scan(units, at)
            guard scan.status == .ok else { return nil }
            var reader = JsonReader(units: units, at: at)
            items.append(reader.read())
            at = scan.end
        }
        return items.count > 1 ? .items(items, of: nil) : items.first
    }

    /// The cells of a file with values set apart by commas, semicolons or tabs.
    static func table(_ source: String) -> [[String]] {
        let units = CodeUnits(of: source)
        var counts: [UInt16: Int] = [44: 0, 59: 0, 9: 0], isQuoted = false
        for unit in units.prefix(while: { $0 != 10 }) {
            if unit == 34 { isQuoted.toggle() } else if !isQuoted { counts[unit]? += 1 }
        }
        let separator = [UInt16(44), 59, 9].reduce(UInt16(44)) { (counts[$1] ?? 0) > (counts[$0] ?? 0) ? $1 : $0 }
        var rows: [[String]] = [], row: [String] = [], cell: CodeUnits = [], i = 0
        isQuoted = false
        func endRow() {
            row.append(cell.text(0, cell.count))
            cell = []
            if row.count > 1 || !row[0].isEmpty { rows.append(row) }
            row = []
        }
        while i < units.count {
            let unit = units[i], next = i + 1 < units.count ? units[i + 1] : 0
            if isQuoted {
                if unit != 34 { cell.append(unit) } else if next == 34 { cell.append(34); i += 1 } else { isQuoted = false }
            } else if unit == 34, cell.isEmpty { isQuoted = true
            } else if unit == separator {
                row.append(cell.text(0, cell.count))
                cell = []
            } else if unit == 10 { endRow() } else if unit != 13 || next != 10 { cell.append(unit) }
            i += 1
        }
        endRow()
        return rows
    }
}
