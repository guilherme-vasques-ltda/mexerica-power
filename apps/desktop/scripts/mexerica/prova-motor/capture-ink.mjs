import { readFileSync, writeFileSync } from 'node:fs'

const file = 'apps/desktop/local-runtime/skyberga-overlay.swift'
const source = readFileSync(file, 'utf8')
const anchor = '        return (drawnIds, erased, cleared)'
if (source.split(anchor).length !== 2) throw new Error('Annotation capture site changed')
const fixture = `
        if !drawnIds.isEmpty, let folder = ProcessInfo.processInfo.environment["DRAW_PROOF_INK_DIR"] {
            let serial = Int(Date().timeIntervalSince1970 * 1000)
            let metadata: [String: Any] = [
                "scale": Double(scale),
                "displayX": Double(global.minX), "displayY": Double(global.minY),
                "visible": drawnIds.count,
                "shapes": ops.filter { op in op.id.map(drawnIds.contains) ?? false }.map { op -> [String: Any] in
                    var mark: [String: Any] = ["op": op.op]
                    if let x = op.x2, let y = op.y2 { mark["end"] = [Double(x), Double(y)] }
                    if let k = op.k { mark["step"] = k }
                    if let r = op.rect { mark["rect"] = [Double(r.rect.minX), Double(r.rect.minY), Double(r.rect.width), Double(r.rect.height)] }
                    return mark
                },
            ]
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
                guard let self, self.inkLayer.bounds.width > 0, self.inkLayer.bounds.height > 0 else { return }
                let w = Int(self.inkLayer.bounds.width * self.scale)
                let h = Int(self.inkLayer.bounds.height * self.scale)
                guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                                          space: CGColorSpaceCreateDeviceRGB(),
                                          bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return }
                ctx.scaleBy(x: self.scale, y: self.scale)
                self.inkLayer.render(in: ctx)
                guard let image = ctx.makeImage(),
                      let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { return }
                try? png.write(to: URL(fileURLWithPath: folder).appendingPathComponent("ink-\\(serial).png"))
                if let detail = try? JSONSerialization.data(withJSONObject: metadata) {
                    try? detail.write(to: URL(fileURLWithPath: folder).appendingPathComponent("ink-\\(serial).json"))
                }
            }
        }
`
writeFileSync(file, source.replace(anchor, fixture + anchor))
