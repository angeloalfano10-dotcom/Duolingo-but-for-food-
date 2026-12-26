"""Fills in App Store Connect. Never submits for review. Each part reports its own result."""
import hashlib, json, os, sys, time, traceback, urllib.request, urllib.error
import jwt
from listing import *

APP = "6852467534"
KEY_ID, ISSUER = "2WQ6KFKTXS", "faa8b3e8-b7b3-46fe-a5b5-02254da77886"
KEY = os.environ["KEY"]
if "BEGIN PRIVATE KEY" not in KEY:
    import base64; KEY = base64.b64decode(KEY).decode()
SHOTDIR, OUT = sys.argv[1], open(sys.argv[2], "a")

def say(s): print(s); OUT.write(s + "\n"); OUT.flush()

def call(method, path, body=None):
    url = path if path.startswith("http") else "https://api.appstoreconnect.apple.com" + path
    now = int(time.time())
    token = jwt.encode({"iss": ISSUER, "iat": now, "exp": now + 600, "aud": "appstoreconnect-v1"}, KEY, algorithm="ES256", headers={"kid": KEY_ID})
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body else None,
                                 headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503) and attempt < 3: time.sleep(10); continue
            errors = json.loads(e.read() or b"{}").get("errors", [])
            raise RuntimeError(f"{e.code} " + "; ".join(x.get("detail", x.get("title", "")) for x in errors)[:600])

def rel(kind, id): return {"data": {"type": kind, "id": id}}
def make(kind, attributes=None, **rels):
    data = {"type": kind, "relationships": {k: rel(*v) for k, v in rels.items()}}
    if attributes: data["attributes"] = attributes
    return call("POST", f"/v1/{kind}", {"data": data})["data"]
def change(kind, id, attributes=None, **rels):
    data = {"type": kind, "id": id}
    if attributes: data["attributes"] = attributes
    if rels: data["relationships"] = {k: rel(*v) for k, v in rels.items()}
    return call("PATCH", f"/v1/{kind}/{id}", {"data": data})

def part(name):
    def run(f):
        if os.environ.get("ONLY") not in (None, name): return
        try: f(); say("OK   " + name)
        except Exception as e: say(f"FAIL {name}: {e}"); traceback.print_exc()
    return run

def upload(kind, path, **rels):
    blob = open(path, "rb").read()
    shot = make(kind, {"fileName": os.path.basename(path), "fileSize": len(blob)}, **rels)
    for op in shot["attributes"]["uploadOperations"]:
        req = urllib.request.Request(op["url"], method=op["method"], data=blob[op["offset"]:op["offset"] + op["length"]],
                                     headers={h["name"]: h["value"] for h in op["requestHeaders"]})
        urllib.request.urlopen(req, timeout=120).read()
    change(kind, shot["id"], {"uploaded": True, "sourceFileChecksum": hashlib.md5(blob).hexdigest()})

info = next(i for i in call("GET", f"/v1/apps/{APP}/appInfos")["data"])
version = call("GET", f"/v1/apps/{APP}/appStoreVersions?filter[platform]=IOS")["data"][0]

@part("category")
def _(): change("appInfos", info["id"], primaryCategory=("appCategories", "FOOD_AND_DRINK"))

@part("subtitle")
def _():
    for l in call("GET", f"/v1/appInfos/{info['id']}/appInfoLocalizations")["data"]:
        change("appInfoLocalizations", l["id"], {"subtitle": SUBTITLE})

@part("age rating")
def _():
    d = call("GET", f"/v1/appInfos/{info['id']}/ageRatingDeclaration")["data"]
    answers = {}
    for k, v in d["attributes"].items():
        if k == "kidsAgeBand" or "Override" in k or "Url" in k or "Number" in k: continue
        answers[k] = v
    text = ["alcoholTobaccoOrDrugUseOrReferences", "contests", "gamblingSimulated", "gunsOrOtherWeapons", "horrorOrFearThemes", "matureOrSuggestiveThemes",
            "medicalOrTreatmentInformation", "profanityOrCrudeHumor", "sexualContentGraphicAndNudity", "sexualContentOrNudity",
            "violenceCartoonOrFantasy", "violenceRealistic", "violenceRealisticProlongedGraphicOrSadistic"]
    change("ageRatingDeclarations", d["id"], {k: ("NONE" if k in text else False) for k in answers})

@part("content rights")
def _(): change("apps", APP, {"contentRightsDeclaration": "USES_THIRD_PARTY_CONTENT"})

@part("copyright")
def _(): change("appStoreVersions", version["id"], {"copyright": "2026 Butterthumb"})

locs = call("GET", f"/v1/appStoreVersions/{version['id']}/appStoreVersionLocalizations")["data"]
loc = next(l for l in locs if l["attributes"]["locale"] == "en-US")

@part("description and keywords")
def _(): change("appStoreVersionLocalizations", loc["id"], {"description": DESCRIPTION, "keywords": KEYWORDS, "promotionalText": PROMO})

@part("screenshots")
def _():
    sets = call("GET", f"/v1/appStoreVersionLocalizations/{loc['id']}/appScreenshotSets")["data"]
    s = next((x for x in sets if x["attributes"]["screenshotDisplayType"] == "APP_IPHONE_67"), None) or make(
        "appScreenshotSets", {"screenshotDisplayType": "APP_IPHONE_67"}, appStoreVersionLocalization=("appStoreVersionLocalizations", loc["id"]))
    if call("GET", f"/v1/appScreenshotSets/{s['id']}/appScreenshots")["data"]: return
    for n in SHOTS: upload("appScreenshots", f"{SHOTDIR}/{n}.png", appScreenshotSet=("appScreenshotSets", s["id"]))

