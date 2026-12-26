import PhotosUI
import SwiftUI

struct KitchenScreen: View {
    @Environment(Store.self) private var store
    @Environment(Guide.self) private var guide
    let zoom: Namespace.ID
    @State private var entry = ""
    @State private var scanning = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                let n = store.shop.count { !$0.done }
                HStack(spacing: 20) { tab("Fridge", false); tab(n > 0 ? "To buy \(n)" : "To buy", true) }.padding(.bottom, 12)
                if guide.shopping { shop } else { fridge }
            }
            .padding(.horizontal, 24).padding(.top, 4).padding(.bottom, 60)
        }
        .scrollIndicators(.hidden).scrollDismissesKeyboard(.immediately).fadeTop()
        .sheet(isPresented: $scanning) { FridgeScan {} }
    }
    private func tab(_ t: String, _ shopping: Bool) -> some View {
        Button { withAnimation(.easeOut(duration: 0.2)) { guide.shopping = shopping } } label: { Text(t).font(.bold(32, .title)).tracking(-1.4).opacity(guide.shopping == shopping ? 1 : 0.5).frame(minHeight: 44) }
            .buttonStyle(.press).accessibilityAddTraits(guide.shopping == shopping ? .isSelected : [])
    }

    // MARK: Fridge

    @ViewBuilder private var fridge: some View {
        HStack(spacing: 8) {
            Field(icon: "plus", prompt: "Add something", text: $entry) {
                store.stock(entry, days: Engine.aisle(for: entry).usualDays); store.commit(); store.rebuildDeck(); entry = ""
            }
            .submitLabel(.done)
            Button { scanning = true } label: { Image(systemName: "camera").font(.system(size: 19, weight: .semibold)).frame(width: 50, height: 50).background(.white.opacity(0.55), in: .rect(cornerRadius: 17)) }
                .buttonStyle(.press).accessibilityLabel("Take a photo of your fridge")
        }
        if let best = store.recipes.filter({ store.fits($0) }).max(by: { store.usesUp($0).count < store.usesUp($1).count }), !store.usesUp(best).isEmpty {
            let names = store.usesUp(best).map { $0.name.lowercased() }
            Text("Use these up").heading().padding(.top, 26)
            Text(Engine.capitalised(Engine.list(names)) + (names.count > 1 ? " go into this one." : " goes into this one.")).say(17).padding(.top, 2)
            Button { guide.path.append(.recipe(best.id)) } label: { RecipeRow(recipe: best).matchedTransitionSource(id: best.id, in: zoom) }.buttonStyle(.press)
        }
        let fresh = store.kitchen.filter { $0.useBy != nil }, dry = store.kitchen.filter { $0.useBy == nil }
        Text("In the fridge").heading().padding(.top, 26).padding(.bottom, 10)
        if fresh.isEmpty { Text("Only if you want it. Take a photo and dinners will match what's in.").say(17) }
        else { items(fresh); Text("Tap anything you've run out of.").say(16).padding(.top, 10) }
        Text("In the cupboard").heading().padding(.top, 26).padding(.bottom, 10)
        items(dry)
        if store.kitchen.contains(where: \.gone) {
            Button("Clear what's crossed out") { withAnimation { for k in store.kitchen where k.gone { store.context.delete(k) }; store.commit() } }.font(.bold(17)).frame(minHeight: 48).buttonStyle(.press)
        }
        Text("You cook with").heading().padding(.top, 26)
        Text("Tonight only shows what these can make.").say(17).padding(.top, 2).padding(.bottom, 12)
        Flow { ForEach(Gear.allCases, id: \.self) { g in Chip(text: g.rawValue, on: store.gear.contains(g)) { store.gear.formSymmetricDifference([g]) } } }
        Button { guide.path.append(.settings) } label: { OptionRow(icon: "gearshape", title: "Settings") }.buttonStyle(.press).padding(.top, 22)
    }
    private func items(_ l: [KitchenItem]) -> some View {
        Flow { ForEach(l) { k in Chip(text: k.name, crossed: k.gone) { k.gone.toggle(); store.commit(); store.rebuildDeck() }.accessibilityHint(k.gone ? "Marked as run out" : "Marks it as run out") } }
    }

    // MARK: To buy

    @ViewBuilder private var shop: some View {
        Field(icon: "plus", prompt: "Add something", text: $entry) { store.addToShop(entry); entry = "" }.submitLabel(.done)
        if store.shop.isEmpty { Text("Nothing to get. Open a recipe and tap Shop to fill this in.").say().padding(.top, 20) }
        ForEach(Aisle.allCases, id: \.self) { aisle in
            let l = store.shop.filter { $0.aisle == aisle }
            if !l.isEmpty {
                Text(aisle.rawValue).font(.bold(16)).padding(.top, 20).padding(.bottom, 2).accessibilityAddTraits(.isHeader)
                ForEach(l) { s in
                    Button { withAnimation(.easeOut(duration: 0.2)) { s.done.toggle(); store.commit(); store.rebuildDeck() } } label: {
                        HStack(spacing: 13) {
                            Image(systemName: s.done ? "checkmark.circle.fill" : "circle").font(.system(size: 26))
                            Text(s.name).font(.plain(21)).strikethrough(s.done)
                            Spacer()
                            Text(s.amount).font(.plain(16)).foregroundStyle(Color.softInk)
                        }
                        .opacity(s.done ? 0.55 : 1).frame(minHeight: 48).contentShape(.rect).accessibilityElement(children: .combine).accessibilityAddTraits(s.done ? .isSelected : [])
                    }
                    .buttonStyle(.press).contextMenu { Button("Delete", role: .destructive) { withAnimation { store.deleteShop(s) } } }
                }
            }
        }
        if store.shop.contains(where: \.done) {
            Button { withAnimation { store.putAway(); guide.shopping = false; store.message = "Put away. Your kitchen is up to date." } } label: { OptionRow(icon: "checkmark", title: "Put away what you've got", detail: "Moves it into your kitchen.") }
                .buttonStyle(.press).padding(.top, 14)
        }
        if store.shop.contains(where: { !$0.done }) {
            ShareLink(item: store.shop.filter { !$0.done }.map { $0.amount.isEmpty ? $0.name : "\($0.name), \($0.amount)" }.joined(separator: "\n")) { OptionRow(icon: "square.and.arrow.up", title: "Send the list") }.buttonStyle(.press)
        }
    }
}

