"""After npx expo export -p web, run python tests/dinner_flow.py with Playwright Chromium installed."""
import os
from pathlib import Path
from urllib.parse import unquote, urlparse

from playwright.sync_api import expect, sync_playwright

DIST = Path(__file__).resolve().parents[1] / "dist"
HOME = "https://butterthumb.test/"


def serve(route):
    path = (DIST / unquote(urlparse(route.request.url).path.lstrip("/"))).resolve()
    if not path.is_relative_to(DIST):
        return route.abort()
    route.fulfill(path=path if path.is_file() else DIST / "index.html")


def exercise(page):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.route("**/*", serve)

    def state():
        return page.evaluate("JSON.parse(localStorage.butterthumb_state_v1)")

    def tap(text):
        page.get_by_text(text, exact=True).first.click()

    def press(label):
        page.get_by_label(label, exact=True).first.click()

    page.goto(HOME)
    tap("Review 8 ingredients")
    before = len(state()["shoppingItems"])
    page.get_by_role("checkbox", disabled=False).first.click()
    tap("Add 3 to shopping")
    expect(page.get_by_text("Shopping list updated")).to_be_visible()
    assert len(state()["shoppingItems"]) == before + 3
    tap("20 min or less")
    expect(page.get_by_text("Chilli prawn stir-fry", exact=True)).to_be_visible()

    page.goto(HOME)
    tap("Open dish")
    press("Increase servings")
    tap("Start cooking")
    press("Ingredients checklist, 0 of 8 ready")
    page.get_by_role("checkbox").first.click()
    press("Go to step 4")
    assert state()["sessions"][0]["timers"][0]["status"] == "idle"
    press("Start timer")
    expect(page.get_by_text("Pause timer", exact=True)).to_be_visible()
    page.wait_for_function("JSON.parse(localStorage.butterthumb_state_v1).sessions[0].timers[0].endAt", timeout=4000)
    deadline = state()["sessions"][0]["timers"][0]["endAt"]
    assert deadline

    page.goto(HOME)
    tap("Resume cooking")
    expect(page.get_by_text("Ingredients (1/8) · Serves 5", exact=True)).to_be_visible()
    session = state()["sessions"][0]
    assert session["step"] == 3 and session["scale"] == 1.25
    assert session["timers"][0]["endAt"] == deadline
    tap("Next")
    tap("Done")
    tap("Log this cook")
    expect(page.get_by_text("Dinner logged.", exact=True)).to_be_visible()
    assert not state()["sessions"]

    page.set_viewport_size({"width": 1366, "height": 850})
    page.goto(HOME)
    expect(page.get_by_text("Cook it", exact=True)).to_be_visible()
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        exercise(browser.new_page(viewport={"width": 390, "height": 844}))
        browser.close()
