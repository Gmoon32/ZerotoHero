"""Pointer/geometry regressions on the demo UI; never uses the user's store."""
import json
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

URL = os.environ.get('ZTH_UI_TEST_URL', 'http://127.0.0.1:5173')
OUT = Path('tmp/hover-motion')
OUT.mkdir(parents=True, exist_ok=True)
results = []

with sync_playwright() as p:
    browser = p.chromium.launch(channel='msedge', headless=True)
    page = browser.new_page(viewport={'width': 1440, 'height': 1000})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URL)
    page.locator('.library-card').first.wait_for()
    page.evaluate('document.fonts.ready')
    page.wait_for_timeout(1000)

    def sample(selector):
        return page.locator(selector).first.evaluate('''async el => {
          const frames=[];
          for(let i=0;i<24;i++) {
            await new Promise(requestAnimationFrame);
            const r=el.getBoundingClientRect(),s=getComputedStyle(el);
            frames.push({x:r.x,y:r.y,w:r.width,h:r.height,color:s.backgroundColor,
              image:s.backgroundImage,padding:s.paddingLeft});
          }
          return frames;
        }''')

    def hover_geometry(selector, name):
        target = page.locator(selector).first
        target.scroll_into_view_if_needed()
        page.mouse.move(1, 1)
        page.wait_for_timeout(450)
        base = target.bounding_box()
        page.mouse.move(base['x'] + base['width']/2, base['y'] + base['height']/2)
        frames = sample(selector)
        page.mouse.move(base['x'] + base['width']/2, base['y'] + base['height'] - 1)
        frames += sample(selector)
        delta = max(abs(f[k] - base[b]) for f in frames
                    for k, b in [('x','x'),('y','y'),('w','width'),('h','height')])
        results.append({'check': name, 'pass': delta < .25, 'maxGeometryDelta': delta})
        return frames

    hover_geometry('.library-card', 'card edge hover keeps target stationary')
    primary = page.locator('.library-heading-action .primary-button')
    page.mouse.move(1, 1)
    page.wait_for_timeout(450)
    before = sample('.library-heading-action .primary-button')[-1]
    primary.hover()
    entered = sample('.library-heading-action .primary-button')
    page.mouse.move(1, 1)
    left = sample('.library-heading-action .primary-button')
    results.append({'check': 'primary keeps gradient layer and interpolates color both ways',
                    'pass': all(f['image'] == before['image'] for f in entered + left)
                    and len({f['color'] for f in entered}) > 2
                    and len({f['color'] for f in left}) > 2})
    box = primary.bounding_box()
    for _ in range(8):
        page.mouse.move(box['x'] + box['width']/2, box['y'] + box['height']/2)
        page.mouse.move(1, 1)
    settled = sample('.library-heading-action .primary-button')[-1]
    results.append({'check': 'rapid pointer reentry settles back to idle color',
                    'pass': settled['color'] == before['color']})
    primary.evaluate('el => el.disabled = true')
    page.mouse.move(1, 1)
    page.wait_for_timeout(450)
    disabled = sample('.library-heading-action .primary-button')[-1]
    primary.hover(force=True)
    hovered_disabled = sample('.library-heading-action .primary-button')[-1]
    results.append({'check': 'disabled primary has no hover feedback',
                    'pass': disabled['color'] == hovered_disabled['color']})
    primary.evaluate('el => el.disabled = false')
    quiet = page.locator('.pin-button').first
    page.mouse.move(1, 1)
    page.wait_for_timeout(400)
    quiet.hover()
    quiet_frames = sample('.pin-button')
    results.append({'check': 'quiet buttons interpolate hover color',
                    'pass': len({f['color'] for f in quiet_frames}) > 2})
    hover_geometry('.card-menu summary', 'menu target stays stationary')
    page.locator('.card-menu summary').first.click()
    page.locator('.card-menu button').first.hover()
    page.screenshot(path=str(OUT/'library-menu.png'), full_page=True)
    page.locator('.card-menu summary').first.click()
    page.locator('.card-main').first.click()
    page.locator('.mode-choice').first.wait_for()
    frames = hover_geometry('.mode-choice', 'study choice target stays stationary')
    results.append({'check': 'study choice does not animate padding or reflow text',
                    'pass': all(f['padding'] == '0px' for f in frames)})
    page.locator('.mode-choice').last.click()
    page.locator('.game-choice').first.wait_for()
    page.wait_for_timeout(800)
    hover_geometry('.game-choice', 'game choice edge hover stays stationary')
    page.emulate_media(reduced_motion='reduce')
    results.append({'check': 'reduced motion disables control transitions',
                    'pass': page.locator('.game-choice').first.evaluate(
                        "el => getComputedStyle(el).transitionDuration.split(',').every(t=>parseFloat(t)<=0.001)")})
    results.append({'check': 'no JavaScript errors', 'pass': not errors, 'errors': errors})
    browser.close()

report = {'checks': results, 'passed': sum(r['pass'] for r in results), 'total': len(results)}
(OUT/'report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps(report))
if '--audit' not in sys.argv:
    assert all(r['pass'] for r in results), report
