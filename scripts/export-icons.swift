// Ejecutar desde la raíz con «swift scripts/export-icons.swift» en macOS.
// Opcional: «swift scripts/export-icons.swift otra-fuente.png» (dentro de public/).
import Foundation
import CoreGraphics
import ImageIO

let directory = URL(fileURLWithPath: "public", isDirectory: true)
let sourceName = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icono.png"
let source = CGImageSourceCreateWithURL(directory.appendingPathComponent(sourceName) as CFURL, nil)!
let image = CGImageSourceCreateImageAtIndex(source, 0, nil)!
precondition(image.width == 1024 && image.height == 1024, "Se requiere un PNG de 1024 × 1024")

/// Radio de las esquinas como fracción del lado. 0.225 imita el squircle de iOS/macOS;
/// 0.18–0.2 se ve más «app web», 0.25 es casi una pastilla.
let cornerRadiusRatio: CGFloat = 0.225

/// Color del fondo de la imagen (media de una esquina), usado para rellenar el sangrado
/// cuando el contenido se reduce para la variante maskable.
let backgroundColor: CGColor = {
    // Promedia un parche de 16 × 16 px de la esquina inferior izquierda (fondo liso).
    let patch: CGFloat = 16
    let context = CGContext(data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!,
                            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    context.interpolationQuality = .high
    context.scaleBy(x: 1 / patch, y: 1 / patch)
    context.draw(image, in: CGRect(x: 0, y: 0, width: CGFloat(image.width),
                                   height: CGFloat(image.height)))
    let pixel = context.data!.assumingMemoryBound(to: UInt8.self)
    return CGColor(colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
                   components: [CGFloat(pixel[0]) / 255, CGFloat(pixel[1]) / 255,
                                CGFloat(pixel[2]) / 255, 1])!
}()

func png(_ size: Int, opaque: Bool = false, rounded: Bool = false,
         contentScale: CGFloat = 1) -> Data {
    let alpha: CGImageAlphaInfo = opaque ? .noneSkipLast : .premultipliedLast
    let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8,
                            bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                            bitmapInfo: alpha.rawValue)!
    let rect = CGRect(x: 0, y: 0, width: size, height: size)
    if contentScale < 1 {
        // Rellena el sangrado con el mismo fondo de la imagen para que no haya costura.
        context.setFillColor(backgroundColor)
        context.fill(rect)
    } else if opaque {
        // Prolonga el contorno de la imagen bajo la máscara del sistema.
        context.setFillColor(red: 0.065, green: 0.073, blue: 0.08, alpha: 1)
        context.fill(rect)
    }
    context.interpolationQuality = .high
    if rounded {
        // Recorta con una máscara de esquinas redondeadas; fuera queda transparente.
        let radius = CGFloat(size) * cornerRadiusRatio
        let mask = CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius,
                          transform: nil)
        context.addPath(mask)
        context.clip()
    }
    let scale = CGFloat(size) * contentScale
    context.draw(image, in: rect.insetBy(dx: (CGFloat(size) - scale) / 2,
                                         dy: (CGFloat(size) - scale) / 2))
    let data = NSMutableData()
    let destination = CGImageDestinationCreateWithData(data, "public.png" as CFString, 1, nil)!
    CGImageDestinationAddImage(destination, context.makeImage()!, nil)
    precondition(CGImageDestinationFinalize(destination), "No se pudo exportar el icono")
    return data as Data
}

func save(_ name: String, _ data: Data) throws {
    try data.write(to: directory.appendingPathComponent(name), options: .atomic)
}

// PWA: las variantes «any» llevan las esquinas redondeadas ya horneadas.
for size in [96, 192, 512] { try save("icon-\(size).png", png(size, rounded: true)) }

// iOS aplica su propia máscara: el icono debe ir cuadrado y opaco (con transparencia
// las esquinas se verían negras).
try save("apple-touch-icon.png", png(180, opaque: true))

// Maskable: full-bleed y sin esquinas; el sistema recorta a su propia forma (círculo,
// squircle…). El contenido se reduce para caber en la zona segura del 80 %.
try save("icon-maskable-512.png", png(512, opaque: true, contentScale: 0.78))

// ICO con una entrada PNG por tamaño y desplazamientos en bytes.
let sizes = [16, 32, 48]
var ico = Data([0, 0, 1, 0, UInt8(sizes.count), 0])
var payload = Data()
for size in sizes {
    let frame = png(size, rounded: true)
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
  <image width="96" height="96" href="data:image/png;base64,\(png(96, rounded: true).base64EncodedString())"/>
</svg>
"""
try save("favicon.svg", Data(svg.utf8))
