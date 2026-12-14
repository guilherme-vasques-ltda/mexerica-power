import Foundation

nonisolated enum McpDeviceBinding {
    static func matchesDevice(_ localId: String, _ localKey: Data, _ registeredId: String, _ registeredKey: Data,
                              _ enrolled: Bool, _ unlocked: Bool) -> Bool {
        enrolled && unlocked && !localId.isEmpty && localId.utf8.elementsEqual(registeredId.utf8)
            && localKey.count == 32 && localKey.contains { $0 != 0 } && localKey == registeredKey
    }

    static func matchesReadScope(_ approved: [String], _ granted: [String], _ ttl: Int?) -> Bool {
        guard let ttl, (1...900).contains(ttl), (1...100).contains(approved.count), approved.count == granted.count,
              Set(approved).count == approved.count, Set(approved) == Set(granted) else { return false }
        return approved.allSatisfy { scope in
            scope.utf8.count <= 128 && scope.range(of: #"^(?:[a-zA-Z0-9_.-]+:)*read\z"#, options: .regularExpression) != nil
        }
    }
}
