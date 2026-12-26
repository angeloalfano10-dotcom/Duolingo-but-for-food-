import SwiftUI

extension Color {
    static let ink = Color(red: 0.102, green: 0.106, blue: 0.118)
    static let softInk = Color.ink.opacity(0.82)
    static let paper = Color(red: 0.957, green: 0.953, blue: 0.945)
    static let hot = Color(red: 0.6, green: 0.2, blue: 0)
    static let alarm = Color(red: 0.70, green: 0.15, blue: 0.10)
    static let glow = Color(red: 1, green: 0.773, blue: 0.627)
    static let dusk = Color(red: 0.133, green: 0.145, blue: 0.176)
}

extension Font {
    static func bold(_ size: CGFloat, _ style: Font.TextStyle = .body) -> Font { .custom("Geist-SemiBold", size: size, relativeTo: style) }
    static func plain(_ size: CGFloat, _ style: Font.TextStyle = .body) -> Font { .custom("Geist-Regular", size: size, relativeTo: style) }
}

extension View {
    func title(_ size: CGFloat = 44) -> some View {
        font(.bold(size, .largeTitle)).tracking(-size * 0.045).lineSpacing(-2).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
    }
    func heading() -> some View { font(.bold(27, .title2)).tracking(-1.1).accessibilityAddTraits(.isHeader) }
    func say(_ size: CGFloat = 18) -> some View { font(.plain(size)).tracking(-0.2).lineSpacing(3).foregroundStyle(Color.softInk).fixedSize(horizontal: false, vertical: true) }
}

extension View {
    /// Lists fade out just under the words at the top.
    func fadeTop() -> some View {
        mask { VStack(spacing: 0) { LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom).frame(height: 14); Color.black }.ignoresSafeArea(edges: .bottom) }
    }
    /// Lists fade out just above the main button.
    func fadeBottom() -> some View {
        mask { VStack(spacing: 0) { Color.black; LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom).frame(height: 26) }.ignoresSafeArea(edges: .top) }
    }
}

/// The table, and the sun falling on it.
struct Table: View {
    @Environment(\.accessibilityReduceMotion) private var still
    private let began = Date.now
    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: still)) { t in
            GeometryReader { g in
                let lean = still ? .zero : Tilt.shared.lean
                Rectangle()
                    .fill(LinearGradient(colors: [Color(red: 0.80, green: 0.79, blue: 0.78), Color(red: 0.66, green: 0.66, blue: 0.69)], startPoint: .topLeading, endPoint: .bottomTrailing))
                    .colorEffect(ShaderLibrary.windowLight(.float2(g.size), .float(still ? 0 : t.date.timeIntervalSince(began)), .float2(lean)))
            }
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
        .onAppear { if !still { Tilt.shared.start() } }
    }
}

/// A real dinner seen from above. Recipes without a photo get a clean plate.
struct Plate: View {
    let recipe: Recipe?
    var photo: Data?
    var photoID = ""
    var size: CGFloat
    var lifted = false
    /// Turns the food, not its shadow. The light doesn't move.
    var turn: Double = 0
    @Environment(\.displayScale) private var scale

    private var picture: UIImage? {
        let px = Int(min(1200, size * scale))
        if let photo { return PictureCache.shared.image(photo, id: photoID, size: px) }
        if let r = recipe {
            if let p = r.photo { return PictureCache.shared.image(p, id: r.id.uuidString, size: px) }
            if let a = r.art { return PictureCache.shared.art(a, size: px) }
            return Painter.image(name: r.name, ingredients: r.ingredients.map(\.name), size: px)
        }
        return nil
    }

