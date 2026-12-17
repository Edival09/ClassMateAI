// Disegna l'icona (1024 px) con CoreGraphics: quadrato arrotondato verde acqua con una "scheda" bianca e una spunta.
import AppKit
let size: CGFloat = 1024
let img = NSImage(size: NSSize(width: size, height: size))
img.lockFocus()
let ctx = NSGraphicsContext.current!.cgContext
let rect = CGRect(x: 100, y: 100, width: 824, height: 824)
let bg = NSBezierPath(roundedRect: rect, xRadius: 190, yRadius: 190)
NSGradient(colors: [NSColor(red: 0.18, green: 0.83, blue: 0.75, alpha: 1), NSColor(red: 0.06, green: 0.46, blue: 0.43, alpha: 1)])!.draw(in: bg, angle: -60)
ctx.setShadow(offset: CGSize(width: 0, height: -14), blur: 30, color: NSColor.black.withAlphaComponent(0.25).cgColor)
NSColor.white.setFill()
NSBezierPath(roundedRect: CGRect(x: 262, y: 250, width: 500, height: 540), xRadius: 56, yRadius: 56).fill()
ctx.setShadow(offset: .zero, blur: 0, color: nil)
NSColor(red: 0.06, green: 0.46, blue: 0.43, alpha: 1).setStroke()
let check = NSBezierPath()
check.lineWidth = 46; check.lineCapStyle = .round; check.lineJoinStyle = .round
check.move(to: CGPoint(x: 352, y: 540)); check.line(to: CGPoint(x: 462, y: 440)); check.line(to: CGPoint(x: 676, y: 668))
check.stroke()
NSColor(red: 0.06, green: 0.46, blue: 0.43, alpha: 0.28).setFill()
for (i, w) in [380, 300].enumerated() {
    NSBezierPath(roundedRect: CGRect(x: 352, y: 352 - CGFloat(i) * 62, width: CGFloat(w), height: 26), xRadius: 13, yRadius: 13).fill()
}
img.unlockFocus()
let rep = NSBitmapImageRep(data: img.tiffRepresentation!)!
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
