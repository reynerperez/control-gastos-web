// Ejecutar desde la raíz con «swift scripts/export-icons.swift» en macOS.
import Foundation
import CoreGraphics
import ImageIO

let directory = URL(fileURLWithPath: "public", isDirectory: true)
let source = CGImageSourceCreateWithURL(directory.appendingPathComponent("icon.png") as CFURL, nil)!
let image = CGImageSourceCreateImageAtIndex(source, 0, nil)!
precondition(image.width == 1024 && image.height == 1024, "Se requiere un PNG de 1024 × 1024")

func png(_ size: Int, opaque: Bool = false) -> Data {
    let alpha: CGImageAlphaInfo = opaque ? .noneSkipLast : .premultipliedLast
    let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8,
                            bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                            bitmapInfo: alpha.rawValue)!
    if opaque {
        // Prolonga el contorno de la imagen bajo la máscara del sistema.
        context.setFillColor(red: 0.065, green: 0.073, blue: 0.08, alpha: 1)
        context.fill(CGRect(x: 0, y: 0, width: size, height: size))
    }
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: 0, y: 0, width: size, height: size))
    let data = NSMutableData()
    let destination = CGImageDestinationCreateWithData(data, "public.png" as CFString, 1, nil)!
    CGImageDestinationAddImage(destination, context.makeImage()!, nil)
    precondition(CGImageDestinationFinalize(destination), "No se pudo exportar el icono")
    return data as Data
}

func save(_ name: String, _ data: Data) throws {
    try data.write(to: directory.appendingPathComponent(name), options: .atomic)
}

for size in [96, 192, 512] { try save("icon-\(size).png", png(size)) }
try save("apple-touch-icon.png", png(180, opaque: true))
try save("icon-maskable-512.png", png(512, opaque: true))

// ICO con una entrada PNG por tamaño y desplazamientos en bytes.
let sizes = [16, 32, 48]
var ico = Data([0, 0, 1, 0, UInt8(sizes.count), 0])
var payload = Data()
for size in sizes {
    let frame = png(size)
    try save("favicon-\(size).png", frame)
    ico.append(contentsOf: [UInt8(size), UInt8(size), 0, 0, 1, 0, 32, 0])
    for number in [frame.count, 6 + 16 * sizes.count + payload.count] {
        withUnsafeBytes(of: UInt32(number).littleEndian) { ico.append(contentsOf: $0) }
    }
    payload.append(frame)
}
try save("favicon.ico", ico + payload)
let svg = """
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
  <image width="96" height="96" href="data:image/png;base64,\(png(96).base64EncodedString())"/>
</svg>
"""
try save("favicon.svg", Data(svg.utf8))
