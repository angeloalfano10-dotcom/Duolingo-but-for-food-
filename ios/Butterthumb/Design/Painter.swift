import UIKit

/// Paints a plate of food from what's in a recipe, for dinners that have no photo yet.
/// The same recipe always gets the same painting.
enum Painter {
    private static let cache = NSCache<NSString, UIImage>()

    static func image(name: String, ingredients: [String], size: Int) -> UIImage {
        let px = min(1024, max(128, (size + 127) / 128 * 128))
        let key = "\(name)-\(px)" as NSString
        if let hit = cache.object(forKey: key) { return hit }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let image = UIGraphicsImageRenderer(size: CGSize(width: px, height: px), format: format).image { context in
            var brush = Brush(c: context.cgContext, s: CGFloat(px), dice: Dice(name))
            brush.plate(name: name.lowercased(), ingredients: ingredients.map { $0.lowercased() })
        }
        cache.setObject(image, forKey: key)
        return image
    }

    /// Repeatable chance.
    private struct Dice {
        var state: UInt64 = 1469598103934665603
        init(_ text: String) { for b in text.utf8 { state = (state ^ UInt64(b)) &* 1099511628211 } }
        mutating func next() -> CGFloat {
            state = state &* 6364136223846793005 &+ 1442695040888963407
            return CGFloat(state >> 40) / CGFloat(1 << 24)
        }
        mutating func between(_ a: CGFloat, _ b: CGFloat) -> CGFloat { a + (b - a) * next() }
        mutating func pick<T>(_ list: [T]) -> T { list[min(list.count - 1, Int(next() * CGFloat(list.count)))] }
    }

    private static func rgb(_ hex: Int) -> UIColor {
        UIColor(red: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1)
    }

    private static let colours: [(String, Int)] = [
        ("tomato", 0xC8361F), ("pepper flake", 0xB52A17), ("chilli", 0xB8261A), ("paprika", 0xB4421C), ("red pepper", 0xC93A22), ("beetroot", 0x8E1B45), ("red wine", 0x6E1B2C),
        ("strawberr", 0xCF2F3F), ("raspberr", 0xB81E45), ("cherr", 0x8F1628), ("berr", 0x4B2160), ("fig", 0x6A2A52), ("aubergine", 0x4A2448), ("red cabbage", 0x6B2A6E), ("red onion", 0x8B3A68),
        ("carrot", 0xE8781E), ("squash", 0xE9921F), ("pumpkin", 0xE08420), ("sweet potato", 0xD96E26), ("salmon", 0xEC7F5C), ("prawn", 0xEE8A6A), ("shrimp", 0xEE8A6A), ("lobster", 0xD9482E),
        ("saffron", 0xEDA019), ("turmeric", 0xE0A012), ("curry", 0xC98612), ("lemon", 0xF2D13C), ("mango", 0xF4A91F), ("orange", 0xEE8A16), ("egg", 0xF6B81E), ("corn", 0xF2C32E), ("cheese", 0xEFC65A), ("parmesan", 0xEBD08A),
        ("basil", 0x3F7A2B), ("parsley", 0x4C8A2F), ("coriander", 0x4E8C34), ("mint", 0x3E9457), ("spinach", 0x2F6A33), ("kale", 0x2C5A34), ("pea", 0x6FA83A), ("bean", 0x55802F), ("lime", 0x8DB02E), ("avocado", 0x8FAF45), ("cucumber", 0x7EAE5A), ("courgette", 0x769B3C), ("leek", 0x9DB566), ("spring onion", 0x6E9E3E), ("lettuce", 0x86B14E), ("dill", 0x5F8F43), ("pistachio", 0x8FA855), ("olive", 0x6E6A24),
        ("chocolate", 0x4A2616), ("cocoa", 0x52301E), ("coffee", 0x3E2616), ("soy", 0x4A2A14), ("miso", 0xA96A28), ("mushroom", 0x8E6A4C), ("beef", 0x6E2E22), ("lamb", 0x7C3A2A), ("pork", 0xC08458), ("duck", 0x8A3E28), ("chicken", 0xD39A55), ("bacon", 0xA8432E), ("sausage", 0x9A4A30), ("caramel", 0xB96A1E), ("honey", 0xD99A22), ("walnut", 0x8A5A33), ("almond", 0xC99A62), ("hazelnut", 0x9E6A3C),
        ("clam", 0xC9B8A0), ("mussel", 0x2D3140), ("squid", 0xE9DCD0), ("tuna", 0xA8303A), ("fish", 0xD9C3A2), ("cod", 0xEBDCC4), ("cream", 0xF1E6CC), ("milk", 0xF4EEDF), ("yoghurt", 0xF3EFE4), ("coconut", 0xF0E4CC), ("rice", 0xF3EBD6), ("potato", 0xE3BD6A), ("onion", 0xD9B57E), ("garlic", 0xEAD9AE), ("flour", 0xD9A861), ("butter", 0xF2D57A), ("sugar", 0xF1E2C4)
    ]

