import Foundation

/// How strong a Vault password looks (MEP-1017), for the meter only, as Desktop's
/// `src/mexerica/vault-password/strength.ts`: length counts most, then variety; a repeated or common
/// pattern counts as weak. The server never sees the password, so this is the one place that asks for
/// a strong one. Lengths count as JavaScript does, so both apps agree on the same password.
nonisolated enum VaultPasswordStrength {
    private static let common = ["1234", "abcd", "qwer", "asdf", "senha", "password", "mexerica", "0000", "1111", "aaaa"]

    /// 0 too short, 1 weak, 2 fair, 3 good, 4 strong.
    static func score(_ password: String) -> Int {
        let length = password.utf16.count
        guard length >= VaultPasswordCrypto.minPasswordLength else { return 0 }
        let scalars = password.unicodeScalars
        let lower = scalars.contains { ("a"..."z").contains($0) }
        let upper = scalars.contains { ("A"..."Z").contains($0) }
        let digit = scalars.contains { ("0"..."9").contains($0) }
        let space = scalars.contains { $0.properties.isWhitespace }
        let other = scalars.contains {
            !("a"..."z").contains($0) && !("A"..."Z").contains($0) && !("0"..."9").contains($0) && !$0.properties.isWhitespace
        }
        let kinds = [lower, upper, digit, other, space].filter { $0 }.count
        let lowered = password.lowercased()
        let distinct = Set(lowered.unicodeScalars).count
        var score = 1
        if length >= 16 { score += 1 }
        if length >= 20 { score += 1 }
        if kinds >= 3 { score += 1 }
        if Double(distinct) < Double(length) / 3 || common.contains(where: lowered.contains) { score = min(score, 1) }
        return min(score, 4)
    }

    /// The password may be used: long enough, and not weak.
    static func strongEnough(_ password: String) -> Bool { score(password) >= 2 }
}
