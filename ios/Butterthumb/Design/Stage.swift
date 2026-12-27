import SceneKit
import SwiftUI

/// The light in the room right now, so the kitchen looks like your kitchen's hour.
struct Daylight: Equatable {
    var key: UIColor
    var sky: UIColor
    var floor: UIColor
    var strength: CGFloat
    /// How low the sun is: 0 overhead, 1 on the horizon.
    var low: Float
    var name: String

    static func at(_ date: Date = .now) -> Daylight {
        let hour = Calendar.current.component(.hour, from: date)
        switch hour {
        case 5..<10: return Daylight(key: UIColor(red: 1, green: 0.86, blue: 0.72, alpha: 1), sky: UIColor(red: 0.78, green: 0.85, blue: 0.98, alpha: 1), floor: UIColor(red: 0.45, green: 0.38, blue: 0.33, alpha: 1), strength: 950, low: 0.7, name: "morning")
        case 10..<16: return Daylight(key: UIColor(red: 1, green: 0.97, blue: 0.93, alpha: 1), sky: UIColor(red: 0.86, green: 0.91, blue: 1, alpha: 1), floor: UIColor(red: 0.46, green: 0.44, blue: 0.42, alpha: 1), strength: 1100, low: 0.15, name: "day")
        case 16..<20: return Daylight(key: UIColor(red: 1, green: 0.72, blue: 0.45, alpha: 1), sky: UIColor(red: 0.85, green: 0.74, blue: 0.75, alpha: 1), floor: UIColor(red: 0.38, green: 0.27, blue: 0.22, alpha: 1), strength: 1000, low: 0.85, name: "evening")
        default: return Daylight(key: UIColor(red: 1, green: 0.79, blue: 0.56, alpha: 1), sky: UIColor(red: 0.30, green: 0.33, blue: 0.47, alpha: 1), floor: UIColor(red: 0.20, green: 0.15, blue: 0.13, alpha: 1), strength: 850, low: 0.4, name: "night")
        }
    }

    /// A small studio painted around the food, so metal and glaze have something to reflect.
    private static var painted: [String: UIImage] = [:]
    func surroundings() -> UIImage {
        if let done = Self.painted[name] { return done }
        let image = paint()
        Self.painted[name] = image
        return image
    }
    private func paint() -> UIImage {
        let size = CGSize(width: 512, height: 256)
        let format = UIGraphicsImageRendererFormat(); format.scale = 1; format.opaque = true
        return UIGraphicsImageRenderer(size: size, format: format).image { context in
            let c = context.cgContext, space = CGColorSpaceCreateDeviceRGB()
            let colours = [sky.cgColor, sky.withAlphaComponent(1).cgColor, floor.cgColor] as CFArray
            c.drawLinearGradient(CGGradient(colorsSpace: space, colors: colours, locations: [0, 0.45, 0.62])!, start: .zero, end: CGPoint(x: 0, y: size.height), options: [])
            func window(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ colour: UIColor) {
                c.saveGState(); c.setShadow(offset: .zero, blur: 26, color: colour.cgColor)
                colour.setFill(); UIBezierPath(roundedRect: CGRect(x: x, y: y, width: w, height: h), cornerRadius: 10).fill(); c.restoreGState()
            }
            window(70, 45, 90, 70, .white)
            window(300, 30, 40, 100, key)
            window(420, 60, 56, 40, UIColor.white.withAlphaComponent(0.8))
        }
    }
}

extension UIColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(red: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: alpha)
    }
}

/// Loads the models once and hands out copies.
enum Models3D {
    private static var cache: [String: SCNNode] = [:]

    static func node(_ name: String) -> SCNNode {
        if let n = cache[name] { return n.clone() }
        let holder = SCNNode(); holder.name = name
        if let url = Bundle.main.url(forResource: name, withExtension: "usdz"), let scene = try? SCNScene(url: url) {
            for child in scene.rootNode.childNodes { holder.addChildNode(child) }
            holder.enumerateHierarchy { n, _ in n.geometry?.materials.forEach { $0.lightingModel = .physicallyBased; $0.isDoubleSided = true } }
        }
        cache[name] = holder
        return holder.clone()
    }

    /// Width, height and depth of everything under a node, with where its middle is.
    static func bounds(_ node: SCNNode) -> (size: SCNVector3, middle: SCNVector3, floor: Float) {
        let (lo, hi) = node.boundingBox
        return (SCNVector3(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z), SCNVector3((hi.x + lo.x) / 2, (hi.y + lo.y) / 2, (hi.z + lo.z) / 2), lo.y)
    }

    /// Scales a model so its widest side is this long, sitting on the surface.
    static func fitted(_ name: String, width: Float) -> SCNNode {
        let model = node(name), holder = SCNNode()
        let b = bounds(model)
        let k = width / max(0.001, max(b.size.x, b.size.z))
        model.scale = SCNVector3(k, k, k)
        model.position = SCNVector3(-b.middle.x * k, -b.floor * k, -b.middle.z * k)
        holder.addChildNode(model)
        return holder
    }

    /// Gives a copy its own paint, so browning one pan doesn't brown the pantry.
    static func repaint(_ node: SCNNode, multiply: UIColor) {
        node.enumerateHierarchy { n, _ in
            guard let g = n.geometry?.copy() as? SCNGeometry else { return }
            g.materials = g.materials.compactMap { m in
                let copy = m.copy() as? SCNMaterial
                copy?.multiply.contents = multiply
                return copy
            }
            n.geometry = g
        }
    }
}

