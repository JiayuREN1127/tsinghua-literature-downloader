import Foundation
import PDFKit
import Vision
import AppKit

func extract(_ url: URL) throws -> [String: Any] {
    guard let doc = PDFDocument(url: url), !doc.isLocked, doc.pageCount > 0,
          let first = doc.page(at: 0) else { throw CocoaError(.fileReadCorruptFile) }
    let pages = (0..<min(3,doc.pageCount)).map { String((doc.page(at:$0)?.string ?? "").prefix(26000)) }
    var result: [String:Any] = ["pages":doc.pageCount,"first":pages[0],"text":pages.joined(separator:"\n")]
    if let attrs = doc.documentAttributes {
        if let title = attrs[PDFDocumentAttribute.titleAttribute] as? String { result["title"] = String(title.prefix(2000)) }
        if let doi = attrs[PDFDocumentAttribute(rawValue:"DOI")] as? String { result["doi"] = String(doi.prefix(512)) }
    }
    if CommandLine.arguments.contains("--ocr") {
        let rect = first.bounds(for:.mediaBox)
        let factor = min(3.0, 2300.0/max(1,max(rect.width,rect.height)))
        let size = CGSize(width: rect.width*factor, height: rect.height*factor)
        guard size.width>0, size.height>0 else { return result }
        let image=first.thumbnail(of:size,for:.mediaBox)
        if let cg=image.cgImage(forProposedRect:nil,context:nil,hints:nil) {
            let request=VNRecognizeTextRequest()
            request.recognitionLanguages=["en-US","zh-Hans"]
            request.recognitionLevel = .accurate
            try? VNImageRequestHandler(cgImage:cg,options:[:]).perform([request])
            result["ocr"] = request.results?.compactMap { $0.topCandidates(1).first?.string }.joined(separator:"\n")
        }
    }
    return result
}
do {
    let args=CommandLine.arguments
    guard args.count>=2 else { exit(1) }
    let data=try JSONSerialization.data(withJSONObject:extract(URL(fileURLWithPath:args[1])))
    FileHandle.standardOutput.write(data)
} catch {exit(1)}