/// Take or choose a picture. Used for the fridge, recipes, pans and dinners.
struct PictureButtons: View {
    var take = "Take a photo"
    var choose = "Choose from your photos"
    var quiet = false
    var picked: (Data) -> Void
    @State private var camera = false
    @State private var item: PhotosPickerItem?
    var body: some View {
        VStack(spacing: 6) {
            if CameraView.isAvailable {
                Button(take) { camera = true }.buttonStyle(MainButton(quiet: quiet))
                PhotosPicker(selection: $item, matching: .images) { Text(choose).font(.bold(17)).frame(maxWidth: .infinity, minHeight: 48) }.buttonStyle(.press)
            } else {
                PhotosPicker(selection: $item, matching: .images) { Text(choose) }.buttonStyle(MainButton(quiet: quiet))
            }
        }
        .fullScreenCover(isPresented: $camera) { CameraView { data in camera = false; if let data { picked(data) } }.ignoresSafeArea() }
        .onChange(of: item) { _, new in
            guard let new else { return }
            Task { if let data = try? await new.loadTransferable(type: Data.self) { picked(data) }; item = nil }
        }
    }
}

struct FridgeScan: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    var done: () -> Void
    @State private var photo: UIImage?
    @State private var foods: [FoundFood] = []
    @State private var wrong: Set<UUID> = []
    @State private var problem: String?
    @State private var working = false

    var body: some View {
        Sheet {
            if let photo { Image(uiImage: photo).resizable().scaledToFill().frame(maxWidth: .infinity).frame(height: 190).clipShape(.rect(cornerRadius: 22)).padding(.bottom, 16).accessibilityLabel("Your fridge") }
            if working {
                Text("Looking…").title(31)
                Text("Finding what you've got.").say(17).padding(.top, 4)
                ProgressView().frame(maxWidth: .infinity, minHeight: 120)
            } else if !foods.isEmpty {
                Text("Is this right?").title(31)
                Text("Tap anything that's wrong. Basics like oil, rice, garlic and onions are already counted.").say(17).padding(.top, 4).padding(.bottom, 14)
                Flow { ForEach(foods) { f in Chip(text: f.name, on: !wrong.contains(f.id), crossed: wrong.contains(f.id), onPaper: true) { wrong.formSymmetricDifference([f.id]) } } }
                Button("Looks right") {
                    for f in foods where !wrong.contains(f.id) { store.stock(f.name, days: f.days) }
                    store.commit(); store.rebuildDeck(); dismiss(); done()
                }
                .buttonStyle(MainButton()).padding(.top, 20)
            } else {
                Text(problem == nil ? "Open the fridge" : "Let's try that again").title(31)
                Text(problem ?? "Stand back so the shelves fit in. The photo stays on your iPhone.").say(17).padding(.top, 6).padding(.bottom, 20)
                PictureButtons(picked: read)
            }
        }
        .presentationDetents(foods.isEmpty && !working ? [.medium, .large] : [.large])
        .onAppear {
            #if DEBUG
            if ProcessInfo.processInfo.arguments.contains("-testing") { foods = ["Spinach", "Milk", "Red cabbage", "Cream"].map { FoundFood(name: $0, days: 3) } }
            #endif
        }
    }
    private func read(_ data: Data) {
        guard let cg = Pictures.open(data) else { problem = "That photo didn't open. Try another."; return }
        photo = UIImage(cgImage: cg); working = true; problem = nil
        Task {
            do { foods = try await Intelligence.foods(in: cg) } catch { problem = (error as? LocalizedError)?.errorDescription ?? "That didn't work. Try another photo." }
            working = false
        }
    }
}
