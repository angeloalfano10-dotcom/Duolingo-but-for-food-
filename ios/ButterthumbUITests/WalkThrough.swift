import StoreKitTest
import XCTest

/// Uses the app like a person would, and keeps a picture of every screen.
@MainActor final class WalkThrough: XCTestCase {
    private let app = XCUIApplication()
    override func setUp() async throws { continueAfterFailure = false }

    private func open(_ extra: String...) { app.launchArguments = ["-testing"] + extra; app.launch() }
    private func snap(_ name: String) {
        Thread.sleep(forTimeInterval: 1.1)
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }
    private func tap(_ label: String, file: StaticString = #filePath, line: UInt = #line) {
        let b = app.buttons[label].firstMatch
        XCTAssertTrue(b.waitForExistence(timeout: 8), "No button called \(label)", file: file, line: line)
        b.tap()
    }
    private func back() { app.navigationBars.buttons.element(boundBy: 0).tap() }

    func testFirstRun() {
        open()
        XCTAssertTrue(app.buttons["Skip the onion"].waitForExistence(timeout: 12)); Thread.sleep(forTimeInterval: 2); snap("00-onion")
        for _ in 0..<5 { app.buttons.containing(NSPredicate(format: "label CONTAINS 'to go'")).firstMatch.tap() }
        snap("00b-half-chopped"); tap("Skip the onion")
        XCTAssertTrue(app.staticTexts["What's for dinner?"].waitForExistence(timeout: 10)); Thread.sleep(forTimeInterval: 1.5); snap("01-welcome")
        tap("Start clearing"); tap("Shellfish"); snap("02-allergies")
        tap("Next"); tap("1 hour"); snap("04-time")
        tap("Next"); XCTAssertTrue(app.buttons["Make this tonight"].waitForExistence(timeout: 5)); snap("07-last-plate")
        tap("Show me another"); tap("Make this tonight")
        XCTAssertTrue(app.buttons["Start cooking"].waitForExistence(timeout: 8)); snap("08-recipe-after-first-run")
    }

    func testCooking() {
        open("-sample")
        XCTAssertTrue(app.buttons["Make this"].waitForExistence(timeout: 10)); Thread.sleep(forTimeInterval: 4.5); snap("10-tonight")
        tap("Make this"); snap("11-recipe"); app.swipeUp(); snap("12-recipe-amounts"); app.swipeUp(); app.swipeUp(); snap("13-recipe-history")
        tap("Start cooking"); snap("14-cook"); tap("Next")
        app.buttons["timer"].firstMatch.tap()
        let alert = XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.buttons["Allow"]
        if alert.waitForExistence(timeout: 4) { alert.tap() }
        snap("15-timer"); tap("It's burning"); Thread.sleep(forTimeInterval: 1); snap("15b-burning"); tap("It's burning"); tap("Next"); snap("16-two-timers"); tap("Check the pan"); snap("17-check-the-pan"); app.swipeDown(velocity: .fast)
        Thread.sleep(forTimeInterval: 1)
        if app.buttons["Back to cooking"].exists { app.buttons["Back to cooking"].tap() }
        tap("Next"); tap("Next"); tap("Dinner's ready"); tap("You, 5 out of 5"); tap("Too salty"); snap("18-after-dinner")
        tap("Remember that"); XCTAssertTrue(app.buttons["Make this"].waitForExistence(timeout: 8)); snap("19-back-home")
    }

    func testPlaces() throws {
        let shop = try SKTestSession(configurationFileNamed: "Butterthumb"); shop.disableDialogs = true
        open("-sample")
        XCTAssertTrue(app.buttons["Make this"].waitForExistence(timeout: 10))
        tap("Open your calendar"); snap("20-calendar"); app.swipeUp()
        app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Your table'")).firstMatch.tap(); Thread.sleep(forTimeInterval: 8); snap("20b-table"); back()
        app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Cook several'")).firstMatch.tap(); snap("20c-plan"); back(); back()
        tap("Cookmarks"); snap("21-saved")
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'Date night'")).firstMatch.tap(); snap("22-dishlist"); back()
        tap("Dishcovery"); snap("23-discover")
        app.swipeUp(); snap("23b-shelves"); app.swipeDown(); app.swipeDown()
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'find'")).firstMatch.tap(); snap("23c-shelf-recipe"); back()
        tap("Kitchen"); snap("24-kitchen"); app.swipeUp(); snap("25-kitchen-lower")
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'Settings'")).firstMatch.tap(); snap("26-settings")
        app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'People and allergies'")).firstMatch.tap(); snap("27-people"); back()
        app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Butterthumb Plus'")).firstMatch.tap(); Thread.sleep(forTimeInterval: 4); snap("28-plus"); app.swipeDown(velocity: .fast); Thread.sleep(forTimeInterval: 1)
        back(); app.swipeDown(); app.swipeDown()
        app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'To buy'")).firstMatch.tap(); snap("29-to-buy")
        // This once stopped working after visiting Settings.
        tap("Add a recipe"); XCTAssertTrue(app.buttons["Get the recipe"].waitForExistence(timeout: 5))
    }

    func testAddingARecipe() {
        open("-sample")
        tap("Add a recipe"); snap("30-add")
        app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Type it in'")).firstMatch.tap()
        let name = app.textFields["Name"]; XCTAssertTrue(name.waitForExistence(timeout: 5)); name.tap(); name.typeText("Peanut noodles")
        let line = app.textFields["Add an ingredient"]; line.tap(); line.typeText("200 g noodles\n"); line.tap(); line.typeText("3 tbsp peanut butter\n")
        snap("31-check-it-over"); tap("Save"); snap("32-saved-message")
    }
}

/// Temporary: finds what stops the app when a step's timer starts.
@MainActor final class TimerHunt: XCTestCase {
    private func start(_ flag: String) {
        let app = XCUIApplication()
        app.launchArguments = ["-testing", "-sample", flag]; app.launch()
        for label in ["Make this", "Start cooking", "Next"] {
            let b = app.buttons[label].firstMatch
            XCTAssertTrue(b.waitForExistence(timeout: 20), label); b.tap()
        }
        app.buttons["timer"].firstMatch.tap()
        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.buttons["Allow"]
        if allow.waitForExistence(timeout: 4) { allow.tap() }
        Thread.sleep(forTimeInterval: 4)
        XCTAssertTrue(app.buttons["Next"].waitForExistence(timeout: 10), flag)
        app.terminate()
    }
    func testA() { start("-asShipped") }
    func testB() { start("-noActivity") }
    func testC() { start("-noClock") }
    func testD() { start("-noStage") }
    func testE() { start("-noAsk") }
}
