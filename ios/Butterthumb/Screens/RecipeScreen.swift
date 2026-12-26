import SwiftUI

struct RecipeScreen: View {
    @Environment(Store.self) private var store
    @Environment(Guide.self) private var guide
    @Environment(CookSession.self) private var cook
    @Environment(\.dismiss) private var dismiss
    let recipe: Recipe
    @State private var servings = 0
    @State private var saving = false
    @State private var planning = false
    @State private var editing = false
    @State private var deleting = false
    @State private var day = Date.now
    @State private var ate = false
    private var scale: Double { Double(max(1, servings)) / Double(max(1, recipe.servings)) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Plate(recipe: recipe, size: 330, lifted: true)
                    .background { Glow(recipe: recipe) }
                    .overlay(alignment: .top) { Steam().frame(width: 250, height: 250).offset(y: -90) }
                    .visualEffect { content, proxy in
                        let y = proxy.frame(in: .scrollView).minY
                        return content.rotationEffect(.degrees(y / 6)).scaleEffect(1 + max(0, y) / 700)
                    }
                    .frame(maxWidth: .infinity).padding(.top, -34).padding(.bottom, 22)
                alerts
                Text(recipe.name).title(43)
                if let d = store.dislikes(recipe) { Text(d + ".").font(.bold(17)).foregroundStyle(Color.hot).padding(.top, 8) }
                Text("\(Engine.time(recipe.minutes)), using the \(store.gearText(recipe)). \(store.madeText(recipe)). \(recipe.source.isEmpty ? "Your own" : recipe.source).").say().padding(.top, 9)
                if !store.canCook(recipe) { Text("You don't have everything this cooks on.").font(.bold(17)).foregroundStyle(Color.alarm).padding(.top, 8) }
                actions
                amounts
                ForEach(recipe.ingredients) { row($0) }
                if recipe.ingredients.contains(where: \.guessed) { Text("Some amounts weren't in the original. Tap Edit to fill them in.").say(16).padding(.top, 8) }
                Text("How to make it").heading().padding(.top, 28).padding(.bottom, 8)
                ForEach(Array(recipe.steps.enumerated()), id: \.element.id) { i, s in
                    HStack(alignment: .firstTextBaseline, spacing: 14) {
                        Text("\(i + 1)").font(.bold(18)).frame(width: 18, alignment: .leading)
                        Text("\(Text(Engine.text(s, recipe.ingredients, scale: scale, metric: store.metric)).font(.plain(18)))\(Text(s.minutes.map { "  " + Engine.time($0).replacingOccurrences(of: " ", with: "\u{00a0}") } ?? "").font(.bold(18)))").lineSpacing(3)
                    }
                    .padding(.vertical, 8).accessibilityElement(children: .combine)
                }
                TextField("Shopping note", text: Binding(get: { recipe.shopNote }, set: { recipe.shopNote = $0; store.commit() }), prompt: Text("Note for next shop, like buy more limes"), axis: .vertical).font(.plain(17)).padding(15).background(.white.opacity(0.55), in: .rect(cornerRadius: 17)).padding(.top, 18)
                thoughts
                if recipe.notes.last?.before != nil { Button("Undo the last change") { withAnimation { store.undoLastLesson(recipe); store.message = "Back to how it was." } }.font(.bold(17)).frame(minHeight: 48).buttonStyle(.plain) }
                Button { ate = true } label: { OptionRow(icon: "checkmark.circle", title: "I already made this", detail: "Say how it was without cooking along.") }.buttonStyle(.plain).padding(.top, 14)
                if !recipe.allergens.isEmpty || recipe.starter { Text(allergyLine).say(16).padding(.top, 24) }
                if let link = recipe.link { Link(destination: link) { OptionRow(icon: "safari", title: "Open the original") }.padding(.top, 10) }
            }
            .padding(.horizontal, 24).padding(.bottom, 30)
        }
        .scrollIndicators(.hidden).fadeBottom().background { Table() }.foregroundStyle(Color.ink)
        .safeAreaInset(edge: .bottom) {
            Button(cook.recipeID == recipe.id ? "Carry on cooking" : "Start cooking") { cook.start(recipe, servings: servings); guide.cooking = recipe }
                .buttonStyle(MainButton()).disabled(recipe.steps.isEmpty).padding(.horizontal, 20).padding(.bottom, 10)
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("More", systemImage: "ellipsis") {
                    Button("Edit", systemImage: "pencil") { editing = true }
                    ShareLink(item: shareText)
                    Button(recipe.starter ? "Remove from Saved" : "Delete recipe", systemImage: "trash", role: .destructive) { deleting = true }
                }
            }
        }
        .onAppear { if servings == 0 { servings = cook.recipeID == recipe.id ? cook.servings : (recipe.starter ? max(1, store.eating.count) : recipe.servings) } }
        .sheet(isPresented: $saving) { SaveSheet(recipe: recipe) }
        .fullScreenCover(isPresented: $ate) {
            AfterDinner(recipe: recipe) { ate = false }
                .background(Color.dusk.ignoresSafeArea()).foregroundStyle(.white).preferredColorScheme(.dark)
        }
        .sheet(isPresented: $editing) { RecipeEditor(recipe: recipe) }
        .sheet(isPresented: $planning) {
            Sheet {
                Text("Plan \(recipe.name)").title(31)
                DatePicker("Day", selection: $day, in: Calendar.current.startOfDay(for: .now)..., displayedComponents: .date).datePickerStyle(.graphical).tint(Color.hot)
                Button("Plan it") { store.plan(recipe, on: day); planning = false; withAnimation { store.message = "Planned for \(day.formatted(.dateTime.weekday(.wide).day().month(.wide)))." } }.buttonStyle(MainButton())
            }
            .presentationDetents([.large])
        }
        .confirmationDialog(recipe.starter ? "Remove \(recipe.name) from Saved?" : "Delete \(recipe.name)? You can't undo this.", isPresented: $deleting, titleVisibility: .visible) {
            Button(recipe.starter ? "Remove" : "Delete", role: .destructive) { dismiss(); store.delete(recipe) }
        }
    }

    @ViewBuilder private var alerts: some View {
        if let c = store.clashText(recipe) {
            Button { guide.path.append(.people) } label: { AllergyAlert(title: c, detail: "Tap to change who's eating.") }.buttonStyle(.plain).padding(.bottom, 20)
        } else if store.needsCheck(recipe) {
            Button { editing = true } label: { AllergyAlert(title: "Check this one first", detail: "It came from outside Butterthumb, and someone eating has an allergy. Tap to check what's in it.") }.buttonStyle(.plain).padding(.bottom, 20)
        }
    }
    private var allergyLine: String {
        (recipe.allergens.isEmpty ? "None of the allergens Butterthumb tracks." : "Contains " + Engine.list(recipe.allergens.map { $0.rawValue.lowercased() }.sorted()) + ".") + " Always check the packets, because brands differ."
    }

    private var actions: some View {
        HStack {
            action(recipe.saved ? "Saved" : "Save", recipe.saved ? "bookmark.fill" : "bookmark") { saving = true }
            action("Shop", "bag") {
                let n = store.shopFor(recipe, servings: servings); guide.openShopping()
                withAnimation { store.message = !recipe.shopNote.isEmpty ? "Remember: " + recipe.shopNote : n == 0 ? "You've got it all, or it's on your list." : "\(n) added for \(recipe.name.lowercased())." }
            }
            action("Plan", "calendar") { planning = true }
            ShareLink(item: shareText) { label("Send", "square.and.arrow.up") }.buttonStyle(.plain)
        }
        .padding(.vertical, 16)
    }
    private func action(_ t: String, _ icon: String, _ act: @escaping () -> Void) -> some View { Button(action: act) { label(t, icon) }.buttonStyle(.plain) }
    private func label(_ t: String, _ icon: String) -> some View {
        VStack(spacing: 5) { Image(systemName: icon).font(.system(size: 21, weight: .medium)).frame(height: 25); Text(t).font(.bold(14.5)) }.frame(maxWidth: .infinity, minHeight: 52).contentShape(.rect).foregroundStyle(Color.ink)
    }

    private var amounts: some View {
        HStack {
            HStack(spacing: 0) {
                Button { servings = max(1, servings - 1) } label: { Image(systemName: "minus").frame(width: 44, height: 44) }.accessibilityLabel("Fewer people").padding(.leading, -14)
                Text("For \(servings)").font(.bold(18)).frame(minWidth: 54).contentTransition(.numericText())
                Button { servings = min(24, servings + 1) } label: { Image(systemName: "plus").frame(width: 44, height: 44) }.accessibilityLabel("More people")
            }
            .font(.system(size: 17, weight: .bold))
            Spacer()
        }
        .buttonStyle(.plain).sensoryFeedback(.selection, trigger: servings)
    }

    private func row(_ i: Ingredient) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 0) {
            Text(i.guessed && i.amount == nil ? "?" : Engine.amount(i.amount, i.unit, scale: scale, metric: store.metric)).font(.bold(18)).foregroundStyle(i.previous == nil ? Color.ink : .hot).frame(width: 98, alignment: .leading)
            Text(i.name).font(.plain(18))
            if let old = i.previous { Text(Engine.amount(old, i.unit, scale: scale, metric: store.metric)).font(.plain(15.5)).strikethrough().foregroundStyle(Color.softInk).padding(.leading, 8).accessibilityLabel("was \(Engine.amount(old, i.unit, scale: scale, metric: store.metric))") }
            Spacer(minLength: 8)
            if !store.has(i.name) { Text("Need").font(.bold(15.5)).foregroundStyle(Color.hot) }
        }
        .padding(.vertical, 7).accessibilityElement(children: .combine)
    }

    @ViewBuilder private var thoughts: some View {
        let all = store.ratings(recipe)
        if !all.isEmpty {
            Text("What everyone thought").heading().padding(.top, 28).padding(.bottom, 4)
            ForEach(all, id: \.name) { a in HStack { Text(a.name).font(.plain(19)); Spacer(); Plates(who: a.name, count: a.plates, size: 20) }.padding(.vertical, 8).accessibilityElement(children: .combine) }
        }
        if !recipe.notes.isEmpty {
            Text("How it got good").heading().padding(.top, 28).padding(.bottom, 4)
            ForEach(recipe.notes, id: \.self) { n in
                HStack(alignment: .firstTextBaseline, spacing: 14) { Text(n.date, format: .dateTime.day().month(.abbreviated)).font(.bold(17)).frame(width: 64, alignment: .leading); Text(n.text).font(.plain(18)) }.padding(.vertical, 7).accessibilityElement(children: .combine)
            }
        }
    }

    private var shareText: String {
        "\(recipe.name)\nFor \(servings). \(Engine.time(recipe.minutes)).\n\n"
            + recipe.ingredients.map { i in [Engine.amount(i.amount, i.unit, scale: scale, metric: store.metric), i.name].filter { !$0.isEmpty }.joined(separator: " ") }.joined(separator: "\n") + "\n\n"
            + recipe.steps.enumerated().map { "\($0 + 1). \(Engine.text($1, recipe.ingredients, scale: scale, metric: store.metric))" }.joined(separator: "\n")
            + (recipe.link.map { "\n\n\($0.absoluteString)" } ?? "")
    }
}