    private struct Brush {
        let c: CGContext, s: CGFloat
        var dice: Dice
        var mid: CGPoint { CGPoint(x: s / 2, y: s / 2) }

        mutating func plate(name: String, ingredients: [String]) {
            var found: [UIColor] = [], herbs: [UIColor] = []
            for i in ingredients {
                guard let hit = Painter.colours.first(where: { i.contains($0.0) }) else { continue }
                let colour = Painter.rgb(hit.1)
                if ["basil", "parsley", "coriander", "mint", "dill", "spring onion", "spinach", "lettuce", "kale"].contains(hit.0) { herbs.append(colour) }
                else if !["salt", "water", "oil"].contains(where: i.hasPrefix) { found.append(colour) }
            }
            if found.isEmpty { found = [Painter.rgb(0xD39A55), Painter.rgb(0xC8361F)] }
            let base = found[0], second = found.count > 1 ? found[1] : found[0].mix(.white, 0.35), third = found.count > 2 ? found[2] : second.mix(.black, 0.25)

            let all = name + " " + ingredients.joined(separator: " ")
            func has(_ words: [String]) -> Bool { words.contains(where: name.contains) }
            let glaze = dice.pick([(0xF6F3EC, 0xE4DFD3), (0x2B2C31, 0x1B1C20), (0xD9CDB8, 0xC3B49B), (0x25364D, 0x172538), (0xE9EDEA, 0xD2D9D4)])
            ceramic(Painter.rgb(glaze.0), Painter.rgb(glaze.1))

            if has(["soup", "broth", "ramen", "pho", "laksa", "chowder", "bisque", "stew", "curry", "dal", "tagine", "gazpacho"]) {
                pool(base, 0.335)
                swirl(second.mix(.white, 0.45))
                for _ in 0..<9 { chunk(dice.pick([second, third]), at: near(0.2), r: s * dice.between(0.025, 0.055)) }
            } else if has(["spaghetti", "linguine", "tagliatelle", "pappardelle", "pasta", "noodle", "carbonara", "cacio", "bucatini", "tagliolini", "pad thai"]) {
                nest(Painter.rgb(0xEBC160).mix(base, 0.18))
                for _ in 0..<13 { chunk(dice.pick([base, second, third]), at: near(0.19), r: s * dice.between(0.022, 0.048)) }
            } else if has(["risotto", "rice", "biryani", "paella", "pilaf", "donburi", "congee"]) {
                pool(Painter.rgb(0xF3E9CC).mix(base, 0.42), 0.3)
                for _ in 0..<520 { grain(Painter.rgb(0xFBF4DF).mix(base, dice.between(0, 0.55)), at: near(0.27)) }
                for _ in 0..<8 { chunk(dice.pick([base, second, third]), at: near(0.18), r: s * dice.between(0.03, 0.06)) }
            } else if has(["salad", "slaw", "crudo", "ceviche", "tartare", "carpaccio"]) {
                for _ in 0..<34 { leaf(dice.pick(herbs.isEmpty ? [Painter.rgb(0x6FA83A), Painter.rgb(0x3F7A2B), Painter.rgb(0xA9C25A)] : herbs + [Painter.rgb(0xA9C25A)]), at: near(0.23), r: s * dice.between(0.06, 0.11)) }
                for _ in 0..<15 { chunk(dice.pick([base, second, third]), at: near(0.22), r: s * dice.between(0.025, 0.055)) }
            } else if has(["bread", "loaf", "focaccia", "bun", "brioche", "naan", "flatbread", "roll", "scone"]) {
                loaf(Painter.rgb(0xC98A3E), at: CGPoint(x: s * 0.44, y: s * 0.47), r: s * 0.21)
                loaf(Painter.rgb(0xD69C4E), at: CGPoint(x: s * 0.64, y: s * 0.62), r: s * 0.12)
                for _ in 0..<60 { grain(Painter.rgb(0xF4E7C4), at: near(0.3)) }
            } else if has(["cake", "tart", "pie", "torte", "cookie", "brownie", "pudding", "mousse", "ice cream", "sorbet", "parfait", "souffl", "pavlova", "panna", "crème", "cheesecake", "coulant", "fondant", "gelato"]) || (all.contains("sugar") && !has(["chicken", "beef", "pork", "fish"])) {
                smear(second.mix(base, 0.3))
                disc(base.mix(Painter.rgb(0xF2D9A0), has(["chocolate"]) ? 0 : 0.25), at: CGPoint(x: s * 0.47, y: s * 0.48), r: s * 0.17)
                quenelle(Painter.rgb(0xFBF3DE), at: CGPoint(x: s * 0.6, y: s * 0.4))
                for i in 0..<7 { let a = CGFloat(i) * 0.33 + 1.1; chunk(dice.pick([third, second]), at: CGPoint(x: s / 2 + cos(a) * s * 0.27, y: s / 2 + sin(a) * s * 0.27), r: s * (0.012 + CGFloat(i) * 0.004)) }
                for _ in 0..<90 { grain(.white.withAlphaComponent(0.8), at: near(0.2)) }
            } else {
                smear(second)
                for _ in 0..<5 { chunk(third, at: CGPoint(x: s * dice.between(0.56, 0.72), y: s * dice.between(0.34, 0.66)), r: s * dice.between(0.045, 0.075)) }
                seared(base, at: CGPoint(x: s * 0.43, y: s * 0.53), r: s * 0.19)
            }
            for _ in 0..<(herbs.isEmpty ? 7 : 14) { leaf(dice.pick(herbs.isEmpty ? [Painter.rgb(0x4C8A2F)] : herbs), at: near(0.2), r: s * dice.between(0.022, 0.042)) }
            for _ in 0..<70 { grain(Painter.rgb(0x2A1B10).withAlphaComponent(0.75), at: near(0.25), k: 0.6) }
            for _ in 0..<22 { let p = near(0.3), r = s * dice.between(0.003, 0.009); fill(Painter.rgb(0xE8B93A).withAlphaComponent(0.55), UIBezierPath(ovalIn: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2))) }
            gloss()
        }

