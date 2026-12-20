import Foundation

/// Argon2id (RFC 9106, version 0x13) in plain Swift, for the Vault password (MEP-1017). CryptoKit has
/// no Argon2 and the app ships no package with one, so it lives here, written from the RFC: BLAKE2b
/// (RFC 7693), the variable-length hash H', the memory fill and the data-independent then
/// data-dependent indexing of Argon2id. VaultPasswordTests checks it against the RFC 9106 Argon2id
/// vector and the server's client-contract.json vectors. The hot loops ask for speed even in a debug
/// build, so the app's tests do not take minutes over 64 MiB.
nonisolated enum Argon2id {
    struct Invalid: Error {}

    /// The tag of `password` with `salt`; `memoryKiB` counts 1 KiB blocks, as the contract says.
    static func hash(
        password: Data, salt: Data, iterations: Int, memoryKiB: Int, parallelism: Int,
        length: Int = 32, secret: Data = Data(), associated: Data = Data()
    ) throws -> Data {
        guard parallelism >= 1, parallelism <= 0xFFFFFF, iterations >= 1, length >= 4,
              memoryKiB >= 8 * parallelism, salt.count >= 8 else { throw Invalid() }
        var h0Input = Data()
        for value in [parallelism, length, memoryKiB, iterations, 0x13, 2] { h0Input.append(le32(value)) }
        for part in [password, salt, secret, associated] {
            h0Input.append(le32(part.count))
            h0Input.append(part)
        }
        let h0 = Blake2b.hash(h0Input, length: 64)

        let lanes = parallelism
        let blocks = 4 * lanes * (memoryKiB / (4 * lanes))
        let laneLength = blocks / lanes
        let memory = UnsafeMutablePointer<UInt64>.allocate(capacity: blocks * 128)
        memory.initialize(repeating: 0, count: blocks * 128)
        defer {
            memory.update(repeating: 0, count: blocks * 128)
            memory.deallocate()
        }

        for lane in 0..<lanes {
            for column in 0..<2 {
                let block = variableHash(h0 + le32(column) + le32(lane), length: 1024)
                load(block, into: memory + (lane * laneLength + column) * 128)
            }
        }

        let filler = Filler(memory: memory, lanes: lanes, laneLength: laneLength, blocks: blocks, passes: iterations)
        defer { filler.release() }
        for pass in 0..<iterations {
            for slice in 0..<4 {
                for lane in 0..<lanes { filler.segment(pass: pass, lane: lane, slice: slice) }
            }
        }

        var last = [UInt64](repeating: 0, count: 128)
        for lane in 0..<lanes {
            let block = memory + (lane * laneLength + laneLength - 1) * 128
            for i in 0..<128 { last[i] ^= block[i] }
        }
        var final = Data(capacity: 1024)
        for word in last { withUnsafeBytes(of: word.littleEndian) { final.append(contentsOf: $0) } }
        return variableHash(final, length: length)
    }

    private static func le32(_ value: Int) -> Data {
        withUnsafeBytes(of: UInt32(truncatingIfNeeded: value).littleEndian) { Data($0) }
    }

    /// H' of RFC 9106 section 3.3.
    static func variableHash(_ input: Data, length: Int) -> Data {
        let prefixed = le32(length) + input
        if length <= 64 { return Blake2b.hash(prefixed, length: length) }
        let rounds = (length + 31) / 32 - 2
        var out = Data(capacity: length)
        var v = Blake2b.hash(prefixed, length: 64)
        out.append(v.prefix(32))
        for _ in 1..<rounds {
            v = Blake2b.hash(v, length: 64)
            out.append(v.prefix(32))
        }
        out.append(Blake2b.hash(v, length: length - 32 * rounds))
        return out
    }

    private static func load(_ bytes: Data, into block: UnsafeMutablePointer<UInt64>) {
        bytes.withUnsafeBytes { raw in
            for i in 0..<128 { block[i] = UInt64(littleEndian: raw.loadUnaligned(fromByteOffset: i * 8, as: UInt64.self)) }
        }
    }

    /// Fills the memory segment by segment; its scratch blocks are wiped and freed by `release`.
    private struct Filler {
        let memory: UnsafeMutablePointer<UInt64>
        let lanes: Int
        let laneLength: Int
        let segmentLength: Int
        let blocks: Int
        let passes: Int
        /// zero, input, addresses, copy, r, t: six blocks of scratch.
        let scratch: UnsafeMutablePointer<UInt64>

        init(memory: UnsafeMutablePointer<UInt64>, lanes: Int, laneLength: Int, blocks: Int, passes: Int) {
            self.memory = memory
            self.lanes = lanes
            self.laneLength = laneLength
            segmentLength = laneLength / 4
            self.blocks = blocks
            self.passes = passes
            scratch = .allocate(capacity: 128 * 6)
            scratch.initialize(repeating: 0, count: 128 * 6)
        }

        func release() {
            scratch.update(repeating: 0, count: 128 * 6)
            scratch.deallocate()
        }

        @_optimize(speed)
        func segment(pass: Int, lane: Int, slice: Int) {
            let independent = pass == 0 && slice < 2
            let zero = scratch, input = scratch + 128, addresses = scratch + 256
            for i in 0..<384 { scratch[i] = 0 }
            if independent {
                input[0] = UInt64(pass)
                input[1] = UInt64(lane)
                input[2] = UInt64(slice)
                input[3] = UInt64(blocks)
                input[4] = UInt64(passes)
                input[5] = 2
            }
            var start = 0
            if pass == 0 && slice == 0 {
                start = 2
                if independent { nextAddresses(zero: zero, input: input, addresses: addresses) }
            }
            var current = lane * laneLength + slice * segmentLength + start
            var previous = current % laneLength == 0 ? current + laneLength - 1 : current - 1
            for index in start..<segmentLength {
                if current % laneLength == 1 { previous = current - 1 }
                let random: UInt64
                if independent {
                    if index % 128 == 0 { nextAddresses(zero: zero, input: input, addresses: addresses) }
                    random = addresses[index % 128]
                } else {
                    random = memory[previous * 128]
                }
                var refLane = Int((random >> 32) % UInt64(lanes))
                if pass == 0 && slice == 0 { refLane = lane }
                let refIndex = referenceIndex(
                    pass: pass, slice: slice, index: index, random: random & 0xFFFF_FFFF, sameLane: refLane == lane
                )
                compress(
                    previous: memory + previous * 128, reference: memory + (refLane * laneLength + refIndex) * 128,
                    into: memory + current * 128, xor: pass != 0
                )
                current += 1
                previous += 1
            }
        }

        private func referenceIndex(pass: Int, slice: Int, index: Int, random: UInt64, sameLane: Bool) -> Int {
            let area: Int
            if pass == 0 {
                if slice == 0 {
                    area = index - 1
                } else if sameLane {
                    area = slice * segmentLength + index - 1
                } else {
                    area = slice * segmentLength + (index == 0 ? -1 : 0)
                }
            } else {
                area = laneLength - segmentLength + (sameLane ? index - 1 : (index == 0 ? -1 : 0))
            }
            var relative = (random &* random) >> 32
            relative = UInt64(area - 1) &- ((UInt64(area) &* relative) >> 32)
            let start = pass != 0 && slice != 3 ? (slice + 1) * segmentLength : 0
            return (start + Int(relative)) % laneLength
        }

        private func nextAddresses(zero: UnsafeMutablePointer<UInt64>, input: UnsafeMutablePointer<UInt64>, addresses: UnsafeMutablePointer<UInt64>) {
            let copy = scratch + 384
            input[6] &+= 1
            compress(previous: zero, reference: input, into: copy, xor: false)
            compress(previous: zero, reference: copy, into: addresses, xor: false)
        }

        /// G of RFC 9106 section 3.5: next = P(previous ⊕ reference) ⊕ previous ⊕ reference, ⊕ next after the first pass.
        @_optimize(speed)
        private func compress(previous: UnsafePointer<UInt64>, reference: UnsafePointer<UInt64>, into next: UnsafeMutablePointer<UInt64>, xor: Bool) {
            let r = scratch + 512, t = scratch + 640
            for i in 0..<128 {
                r[i] = previous[i] ^ reference[i]
                t[i] = xor ? r[i] ^ next[i] : r[i]
            }
            for row in 0..<8 {
                let b = 16 * row
                Self.permute(r, b, b + 1, b + 2, b + 3, b + 4, b + 5, b + 6, b + 7,
                             b + 8, b + 9, b + 10, b + 11, b + 12, b + 13, b + 14, b + 15)
            }
            for column in 0..<8 {
                let b = 2 * column
                Self.permute(r, b, b + 1, b + 16, b + 17, b + 32, b + 33, b + 48, b + 49,
                             b + 64, b + 65, b + 80, b + 81, b + 96, b + 97, b + 112, b + 113)
            }
            for i in 0..<128 { next[i] = t[i] ^ r[i] }
        }

        @_optimize(speed) @inline(__always)
        private static func permute(
            _ v: UnsafeMutablePointer<UInt64>, _ i0: Int, _ i1: Int, _ i2: Int, _ i3: Int, _ i4: Int, _ i5: Int, _ i6: Int, _ i7: Int,
            _ i8: Int, _ i9: Int, _ i10: Int, _ i11: Int, _ i12: Int, _ i13: Int, _ i14: Int, _ i15: Int
        ) {
            mix(v, i0, i4, i8, i12)
            mix(v, i1, i5, i9, i13)
            mix(v, i2, i6, i10, i14)
            mix(v, i3, i7, i11, i15)
            mix(v, i0, i5, i10, i15)
            mix(v, i1, i6, i11, i12)
            mix(v, i2, i7, i8, i13)
            mix(v, i3, i4, i9, i14)
        }

        @_optimize(speed) @inline(__always)
        private static func mix(_ v: UnsafeMutablePointer<UInt64>, _ a: Int, _ b: Int, _ c: Int, _ d: Int) {
            v[a] = f(v[a], v[b]); v[d] = rotr(v[d] ^ v[a], 32)
            v[c] = f(v[c], v[d]); v[b] = rotr(v[b] ^ v[c], 24)
            v[a] = f(v[a], v[b]); v[d] = rotr(v[d] ^ v[a], 16)
            v[c] = f(v[c], v[d]); v[b] = rotr(v[b] ^ v[c], 63)
        }

        @inline(__always)
        private static func f(_ x: UInt64, _ y: UInt64) -> UInt64 { x &+ y &+ 2 &* (x & 0xFFFF_FFFF) &* (y & 0xFFFF_FFFF) }

        @inline(__always)
        private static func rotr(_ x: UInt64, _ n: UInt64) -> UInt64 { (x >> n) | (x << (64 &- n)) }
    }
}