    var body: some View {
        ZStack {
            if let picture {
                Image(uiImage: picture).resizable().scaledToFill().frame(width: size, height: size).clipShape(.circle).rotationEffect(.degrees(turn))
            } else {
                Circle().fill(LinearGradient(colors: [Color(white: 0.99), Color(white: 0.9)], startPoint: .topLeading, endPoint: .bottomTrailing))
                Circle().stroke(Color.black.opacity(0.1), lineWidth: max(1, size * 0.008)).padding(size * 0.15)
                Text(recipe.map { String($0.name.prefix(1)) } ?? "").font(.bold(size * 0.3)).foregroundStyle(Color.ink.opacity(0.4)).dynamicTypeSize(.large)
            }
            Circle().strokeBorder(LinearGradient(colors: [.white.opacity(0.5), .clear, .black.opacity(0.22)], startPoint: .topLeading, endPoint: .bottomTrailing), lineWidth: max(0.75, size * 0.007))
        }
        .frame(width: size, height: size)
        .background {
            Circle().fill(.black.opacity(0.5)).shadow(color: Color(red: 0.08, green: 0.09, blue: 0.14).opacity(0.32), radius: size * 0.02, x: size * 0.012, y: size * 0.02)
                .shadow(color: Color(red: 0.08, green: 0.09, blue: 0.14).opacity(lifted ? 0.34 : 0.26), radius: size * (lifted ? 0.1 : 0.06), x: size * 0.06, y: size * (lifted ? 0.12 : 0.08))
                .padding(1)
        }
        .accessibilityHidden(true)
    }
}

/// Every tappable thing gives way a little and taps back.
struct Press: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.96 : 1)
            .opacity(configuration.isPressed ? 0.82 : 1)
            .animation(.spring(duration: 0.3, bounce: 0.45), value: configuration.isPressed)
            .sensoryFeedback(.impact(weight: .light), trigger: configuration.isPressed) { _, down in down }
    }
}
extension ButtonStyle where Self == Press { static var press: Press { Press() } }

/// The one main button on a screen.
struct MainButton: ButtonStyle {
    var light = false
    /// For a second choice on a dark screen.
    var quiet = false
    @Environment(\.isEnabled) private var on
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.bold(20)).tracking(-0.5)
            .foregroundStyle(quiet ? Color.white : light ? Color.ink : .paper)
            .frame(maxWidth: .infinity, minHeight: 62)
            .glassEffect(.regular.tint(quiet ? Color.white.opacity(0.14) : light ? Color.white : .ink).interactive(), in: .rect(cornerRadius: 24))
            .contentShape(.rect)
            .opacity(on ? 1 : 0.4)
            .scaleEffect(configuration.isPressed ? 0.965 : 1)
            .animation(.spring(duration: 0.3), value: configuration.isPressed)
            .sensoryFeedback(.impact(weight: .medium), trigger: configuration.isPressed) { _, down in down }
    }
}