@part("attach build")
def _():
    b = call("GET", f"/v1/builds?filter[app]={APP}&filter[processingState]=VALID&sort=-uploadedDate&limit=1")["data"]
    if not b: raise RuntimeError("no processed build yet")
    change("appStoreVersions", version["id"], build=("builds", b[0]["id"]))

@part("free app price")
def _():
    point = next(p for p in call("GET", f"/v1/apps/{APP}/appPricePoints?filter[territory]=USA&limit=200")["data"] if float(p["attributes"]["customerPrice"]) == 0)
    call("POST", "/v1/appPriceSchedules", {"data": {"type": "appPriceSchedules", "relationships": {"app": rel("apps", APP), "baseTerritory": rel("territories", "USA"),
        "manualPrices": {"data": [{"type": "appPrices", "id": "${p}"}]}}}, "included": [{"type": "appPrices", "id": "${p}", "attributes": {"startDate": None},
        "relationships": {"appPricePoint": rel("appPricePoints", point["id"])}}]})

territories = [t["id"] for t in call("GET", "/v1/territories?limit=200")["data"]]

@part("available in every country")
def _():
    ids = ["${t%d}" % i for i in range(len(territories))]
    call("POST", "/v2/appAvailabilities", {"data": {"type": "appAvailabilities", "attributes": {"availableInNewTerritories": True}, "relationships": {
        "app": rel("apps", APP), "territoryAvailabilities": {"data": [{"type": "territoryAvailabilities", "id": i} for i in ids]}}},
        "included": [{"type": "territoryAvailabilities", "id": i, "attributes": {"available": True}, "relationships": {"territory": rel("territories", t)}} for i, t in zip(ids, territories)]})

group = None
@part("subscription group")
def _():
    global group
    found = call("GET", f"/v1/apps/{APP}/subscriptionGroups")["data"]
    group = found[0] if found else make("subscriptionGroups", {"referenceName": "Butterthumb Plus"}, app=("apps", APP))
    if not call("GET", f"/v1/subscriptionGroups/{group['id']}/subscriptionGroupLocalizations")["data"]:
        make("subscriptionGroupLocalizations", {"name": "Butterthumb Plus", "locale": "en-US"}, subscriptionGroup=("subscriptionGroups", group["id"]))

for name, product, period, price, trial in [("Yearly", "app.butterthumb.plus.yearly", "ONE_YEAR", "39.99", True), ("Monthly", "app.butterthumb.plus.monthly", "ONE_MONTH", "6.99", False)]:
    @part(f"{name} plan, ${price}")
    def _():
        found = [s for s in call("GET", f"/v1/subscriptionGroups/{group['id']}/subscriptions")["data"] if s["attributes"]["productId"] == product]
        sub = found[0] if found else make("subscriptions", {"name": f"Plus {name}", "productId": product, "subscriptionPeriod": period, "familySharable": False, "groupLevel": 1, "reviewNote": REVIEW_NOTE}, group=("subscriptionGroups", group["id"]))
        me = ("subscriptions", sub["id"])
        if not call("GET", f"/v1/subscriptions/{sub['id']}/subscriptionLocalizations")["data"]:
            make("subscriptionLocalizations", {"name": name, "description": "Every recipe keeps improving.", "locale": "en-US"}, subscription=me)
        try:
            call("POST", "/v1/subscriptionAvailabilities", {"data": {"type": "subscriptionAvailabilities", "attributes": {"availableInNewTerritories": True}, "relationships": {
                "subscription": rel(*me), "availableTerritories": {"data": [{"type": "territories", "id": t} for t in territories]}}}})
        except RuntimeError as e: say(f"     availability: {e}")
        have = call("GET", f"/v1/subscriptions/{sub['id']}/prices?limit=200")["data"]
        if len(have) < 100:
            url, us = f"/v1/subscriptions/{sub['id']}/pricePoints?filter[territory]=USA&limit=200", None
            while url and not us:
                page = call("GET", url)
                us = next((p for p in page["data"] if p["attributes"]["customerPrice"] == price), None)
                url = page.get("links", {}).get("next")
            points = [us] + call("GET", f"/v1/subscriptionPricePoints/{us['id']}/equalizations?limit=200")["data"]
            missed = 0
            for p in points:
                try: make("subscriptionPrices", None, subscription=me, subscriptionPricePoint=("subscriptionPricePoints", p["id"]))
                except RuntimeError: missed += 1
            say(f"     {len(points) - missed} of {len(points)} country prices set")
        if trial:
            done, missed = 0, ""
            for t in territories:
                try: make("subscriptionIntroductoryOffers", {"duration": "TWO_WEEKS", "offerMode": "FREE_TRIAL", "numberOfPeriods": 1}, subscription=me, territory=("territories", t)); done += 1
                except RuntimeError as e: missed = str(e)
            say(f"     free trial set in {done} countries. {missed if done == 0 else ''}")
        try: upload("subscriptionAppStoreReviewScreenshots", f"{SHOTDIR}/28-plus.png", subscription=me)
        except Exception as e: say(f"     review picture: {e}")
