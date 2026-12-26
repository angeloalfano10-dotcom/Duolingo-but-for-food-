import SwiftData
import SwiftUI
import UserNotifications

@main struct ButterthumbApp: App {
    @State private var store: Store
    @State private var plus = Plus()
    @State private var cook = CookSession.shared

    init() {
        let args = ProcessInfo.processInfo.arguments
        let testing = args.contains("-testing")
        let types: [any PersistentModel.Type] = [Recipe.self, Dishlist.self, Person.self, KitchenItem.self, ShopItem.self, CookLog.self, PlannedDinner.self]
        let schema = Schema(types)
        let container: ModelContainer
        do {
            container = try ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema, isStoredInMemoryOnly: testing))
        } catch {
            // Keeps the app usable if the saved file can't be opened. The file itself is left alone.
            container = try! ModelContainer(for: schema, configurations: ModelConfiguration(schema: schema, isStoredInMemoryOnly: true))
        }
        var defaults = UserDefaults.standard
        if testing {
            defaults = UserDefaults(suiteName: "testing")!
            defaults.removePersistentDomain(forName: "testing")
            CookSession.shared.end()
        }
        let s = Store(container: container, defaults: defaults)
        #if DEBUG
        if args.contains("-sample") { Sample.fill(s) }
        #endif
        _store = State(initialValue: s)
        UNUserNotificationCenter.current().delegate = RingWhileOpen.shared
    }

    var body: some Scene {
        WindowGroup {
            Root()
                .environment(store).environment(plus).environment(cook)
                .tint(Color.ink)
                .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        }
    }
}

enum Route: Hashable { case recipe(UUID), list(UUID), calendar, dinners, people, settings, table, plan }
enum Place: String, CaseIterable { case tonight = "Tonight", saved = "Cookmarks", discover = "Dishcovery", kitchen = "Kitchen" }

/// Where you are in the app.
@Observable final class Guide {
    var place: Place = .tonight
    var path: [Route] = []
    var shopping = false
    var cooking: Recipe?
    var adding = false
    func openShopping() { path = []; place = .kitchen; shopping = true }
}

struct Root: View {
    @Environment(Store.self) private var store
    @Environment(CookSession.self) private var cook
    @State private var guide = Guide()
    @State private var chopped = false
    @Environment(\.scenePhase) private var phase
    @Namespace private var zoom

    var body: some View {
        @Bindable var guide = guide
        ZStack {
            if store.onboarded {
                NavigationStack(path: $guide.path) {
                    Home(zoom: zoom)
                        .navigationDestination(for: Route.self) { route in
                            Group {
                                switch route {
                                case .recipe(let id):
                                    if let r = store.recipe(id) { RecipeScreen(recipe: r).navigationTransition(.zoom(sourceID: id, in: zoom)) }
                                case .list(let id):
                                    if let l = store.lists.first(where: { $0.id == id }) { DishlistScreen(list: l, zoom: zoom) }
                                case .calendar: CalendarScreen(zoom: zoom)
                                case .dinners: DinnersScreen(zoom: zoom)
                                case .people: PeopleScreen()
                                case .settings: SettingsScreen()
                                case .table: CookedTableScreen()
                                case .plan: PlanDinnerScreen()
                                }
                            }
                            .toolbarBackgroundVisibility(.hidden, for: .navigationBar)
                        }
                }
                .transition(.opacity)
            } else if !chopped {
                ChopIntro { withAnimation { chopped = true } }.transition(.opacity)
            } else {
                Onboarding().transition(.opacity)
            }
        }
        .environment(guide)
        .preferredColorScheme(store.onboarded || chopped ? .light : .dark)
        .animation(.easeInOut(duration: 0.5), value: store.onboarded)
        .onChange(of: phase) { _, p in if p == .active { Tilt.shared.start() } else { Tilt.shared.stop() } }
        .fullScreenCover(item: $guide.cooking) { r in CookScreen(recipe: r).environment(guide) }
        .sensoryFeedback(.impact(weight: .light), trigger: guide.path.count)
        .sensoryFeedback(.impact(weight: .medium), trigger: guide.cooking == nil)
        .overlay(alignment: .bottom) { Message() }
        .onAppear { if cook.isCooking, let r = store.recipe(cook.recipeID) { guide.cooking = r } }
    }
}

/// Short note at the bottom that goes away by itself.
struct Message: View {
    @Environment(Store.self) private var store
    var body: some View {
        if let m = store.message {
            Text(m).font(.plain(17)).foregroundStyle(.white).padding(.horizontal, 18).padding(.vertical, 14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.ink, in: .rect(cornerRadius: 19)).padding(.horizontal, 20).padding(.bottom, 84)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .allowsHitTesting(false)
                .task(id: m) {
                    AccessibilityNotification.Announcement(m).post()
                    try? await Task.sleep(for: .seconds(2.8))
                    if !Task.isCancelled { withAnimation { store.message = nil } }
                }
        }
    }
}

struct Home: View {
    @Environment(Store.self) private var store
    @Environment(Guide.self) private var guide
    let zoom: Namespace.ID
    var body: some View {
        @Bindable var guide = guide
        ZStack {
            Table()
            VStack(spacing: 0) {
                words
                switch guide.place {
                case .tonight: TonightScreen(zoom: zoom)
                case .saved: SavedScreen(zoom: zoom)
                case .discover: DiscoverScreen(zoom: zoom)
                case .kitchen: KitchenScreen(zoom: zoom)
                }
            }
        }
        .foregroundStyle(Color.ink)
        .toolbarVisibility(.hidden, for: .navigationBar)
        .sheet(isPresented: $guide.adding) { AddRecipe() }
        .sensoryFeedback(.impact(weight: .light), trigger: guide.adding)
    }

    @Namespace private var drop

    private var words: some View {
        GlassEffectContainer(spacing: 10) {
        HStack(spacing: 8) {
            HStack(spacing: 0) {
            ForEach(Place.allCases, id: \.self) { p in
                Button { withAnimation(.spring(duration: 0.45, bounce: 0.35)) { guide.place = p } } label: {
                    Text(p.rawValue).font(.bold(15)).tracking(-0.6).lineLimit(1).minimumScaleFactor(0.7)
                        .opacity(guide.place == p ? 1 : 0.62).padding(.horizontal, 7).frame(minHeight: 40)
                        .background { if guide.place == p { Capsule().fill(.white.opacity(0.7)).matchedGeometryEffect(id: "drop", in: drop) } }
                        .contentShape(.rect)
                }
                .buttonStyle(.press).accessibilityAddTraits(guide.place == p ? [.isSelected] : [])
            }
            }
            .padding(4).glassEffect(.regular.interactive(), in: .capsule)
            Spacer(minLength: 0)
            Button { guide.adding = true } label: { Image(systemName: "plus").font(.system(size: 21, weight: .semibold)).frame(width: 48, height: 48) }
                .buttonStyle(.press).glassEffect(.regular.interactive(), in: .circle).accessibilityLabel("Add a recipe")
        }
        }
        .padding(.horizontal, 10).padding(.top, 2)
        .sensoryFeedback(.selection, trigger: guide.place)
    }
}