/// A word you can switch on or off.
struct Chip: View {
    let text: String
    var on = false
    var crossed = false
    var onPaper = false
    var action: () -> Void
    var body: some View {
        Button(action: action) {
            Text(text).font(.bold(17)).tracking(-0.4).strikethrough(crossed)
                .padding(.horizontal, 16).frame(minHeight: 44)
                .foregroundStyle(on ? Color.white : .ink)
                .background(on ? Color.ink : onPaper ? Color.black.opacity(0.07) : .white.opacity(0.55), in: .rect(cornerRadius: 16))
                .opacity(crossed ? 0.55 : 1)
        }
        .buttonStyle(.press)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// Lays words out like a sentence.
struct Flow: Layout {
    var gap: CGFloat = 8
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { place(proposal.width ?? 340, subviews).size }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (view, p) in zip(subviews, place(bounds.width, subviews).points) {
            view.place(at: CGPoint(x: bounds.minX + p.x, y: bounds.minY + p.y), proposal: ProposedViewSize(width: bounds.width, height: nil))
        }
    }
    private func place(_ width: CGFloat, _ views: Subviews) -> (points: [CGPoint], size: CGSize) {
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, points: [CGPoint] = []
        for v in views {
            let s = v.sizeThatFits(ProposedViewSize(width: width, height: nil))
            if x > 0, x + s.width > width { x = 0; y += row + gap; row = 0 }
            points.append(CGPoint(x: x, y: y)); x += s.width + gap; row = max(row, s.height)
        }
        return (points, CGSize(width: width, height: y + row))
    }
}

/// Five little plates. Tap to rate, or just show a score.
struct Plates: View {
    let who: String
    let count: Int
    var size: CGFloat = 40
    var dark = false
    var set: ((Int) -> Void)?
    var body: some View {
        HStack(spacing: set == nil ? 5 : 6) {
            ForEach(1...5, id: \.self) { n in
                let dish = Circle().fill(n <= count ? (dark ? Color.paper : .ink) : .clear)
                    .overlay { Circle().strokeBorder(dark ? Color.white.opacity(n <= count ? 0 : 0.55) : .ink.opacity(n <= count ? 0 : 0.45), lineWidth: size > 24 ? 2 : 1.5) }
                    .overlay { if n <= count, size > 24 { Circle().stroke((dark ? Color.ink : .white).opacity(0.3), lineWidth: 1.5).padding(size * 0.16) } }
                    .frame(width: size, height: size)
                if let set {
                    Button { set(n == count ? 0 : n) } label: { dish.frame(minWidth: 44, minHeight: 44) }
                        .buttonStyle(.press).accessibilityLabel("\(who), \(n) out of 5").accessibilityAddTraits(n == count ? .isSelected : [])
                } else { dish }
            }
        }
        .accessibilityElement(children: set == nil ? .ignore : .contain)
        .accessibilityLabel(set == nil ? "\(count) out of 5" : "\(who)'s rating")
    }
}

struct RecipeRow: View {
    @Environment(Store.self) private var store
    let recipe: Recipe
    var body: some View {
        HStack(spacing: 15) {
            Plate(recipe: recipe, size: 62)
            VStack(alignment: .leading, spacing: 2) {
                Text(recipe.name).font(.bold(18)).tracking(-0.5)
                Text("\(Engine.time(recipe.minutes)), \(store.madeText(recipe).lowercased())").font(.plain(15.5)).foregroundStyle(Color.softInk)
                if let c = store.clashText(recipe) { Text(c).font(.bold(15.5)).foregroundStyle(Color.alarm) }
                else if store.needsCheck(recipe) { Text("Check the allergies").font(.bold(15.5)).foregroundStyle(Color.alarm) }
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 8).contentShape(.rect).foregroundStyle(Color.ink)
        .scrollTransition { content, phase in content.opacity(phase.isIdentity ? 1 : 0.35).scaleEffect(phase.isIdentity ? 1 : 0.94, anchor: .leading) }
        .accessibilityElement(children: .combine)
    }
}

struct Field: View {
    var icon: String
    var prompt: String
    @Binding var text: String
    var onPaper = false
    var submit: () -> Void = {}
    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: icon).font(.system(size: 17, weight: .semibold)).accessibilityHidden(true)
            TextField(prompt, text: $text, prompt: Text(prompt).foregroundStyle(Color.softInk)).font(.plain(18)).onSubmit(submit)
        }
        .padding(.horizontal, 15).frame(minHeight: 50)
        .background(onPaper ? Color.black.opacity(0.07) : .white.opacity(0.55), in: .rect(cornerRadius: 17))
        .foregroundStyle(Color.ink)
    }
}

/// The big red notice. Always the first thing on a recipe someone can't have.
struct AllergyAlert: View {
    let title: String
    let detail: String
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.bold(25, .title2)).tracking(-1)
            Text(detail).font(.plain(17))
        }
        .foregroundStyle(.white).frame(maxWidth: .infinity, alignment: .leading).padding(18)
        .background(Color.alarm, in: .rect(cornerRadius: 22))
        .accessibilityElement(children: .combine)
    }
}

struct Sheet<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        ScrollView { VStack(alignment: .leading, spacing: 0) { content }.padding(24).padding(.top, 6).frame(maxWidth: .infinity, alignment: .leading) }
            .scrollBounceBehavior(.basedOnSize)
            .foregroundStyle(Color.ink)
            .presentationBackground(Color.paper).presentationDragIndicator(.visible).presentationCornerRadius(38)
    }
}

struct OptionRow: View {
    var icon: String?
    var title: String
    var detail: String?
    var on: Bool?
    var body: some View {
        HStack(spacing: 16) {
            if let icon { Image(systemName: icon).font(.system(size: 22, weight: .medium)).frame(width: 30).accessibilityHidden(true) }
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.bold(19)).tracking(-0.5)
                if let detail { Text(detail).font(.plain(16)).foregroundStyle(Color.softInk) }
            }
            Spacer(minLength: 0)
            if let on { Image(systemName: on ? "checkmark.circle.fill" : "circle").font(.system(size: 25)).accessibilityHidden(true) }
        }
        .multilineTextAlignment(.leading).padding(.vertical, 11).contentShape(.rect).foregroundStyle(Color.ink)
        .accessibilityElement(children: .combine).accessibilityAddTraits(on == true ? .isSelected : [])
    }
}