        // MARK: Pieces

        mutating func near(_ radius: CGFloat) -> CGPoint {
            let a = dice.between(0, .pi * 2), d = sqrt(dice.next()) * radius * s
            return CGPoint(x: s / 2 + cos(a) * d, y: s / 2 + sin(a) * d)
        }
        func circle(_ p: CGPoint, _ r: CGFloat) -> UIBezierPath { UIBezierPath(ovalIn: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2)) }
        func fill(_ colour: UIColor, _ path: UIBezierPath, shadow: CGFloat = 0) {
            c.saveGState()
            if shadow > 0 { c.setShadow(offset: CGSize(width: shadow * 0.6, height: shadow), blur: shadow * 1.6, color: UIColor.black.withAlphaComponent(0.38).cgColor) }
            colour.setFill(); path.fill()
            c.restoreGState()
        }
        /// Light from the top left, shade to the bottom right, inside a shape.
        func shade(_ path: UIBezierPath, at p: CGPoint, r: CGFloat, light: CGFloat = 0.34, dark: CGFloat = 0.3) {
            c.saveGState(); path.addClip()
            let colours = [UIColor.white.withAlphaComponent(light).cgColor, UIColor.clear.cgColor, UIColor.black.withAlphaComponent(dark).cgColor] as CFArray
            if let g = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colours, locations: [0, 0.5, 1]) {
                c.drawRadialGradient(g, startCenter: CGPoint(x: p.x - r * 0.45, y: p.y - r * 0.5), startRadius: 0, endCenter: p, endRadius: r * 1.25, options: [.drawsAfterEndLocation])
            }
            c.restoreGState()
        }
        mutating func blob(_ p: CGPoint, _ r: CGFloat, wobble: CGFloat, points: Int = 9) -> UIBezierPath {
            let pts = (0..<points).map { i -> CGPoint in
                let a = CGFloat(i) / CGFloat(points) * .pi * 2, d = r * (1 + dice.between(-wobble, wobble))
                return CGPoint(x: p.x + cos(a) * d, y: p.y + sin(a) * d)
            }
            func half(_ a: CGPoint, _ b: CGPoint) -> CGPoint { CGPoint(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2) }
            let path = UIBezierPath()
            path.move(to: half(pts[points - 1], pts[0]))
            for i in 0..<points { path.addQuadCurve(to: half(pts[i], pts[(i + 1) % points]), controlPoint: pts[i]) }
            path.close()
            return path
        }
        mutating func ceramic(_ rim: UIColor, _ well: UIColor) {
            let outer = circle(mid, s * 0.5)
            fill(rim, outer); shade(outer, at: mid, r: s * 0.5, light: 0.22, dark: 0.16)
            let inner = circle(mid, s * 0.385)
            fill(well, inner); shade(inner, at: mid, r: s * 0.385, light: -0, dark: 0.1)
            UIColor.black.withAlphaComponent(0.16).setStroke(); inner.lineWidth = s * 0.007; inner.stroke()
            for _ in 0..<700 { grain(UIColor.black.withAlphaComponent(0.05), at: near(0.49), k: 0.4) }
        }
        mutating func pool(_ colour: UIColor, _ r: CGFloat) {
            let p = blob(mid, s * r, wobble: 0.025, points: 14)
            fill(colour, p, shadow: s * 0.008); shade(p, at: mid, r: s * r, light: 0.2, dark: 0.22)
        }
        mutating func swirl(_ colour: UIColor) {
            let path = UIBezierPath()
            var a = dice.between(0, .pi * 2), r = s * 0.02
            path.move(to: CGPoint(x: mid.x + cos(a) * r, y: mid.y + sin(a) * r))
            for _ in 0..<60 { a += 0.17; r += s * 0.0034; path.addLine(to: CGPoint(x: mid.x + cos(a) * r, y: mid.y + sin(a) * r)) }
            path.lineWidth = s * 0.022; path.lineCapStyle = .round
            colour.withAlphaComponent(0.75).setStroke(); path.stroke()
        }
        mutating func chunk(_ colour: UIColor, at p: CGPoint, r: CGFloat) {
            let path = blob(p, r, wobble: 0.3, points: 6)
            fill(colour.mix(.black, dice.between(0, 0.12)), path, shadow: r * 0.22); shade(path, at: p, r: r)
        }
        mutating func seared(_ colour: UIColor, at p: CGPoint, r: CGFloat) {
            let path = blob(p, r, wobble: 0.16, points: 8)
            fill(colour, path, shadow: s * 0.022)
            c.saveGState(); path.addClip()
            for _ in 0..<26 {
                let q = CGPoint(x: p.x + dice.between(-r, r), y: p.y + dice.between(-r, r))
                fill(Painter.rgb(0x4A2208).withAlphaComponent(dice.between(0.08, 0.34)), blob(q, r * dice.between(0.07, 0.2), wobble: 0.4, points: 6))
            }
            c.restoreGState()
            shade(path, at: p, r: r, light: 0.4, dark: 0.36)
        }
        mutating func smear(_ colour: UIColor) {
            let path = UIBezierPath()
            path.move(to: CGPoint(x: s * 0.24, y: s * 0.56))
            path.addCurve(to: CGPoint(x: s * 0.76, y: s * 0.4), controlPoint1: CGPoint(x: s * 0.34, y: s * 0.84), controlPoint2: CGPoint(x: s * 0.72, y: s * 0.74))
            path.addCurve(to: CGPoint(x: s * 0.24, y: s * 0.56), controlPoint1: CGPoint(x: s * 0.66, y: s * 0.62), controlPoint2: CGPoint(x: s * 0.44, y: s * 0.66))
            path.close()
            fill(colour, path, shadow: s * 0.006); shade(path, at: mid, r: s * 0.3, light: 0.3, dark: 0.2)
        }
        mutating func leaf(_ colour: UIColor, at p: CGPoint, r: CGFloat) {
            let a = dice.between(0, .pi * 2), tip = CGPoint(x: p.x + cos(a) * r, y: p.y + sin(a) * r), tail = CGPoint(x: p.x - cos(a) * r, y: p.y - sin(a) * r)
            let side = CGPoint(x: -sin(a) * r * 0.85, y: cos(a) * r * 0.85)
            let path = UIBezierPath()
            path.move(to: tail)
            path.addQuadCurve(to: tip, controlPoint: CGPoint(x: p.x + side.x, y: p.y + side.y))
            path.addQuadCurve(to: tail, controlPoint: CGPoint(x: p.x - side.x, y: p.y - side.y))
            fill(colour.mix(.white, dice.between(0, 0.18)), path, shadow: r * 0.22); shade(path, at: p, r: r, light: 0.25, dark: 0.22)
            let vein = UIBezierPath(); vein.move(to: tail); vein.addLine(to: tip); vein.lineWidth = max(1, r * 0.07)
            UIColor.white.withAlphaComponent(0.28).setStroke(); vein.stroke()
        }
        mutating func grain(_ colour: UIColor, at p: CGPoint, k: CGFloat = 1) {
            c.saveGState(); c.translateBy(x: p.x, y: p.y); c.rotate(by: dice.between(0, .pi))
            colour.setFill(); UIBezierPath(ovalIn: CGRect(x: -s * 0.011 * k, y: -s * 0.0045 * k, width: s * 0.022 * k, height: s * 0.009 * k)).fill()
            c.restoreGState()
        }
        mutating func nest(_ colour: UIColor) {
            pool(colour.mix(.black, 0.28), 0.24)
            for _ in 0..<120 {
                let p = near(0.13), r = s * dice.between(0.07, 0.17), a = dice.between(0, .pi * 2)
                let path = UIBezierPath(arcCenter: p, radius: r, startAngle: a, endAngle: a + dice.between(1.6, 3.8), clockwise: true)
                path.lineWidth = s * 0.014; path.lineCapStyle = .round
                c.saveGState(); c.setShadow(offset: CGSize(width: s * 0.003, height: s * 0.005), blur: s * 0.006, color: UIColor.black.withAlphaComponent(0.35).cgColor)
                colour.mix(dice.next() > 0.5 ? .white : .black, dice.between(0, 0.2)).setStroke(); path.stroke()
                c.restoreGState()
            }
        }
        mutating func loaf(_ colour: UIColor, at p: CGPoint, r: CGFloat) {
            let path = blob(p, r, wobble: 0.07, points: 10)
            fill(colour, path, shadow: s * 0.02); shade(path, at: p, r: r, light: 0.42, dark: 0.4)
            for i in -1...1 {
                let cut = UIBezierPath(); let x = p.x + CGFloat(i) * r * 0.4
                cut.move(to: CGPoint(x: x - r * 0.18, y: p.y - r * 0.4)); cut.addQuadCurve(to: CGPoint(x: x + r * 0.18, y: p.y + r * 0.4), controlPoint: CGPoint(x: x + r * 0.2, y: p.y - r * 0.08))
                cut.lineWidth = r * 0.09; cut.lineCapStyle = .round
                Painter.rgb(0xF1D59A).setStroke(); cut.stroke()
            }
        }
        mutating func disc(_ colour: UIColor, at p: CGPoint, r: CGFloat) {
            let path = circle(p, r)
            fill(colour, path, shadow: s * 0.024); shade(path, at: p, r: r, light: 0.35, dark: 0.34)
            UIColor.white.withAlphaComponent(0.2).setStroke(); let ring = circle(p, r * 0.82); ring.lineWidth = s * 0.006; ring.stroke()
        }
        mutating func quenelle(_ colour: UIColor, at p: CGPoint) {
            c.saveGState(); c.translateBy(x: p.x, y: p.y); c.rotate(by: -0.6)
            let path = UIBezierPath(ovalIn: CGRect(x: -s * 0.1, y: -s * 0.06, width: s * 0.2, height: s * 0.12))
            fill(colour, path, shadow: s * 0.016); shade(path, at: .zero, r: s * 0.1, light: 0.5, dark: 0.2)
            c.restoreGState()
        }
        /// The window, caught on the glaze.
        func gloss() {
            let path = UIBezierPath(arcCenter: mid, radius: s * 0.455, startAngle: .pi * 1.05, endAngle: .pi * 1.45, clockwise: true)
            path.lineWidth = s * 0.02; path.lineCapStyle = .round
            UIColor.white.withAlphaComponent(0.35).setStroke(); path.stroke()
        }
    }
}

private extension UIColor {
    func mix(_ other: UIColor, _ amount: CGFloat) -> UIColor {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0, r2: CGFloat = 0, g2: CGFloat = 0, b2: CGFloat = 0, a2: CGFloat = 0
        getRed(&r, green: &g, blue: &b, alpha: &a); other.getRed(&r2, green: &g2, blue: &b2, alpha: &a2)
        return UIColor(red: r + (r2 - r) * amount, green: g + (g2 - g) * amount, blue: b + (b2 - b) * amount, alpha: a)
    }
}
