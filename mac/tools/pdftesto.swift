// pdftesto: estrae il testo di un PDF con PDFKit (incluso in macOS), senza dipendere da Homebrew.
// Stessi argomenti usati da ClassMate per pdftotext:  pdftesto [-layout] [-l ULTIMA_PAGINA] file.pdf -
import Foundation
import PDFKit

var args = Array(CommandLine.arguments.dropFirst())
var ultima = Int.max
var file: String?
while !args.isEmpty {
    let a = args.removeFirst()
    if a == "-l", let n = args.first.flatMap({ Int($0) }) { ultima = n; args.removeFirst() }
    else if a.hasPrefix("-") { continue }          // -layout e '-' (stdout) sono impliciti
    else if file == nil { file = a }
}
guard let file, let doc = PDFDocument(url: URL(fileURLWithPath: file)) else {
    FileHandle.standardError.write(Data("PDF non leggibile\n".utf8)); exit(1)
}
var testo = ""
for i in 0..<min(doc.pageCount, ultima) { testo += (doc.page(at: i)?.string ?? "") + "\n" }
FileHandle.standardOutput.write(Data(testo.utf8))
