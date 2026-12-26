import ImageIO
import SwiftUI
import UniformTypeIdentifiers

nonisolated enum Pictures {
    /// Opens a photo at a sensible size, the right way up, without loading the full picture into memory.
    static func open(_ data: Data, largest: Int = 1400) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: largest
        ] as CFDictionary)
    }

    static func shrink(_ data: Data) -> Data? {
        guard let image = open(data) else { return nil }
        let out = NSMutableData()
        guard let to = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(to, image, [kCGImageDestinationLossyCompressionQuality: 0.82] as CFDictionary)
        return CGImageDestinationFinalize(to) ? out as Data : nil
    }
}

/// Small decoded pictures, so scrolling stays smooth.
final class PictureCache {
    static let shared = PictureCache()
    private let cache = NSCache<NSString, UIImage>()
    func image(_ data: Data, id: String, size: Int) -> UIImage? {
        let key = "\(id)-\(size)-\(data.count)" as NSString
        if let hit = cache.object(forKey: key) { return hit }
        guard let cg = Pictures.open(data, largest: size) else { return nil }
        let image = UIImage(cgImage: cg)
        cache.setObject(image, forKey: key)
        return image
    }
    func art(_ name: String, size: Int) -> UIImage? {
        let key = "\(name)-\(size)" as NSString
        if let hit = cache.object(forKey: key) { return hit }
        guard let full = UIImage(named: name) else { return nil }
        let image = full.preparingThumbnail(of: CGSize(width: size, height: size)) ?? full
        cache.setObject(image, forKey: key)
        return image
    }
}

/// The system camera.
struct CameraView: UIViewControllerRepresentable {
    var done: (Data?) -> Void
    static var isAvailable: Bool { UIImagePickerController.isSourceTypeAvailable(.camera) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let c = UIImagePickerController()
        c.sourceType = .camera
        c.delegate = context.coordinator
        return c
    }
    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(done: done) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let done: (Data?) -> Void
        init(done: @escaping (Data?) -> Void) { self.done = done }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            done((info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.9))
        }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { done(nil) }
    }
}
