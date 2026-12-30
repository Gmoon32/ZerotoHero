"""Real keyboard-driven snake play, with only random food placement made repeatable."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE=os.environ.get('ZTH_UI_TEST_URL','http://127.0.0.1:5173')
OUT=Path('tmp/mini-games');OUT.mkdir(parents=True,exist_ok=True)
checks=[];errors=[]
with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',headless=True)
    context=browser.new_context(viewport={'width':1440,'height':1050})
    page=context.new_page();page.on('pageerror',lambda error:errors.append(str(error)))
    def seed_apples():
        # Set randomness after React initializes: start, then four green pickups.
        # Normal movement, rendering, grading and events are not replaced.
        page.evaluate('''() => {
          const sequence=[196.2/380,196.2/379,196.2/378,196.2/377,196.2/376];
          let call=0; const random=Math.random;
          Math.random=()=>call<sequence.length ? sequence[call++] : random();
        }''')
    page.goto(BASE+'/#/set/7654321/match')
    expect(page.locator('.game-choice')).to_have_count(2)
    expect(page.get_by_role('link',name='Mini game',exact=True)).to_have_class('study-mode active')
    page.screenshot(path=str(OUT/'hub-desktop.png'),full_page=True,animations='disabled')
    checks.append('Mini game navigation and two-game chooser')
    page.locator('.game-choice').first.click()
    page.get_by_role('button',name='Bắt đầu ghép',exact=False).click()
    expect(page.locator('.match-tile')).to_have_count(12)
    page.get_by_role('button',name='Chọn mini game',exact=False).click()
    expect(page.locator('.game-choice')).to_have_count(2)
    checks.append('choose match and return to hub')
    # Reload at snake route so deterministic food sequence starts afresh.
    page.goto(BASE+'/#/set/7654321/match?game=snake');page.reload()
    page.get_by_role('button',name='Bắt đầu săn từ',exact=False).wait_for()
    page.screenshot(path=str(OUT/'snake-intro-desktop.png'),full_page=True,animations='disabled')
    seed_apples()
    page.get_by_role('button',name='Bắt đầu săn từ',exact=False).click()
    page.get_by_label('Nhập thuật ngữ tương ứng',exact=True).wait_for(timeout=5000)
    expect(page.get_by_label('Điểm hiện tại',exact=True)).to_have_text('40')
    assert page.locator('#gold-answer').evaluate('(e)=>e===document.activeElement')
    page.wait_for_timeout(650)
    expect(page.get_by_label('Điểm hiện tại',exact=True)).to_have_text('40')
    expect(page.get_by_role('button',name='Tạm dừng',exact=False)).to_be_disabled()
    checks.append('four greens spawn gold; eating gold pauses for vocabulary and focuses input')
    expect(page.get_by_role('button',name='Kiểm tra từ',exact=False)).to_be_disabled()
    page.screenshot(path=str(OUT/'gold-question-desktop.png'),full_page=True,animations='disabled')
    page.locator('#gold-answer').fill('definitely wrong')
    page.locator('#gold-answer').press('Enter')
    expect(page.get_by_label('Điểm hiện tại',exact=True)).to_have_text('20')
    expect(page.locator('.gold-feedback.is-wrong')).to_be_visible()
    assert page.locator('.gold-feedback strong').inner_text().strip()
    page.wait_for_timeout(450)
    expect(page.get_by_label('Điểm hiện tại',exact=True)).to_have_text('20')
    page.get_by_role('button',name='Tiếp tục chơi',exact=False).click()
    page.keyboard.press('Escape')
    expect(page.get_by_role('heading',name='Nghỉ một nhịp.')).to_be_visible()
    checks.append('wrong answer subtracts 20 once, reveals term and requires explicit resume')
    # Second fresh run: retrieve the answer from the actual demo set, not a hardcoded answer.
    page.reload();page.get_by_role('button',name='Bắt đầu săn từ',exact=False).wait_for()
    seed_apples();page.get_by_role('button',name='Bắt đầu săn từ',exact=False).click()
    page.locator('#gold-answer').wait_for(timeout=5000)
    definition=page.locator('.gold-definition').inner_text()
    cards=page.evaluate("window.quizletApi ? window.quizletApi.getSet('7654321') : null")
    if cards:
        word=next(c['term'] for c in cards['cards'] if c['definition']==definition)
    else:
        # Standalone api is module-local; inspect the library's set view in a second page.
        lookup=context.new_page();lookup.goto(BASE+'/#/set/7654321')
        lookup.locator('.term-row').first.wait_for()
        word=lookup.locator('.term-row').filter(has_text=definition).locator('h3').first.inner_text()
        lookup.close()
    page.locator('#gold-answer').fill('  '+word.upper()+'  ')
    page.get_by_role('button',name='Kiểm tra từ',exact=False).click()
    expect(page.get_by_label('Điểm hiện tại',exact=True)).to_have_text('90')
    expect(page.locator('.gold-feedback.is-correct')).to_be_visible()
    page.screenshot(path=str(OUT/'gold-correct-desktop.png'),full_page=True,animations='disabled')
    page.set_viewport_size({'width':375,'height':812})
    page.evaluate('document.documentElement.style.fontSize="20px"')
    page.screenshot(path=str(OUT/'gold-correct-mobile.png'),full_page=True,animations='disabled')
    assert page.locator('.gold-feedback button').evaluate('(e)=>e.getBoundingClientRect().bottom<=e.closest(".snake-screen").getBoundingClientRect().bottom'), 'Clipped gold continue button'
    page.set_viewport_size({'width':1440,'height':1050})
    page.evaluate('document.documentElement.style.fontSize="16px"')
    checks.append('correct case-insensitive vocabulary answer awards 50 and best score persists')
    page.get_by_role('button',name='Tiếp tục chơi',exact=False).click()
    page.wait_for_timeout(100)
    page.keyboard.press('Escape')
    expect(page.get_by_role('heading',name='Nghỉ một nhịp.')).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.locator('.snake-screen')).to_have_count(0)
    page.get_by_role('button',name='Tạm dừng',exact=False).click()
    checks.append('Escape and pause button control active gameplay')
    for width,height,root in [(1440,1050,16),(768,1024,16),(375,812,16),(375,812,20),(812,375,16)]:
        page.set_viewport_size({'width':width,'height':height})
        page.evaluate('(size)=>document.documentElement.style.fontSize=size+"px"',root)
        for game in ['', '?game=snake']:
            page.goto(BASE+'/#/set/7654321/match'+game)
            page.locator('.game-hub' if not game else '.snake-game').wait_for()
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,height,root,game)
            if game:
                assert page.locator('.snake-intro button').evaluate('(e)=>e.getBoundingClientRect().bottom<=e.closest(".snake-screen").getBoundingClientRect().bottom'), (width,root,'clipped start button')
        page.screenshot(path=str(OUT/f'snake-{width}-{height}-{root}.png'),full_page=True,animations='disabled')
    checks.append('hub and snake fit desktop, tablet, phone, enlarged text and landscape')
    assert page.locator('.snake-dpad').is_visible()
    page.emulate_media(reduced_motion='reduce')
    page.get_by_role('button',name='Bắt đầu săn từ',exact=False).click()
    page.keyboard.press('Escape')
    expect(page.get_by_role('heading',name='Nghỉ một nhịp.')).to_be_visible()
    checks.append('touch controls present and reduced-motion gameplay remains functional')
    page.reload()
    page.get_by_role('button',name='Bắt đầu săn từ',exact=False).wait_for()
    expect(page.locator('.snake-hud > div').nth(1).locator('strong')).to_have_text('90')
    page.get_by_role('button',name='Bắt đầu săn từ',exact=False).click()
    page.keyboard.press('ArrowUp')
    expect(page.get_by_role('button',name='Chơi lại',exact=False)).to_be_visible(timeout=5000)
    page.get_by_role('button',name='Chơi lại',exact=False).click()
    expect(page.get_by_label('Điểm hiện tại',exact=True)).to_have_text('0')
    page.evaluate('window.dispatchEvent(new Event("blur"))')
    expect(page.get_by_role('heading',name='Nghỉ một nhịp.')).to_be_visible()
    checks.append('wall collision, replay, persisted per-set record and focus-loss auto pause')
    assert not errors,errors
    (OUT/'report.json').write_text(json.dumps({'checks':checks,'errors':errors},indent=2),encoding='utf-8')
    print(json.dumps({'count':len(checks),'checks':checks,'errors':errors}))
    browser.close()
