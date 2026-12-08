"""Hero image fallback checks. Run: python3 scripts/qa-hero-browser.py (dev server on :8080)."""
import asyncio, sys
from playwright.async_api import async_playwright, expect
BASE = "http://localhost:8080/hotels/"
ok = fail = 0
def check(name, cond):
    global ok, fail
    ok, fail = (ok + 1, fail) if cond else (ok, fail + 1)
    print(("  ok   " if cond else "  FAIL ") + name)
async def hero_state(pg):
    hero = pg.get_by_test_id("hotel-hero")
    await expect(hero.locator("h1")).to_be_visible()
    return hero
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={"width": 1280, "height": 1800})
        await pg.route("**/*", lambda r: r.abort() if r.request.resource_type == "image" and "avraimperial" in r.request.url else r.continue_())
        await pg.goto(BASE + "ammos-hotel"); hero = await hero_state(pg)
        await expect(hero).to_have_attribute("data-hero", "image")
        full = (await hero.bounding_box())["height"]
        check("working hero image shows as before", await hero.locator("img").count() == 1)
        await pg.goto(BASE + "avra-imperial-hotel"); hero = await hero_state(pg)
        await expect(hero).to_have_attribute("data-hero", "fallback")
        check("broken hero URL removes <img> from DOM", await hero.locator("img").count() == 0)
        txt = await hero.inner_text()
        check("broken hero shows no image icon or alt text", "Pool at" not in txt and await hero.locator("img").count() == 0)
        h = (await hero.bounding_box())["height"]
        check(f"imageless hero is compact ({round(h)} vs {round(full)})", 0.6 * full <= h <= 0.8 * full)
        await pg.get_by_role("link", name="← Rankings").click()
        await pg.locator("a[href='/hotels/ammos-hotel']").first.click()
        hero = await hero_state(pg)
        await expect(hero).to_have_attribute("data-hero", "image")
        check("image error resets when the hotel changes", await hero.locator("img").count() == 1)
        await b.close()
    print(f"\n{ok} passed, {fail} failed"); sys.exit(1 if fail else 0)
asyncio.run(main())
