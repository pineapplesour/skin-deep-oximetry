"""End-to-end smoke test + screenshots of every screen (desktop 1440, mobile 390).

usage: python e2e/smoke.py BASE_URL OUT_DIR
Fails on console errors, on missing readings, or if dragging the pulsating band does not change the sign of the error.
"""
import sys, os, re
from playwright.sync_api import sync_playwright

BASE, OUT = sys.argv[1].rstrip("/") + "/", sys.argv[2]
os.makedirs(OUT, exist_ok=True)
errors, checks = [], []


def shot(pg, path, full):
    """full-page captures stitch fixed elements at the first viewport; hide the bottom bar for those (it is visible while scrolling)"""
    if full: pg.evaluate("document.querySelector('.bar').style.visibility='hidden'")
    pg.screenshot(path=path, full_page=full)
    if full: pg.evaluate("document.querySelector('.bar').style.visibility=''")
with sync_playwright() as p:
    exe = os.path.expanduser("~/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome")
    b = p.chromium.launch(executable_path=exe if os.path.exists(exe) else None)
    for name, vp, mobile in [("desktop", {"width": 1440, "height": 900}, False), ("mobile", {"width": 390, "height": 844}, True)]:
        pg = b.new_page(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
        pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(BASE); pg.wait_for_function("document.getElementById('status').textContent.startsWith('Loaded')", timeout=60000)
        pg.screenshot(path=f"{OUT}/{name}-0-problem.png")
        pg.click("#next"); pg.wait_for_timeout(300)
        pg.click("#fire"); pg.wait_for_function("document.getElementById('status').textContent.startsWith('Ran 300')", timeout=60000)
        shot(pg, f"{OUT}/{name}-1-photons.png", mobile)
        pg.click("#next"); pg.wait_for_timeout(300)
        err_shallow = pg.text_content("#err")
        shot(pg, f"{OUT}/{name}-2-try.png", mobile)
        # drag the pulsating band to the bottom
        box = pg.locator("#artery").bounding_box(); tb = pg.locator("#tissue").bounding_box()
        pg.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2); pg.mouse.down()
        pg.mouse.move(box["x"] + box["width"] / 2, tb["y"] + tb["height"] - 8, steps=8); pg.mouse.up(); pg.wait_for_timeout(400)
        err_deep = pg.text_content("#err")
        checks.append((name, err_shallow, err_deep))
        if not ("high" in err_shallow and "low" in err_deep): errors.append(f"{name}: drag did not flip the sign: {err_shallow} -> {err_deep}")
        shot(pg, f"{OUT}/{name}-2b-try-deep.png", mobile)
        pg.click("#next"); pg.wait_for_timeout(500)
        shot(pg, f"{OUT}/{name}-3-depth.png", mobile)
        pg.click("#next"); pg.wait_for_timeout(300)
        shot(pg, f"{OUT}/{name}-4-fix.png", mobile)
        pg.click("#fixMode button[data-v=mixed]"); pg.wait_for_timeout(200)
        shot(pg, f"{OUT}/{name}-4b-fix-mixed.png", mobile)
        pg.click("#next"); pg.wait_for_timeout(300)
        shot(pg, f"{OUT}/{name}-5-method.png", True)
        sw = pg.evaluate("document.documentElement.scrollWidth"); 
        if sw > vp["width"] + 1: errors.append(f"{name}: horizontal overflow {sw}px")
        pg.close()
    b.close()
print("checks:", checks)
if errors: print("ERRORS:", *errors, sep="\n- "); sys.exit(1)
print("OK")