extension SCNMaterial {
    static func solid(_ colour: UIColor, rough: CGFloat = 0.4, metal: CGFloat = 0) -> SCNMaterial {
        let m = SCNMaterial(); m.lightingModel = .physicallyBased
        m.diffuse.contents = colour; m.roughness.contents = rough; m.metalness.contents = metal
        return m
    }
}

/// A table, a camera and two lamps. Everything 3D in the app happens on one of these.
final class Stage {
    let scene = SCNScene()
    let camera = SCNNode()
    let world = SCNNode()
    private let sun = SCNNode()
    private(set) var light = Daylight.at()
    /// The walk-through runs on a simulator that draws 3D very slowly, so it gets the plain version.
    static let plain = ProcessInfo.processInfo.arguments.contains("-testing")

    init() {
        let cam = SCNCamera()
        cam.fieldOfView = 30; cam.wantsHDR = true; cam.wantsExposureAdaptation = false
        cam.screenSpaceAmbientOcclusionIntensity = Self.plain ? 0 : 1.1; cam.screenSpaceAmbientOcclusionRadius = 0.5
        camera.camera = cam
        look(distance: 13, pitch: 46)
        scene.rootNode.addChildNode(camera)
        scene.rootNode.addChildNode(world)

        let lamp = SCNLight()
        lamp.type = .directional; lamp.castsShadow = true; lamp.shadowMode = .deferred
        lamp.shadowSampleCount = Self.plain ? 1 : 16; lamp.shadowRadius = 9; lamp.shadowMapSize = Self.plain ? CGSize(width: 512, height: 512) : CGSize(width: 2048, height: 2048)
        lamp.shadowColor = UIColor.black.withAlphaComponent(0.42); lamp.orthographicScale = 9
        sun.light = lamp
        scene.rootNode.addChildNode(sun)

        let table = SCNPlane(width: 40, height: 40)
        let catcher = SCNMaterial(); catcher.lightingModel = .shadowOnly
        table.materials = [catcher]
        let ground = SCNNode(geometry: table); ground.eulerAngles.x = -.pi / 2; ground.position.y = -0.31
        scene.rootNode.addChildNode(ground)
        relight()
    }

    func relight(_ now: Daylight = .at()) {
        light = now
        sun.light?.color = now.key; sun.light?.intensity = now.strength
        sun.eulerAngles = SCNVector3(-1.35 + now.low * 0.75, -0.75, 0)
        scene.lightingEnvironment.contents = now.surroundings()
        scene.lightingEnvironment.intensity = 1.25
    }

    func look(distance: Float, pitch degrees: Float, at target: SCNVector3 = SCNVector3Zero) {
        let a = degrees * .pi / 180
        camera.position = SCNVector3(target.x, target.y + distance * sin(a), target.z + distance * cos(a))
        camera.eulerAngles = SCNVector3(-a, 0, 0)
    }

    func clear() { world.childNodes.forEach { $0.removeFromParentNode() } }

    // MARK: Weather over the pan

    private static let puff: UIImage = {
        let size = CGSize(width: 64, height: 64)
        return UIGraphicsImageRenderer(size: size).image { context in
            let colours = [UIColor.white.withAlphaComponent(0.9).cgColor, UIColor.white.withAlphaComponent(0).cgColor] as CFArray
            let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colours, locations: [0, 1])!
            context.cgContext.drawRadialGradient(gradient, startCenter: CGPoint(x: 32, y: 32), startRadius: 0, endCenter: CGPoint(x: 32, y: 32), endRadius: 32, options: [])
        }
    }()

    /// Soft things rising: steam, or smoke when it's catching.
    static func vapour(colour: UIColor, rate: CGFloat, radius: CGFloat) -> SCNParticleSystem {
        let p = SCNParticleSystem()
        p.particleImage = puff
        p.emitterShape = SCNCylinder(radius: radius, height: 0.01)
        p.birthLocation = .volume
        p.birthRate = rate; p.particleLifeSpan = 2.2; p.particleLifeSpanVariation = 0.6
        p.particleVelocity = 0.75; p.particleVelocityVariation = 0.3; p.spreadingAngle = 12
        p.emittingDirection = SCNVector3(0, 1, 0)
        p.particleSize = 0.32; p.particleSizeVariation = 0.14
        p.particleColor = colour
        p.blendMode = .alpha; p.isLightingEnabled = false
        let fade = CAKeyframeAnimation(); fade.values = [0.0, 0.5, 0.0]; fade.keyTimes = [0, 0.25, 1]; fade.duration = 1
        let grow = CAKeyframeAnimation(); grow.values = [0.2, 0.9]; grow.duration = 1
        p.propertyControllers = [.opacity: SCNParticlePropertyController(animation: fade), .size: SCNParticlePropertyController(animation: grow)]
        return p
    }
}

/// Shows a stage on screen with a see-through background.
struct StageView: UIViewRepresentable {
    let stage: Stage
    var turnable = false
    var still = false

    func makeUIView(context: Context) -> SCNView {
        let v = SCNView()
        v.scene = stage.scene; v.pointOfView = stage.camera
        v.backgroundColor = .clear
        v.antialiasingMode = Stage.plain ? .none : .multisampling4X
        v.allowsCameraControl = turnable
        v.preferredFramesPerSecond = Stage.plain ? 4 : 60
        v.isAccessibilityElement = false
        return v
    }
    func updateUIView(_ v: SCNView, context: Context) {
        v.scene?.isPaused = still
    }
}