/// BLAKE2b (RFC 7693), unkeyed, as Argon2 uses it.
nonisolated enum Blake2b {
    private static let iv: [UInt64] = [
        0x6a09e667f3bcc908, 0xbb67ae8584caa73b, 0x3c6ef372fe94f82b, 0xa54ff53a5f1d36f1,
        0x510e527fade682d1, 0x9b05688c2b3e6c1f, 0x1f83d9abfb41bd6b, 0x5be0cd19137e2179,
    ]

    private static let sigma: [[Int]] = [
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
        [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
        [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
        [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
        [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
        [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
        [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
        [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
        [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
        [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
    ]

    @_optimize(speed)
    static func hash(_ input: Data, length: Int) -> Data {
        precondition(length >= 1 && length <= 64)
        var h = iv
        h[0] ^= 0x0101_0000 ^ UInt64(length)
        let bytes = [UInt8](input)
        var counter: UInt64 = 0
        var offset = 0
        var block = [UInt64](repeating: 0, count: 16)
        repeat {
            let take = min(128, bytes.count - offset)
            for i in 0..<16 { block[i] = 0 }
            for i in 0..<take { block[i / 8] |= UInt64(bytes[offset + i]) << (8 * UInt64(i % 8)) }
            counter += UInt64(take)
            offset += take
            compress(&h, block, counter: counter, last: offset == bytes.count)
        } while offset < bytes.count
        var out = Data(capacity: 64)
        for word in h { withUnsafeBytes(of: word.littleEndian) { out.append(contentsOf: $0) } }
        return out.prefix(length)
    }

    @_optimize(speed)
    private static func compress(_ h: inout [UInt64], _ m: [UInt64], counter: UInt64, last: Bool) {
        var v = h + iv
        v[12] ^= counter
        if last { v[14] = ~v[14] }
        func g(_ a: Int, _ b: Int, _ c: Int, _ d: Int, _ x: UInt64, _ y: UInt64) {
            v[a] = v[a] &+ v[b] &+ x; v[d] = rotr(v[d] ^ v[a], 32)
            v[c] = v[c] &+ v[d]; v[b] = rotr(v[b] ^ v[c], 24)
            v[a] = v[a] &+ v[b] &+ y; v[d] = rotr(v[d] ^ v[a], 16)
            v[c] = v[c] &+ v[d]; v[b] = rotr(v[b] ^ v[c], 63)
        }
        for round in 0..<12 {
            let s = sigma[round % 10]
            g(0, 4, 8, 12, m[s[0]], m[s[1]])
            g(1, 5, 9, 13, m[s[2]], m[s[3]])
            g(2, 6, 10, 14, m[s[4]], m[s[5]])
            g(3, 7, 11, 15, m[s[6]], m[s[7]])
            g(0, 5, 10, 15, m[s[8]], m[s[9]])
            g(1, 6, 11, 12, m[s[10]], m[s[11]])
            g(2, 7, 8, 13, m[s[12]], m[s[13]])
            g(3, 4, 9, 14, m[s[14]], m[s[15]])
        }
        for i in 0..<8 { h[i] ^= v[i] ^ v[i + 8] }
    }

    private static func rotr(_ x: UInt64, _ n: UInt64) -> UInt64 { (x >> n) | (x << (64 - n)) }
}
