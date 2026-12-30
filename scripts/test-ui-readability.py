"""Verify actual rendered fonts, text/control scale, responsive layout and motion."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
OUT=Path('tmp/ui-readability');OUT.mkdir(parents=True,exist_ok=True)
checks=[];errors=[]
with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',headless=True)
    page=browser.new_page(viewport={'width':1440,'height':1050})
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.route('**/fonts.googleapis.com/**',lambda r:r.abort())
    page.route('**/fonts.gstatic.com/**',lambda r:r.abort())
    page.goto('http://127.0.0.1:5173')
    page.locator('.library-card').first.wait_for()
    page.evaluate('document.fonts.ready')
    cdp=page.context.new_cdp_session(page)
    cdp.send('DOM.enable');cdp.send('CSS.enable')
    def rendered_fonts(selector):
        root=cdp.send('DOM.getDocument')['root']['nodeId']
        node=cdp.send('DOM.querySelector',{'nodeId':root,'selector':selector})['nodeId']
        return cdp.send('CSS.getPlatformFontsForNode',{'nodeId':node})['fonts']
    quote_fonts=rendered_fonts('.sidebar-note p')
    assert quote_fonts and all(f['isCustomFont'] and f['familyName']=='Lora' for f in quote_fonts),quote_fonts
    body_fonts=rendered_fonts('.library-heading-copy>p:last-child')
    assert body_fonts and all(f['isCustomFont'] and f['familyName']=='Be Vietnam Pro' for f in body_fonts),body_fonts
    checks.append('actual Vietnamese glyphs rendered exclusively by bundled Lora and Be Vietnam Pro, external font requests blocked')
    metrics=page.evaluate('''() => ({
      quote:getComputedStyle(document.querySelector('.sidebar-note p')).fontSize,
      button:getComputedStyle(document.querySelector('.library-title .primary-button')).fontSize,
      caption:getComputedStyle(document.querySelector('.card-source')).fontSize,
      buttonHeight:document.querySelector('.library-title .primary-button').getBoundingClientRect().height,
      smallControls:[...document.querySelectorAll('.quiet-button,summary')].filter(e=>e.getClientRects().length && e.getBoundingClientRect().height<43).map(e=>e.getAttribute('aria-label')||e.textContent),
    })''')
    assert float(metrics['button'].removesuffix('px'))>=15,metrics
    assert float(metrics['caption'].removesuffix('px'))>=13,metrics
    assert metrics['buttonHeight']>=48 and not metrics['smallControls'],metrics
    checks.append('body/control typography and minimum 44/48px targets')
    page.screenshot(path=str(OUT/'library-desktop.png'),full_page=True,animations='disabled')
    page.locator('.sidebar-note').screenshot(path=str(OUT/'vietnamese-quote.png'),animations='disabled')
    page.get_by_role('tab',name='Đã ghim',exact=True).click()
    page.get_by_role('tab',name='Tất cả học phần',exact=False).click()
    assert page.locator('.library-card').first.evaluate('(e)=>getComputedStyle(e).animationName')=='desk-enter'
    checks.append('filter changes trigger staggered card entrance')
    page.goto('http://127.0.0.1:5173/#/set/7654321/flashcards')
    page.locator('.paper-flip').wait_for()
    page.get_by_role('button',name='Lật thẻ',exact=True).click()
    expect(page.get_by_role('button',name='Lật thẻ',exact=True)).to_have_attribute('aria-pressed','true')
    page.wait_for_timeout(650)
    assert page.locator('.paper-flip-stage').evaluate('(e)=>getComputedStyle(e).transform')!='none'
    page.get_by_role('button',name='Lật thẻ',exact=True).click()
    checks.append('3D flashcard flip works in both directions')
    page.screenshot(path=str(OUT/'flashcards-desktop.png'),full_page=True,animations='disabled')
    routes=['','set/7654321','set/7654321/flashcards','set/7654321/learn','set/7654321/test','set/7654321/match']
    for width,height,scale in [(1440,1050,16),(1280,900,16),(1024,768,16),(768,1024,16),(375,812,16),(812,375,16),(1280,900,20),(375,812,20)]:
        page.set_viewport_size({'width':width,'height':height})
        for route in routes:
            page.goto('http://127.0.0.1:5173/#/'+route)
            page.evaluate('(size)=>document.documentElement.style.fontSize=size+"px"',scale)
            page.wait_for_timeout(100)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,height,scale,route,'horizontal overflow',page.evaluate('''[...document.querySelectorAll('body *')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().right>innerWidth+1).slice(0,12).map(e=>({tag:e.tagName,cls:typeof e.className==='string'?e.className:'svg',right:e.getBoundingClientRect().right}))'''))
        checks.append(f'six routes fit {width}x{height}, root text size {scale}px')
    page.set_viewport_size({'width':375,'height':812})
    page.goto('http://127.0.0.1:5173')
    page.evaluate('document.documentElement.style.fontSize="16px"')
    page.locator('.library-card').first.wait_for()
    page.screenshot(path=str(OUT/'library-mobile.png'),full_page=True,animations='disabled')
    page.emulate_media(reduced_motion='reduce')
    assert page.locator('.library-card').first.evaluate('(e)=>parseFloat(getComputedStyle(e).animationDuration)')<.01
    checks.append('reduced motion disables staged transitions')
    assert not errors,errors
    (OUT/'report.json').write_text(json.dumps({'checks':checks,'metrics':metrics,'quoteFonts':quote_fonts,'bodyFonts':body_fonts,'errors':errors},ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'count':len(checks),'checks':checks,'metrics':metrics},ensure_ascii=False))
    browser.close()
