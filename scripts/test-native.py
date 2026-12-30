"""Exercise the real C++ host through WebView2 CDP using an isolated fixture/profile."""
import ctypes
from ctypes import wintypes
import json
import os
import re
import shutil
import sys
from pathlib import Path
import socket
import subprocess
import tempfile
import time
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'tmp/native-tests'
OUT.mkdir(parents=True,exist_ok=True)
stage_name=os.environ.get('ZTH_WEBVIEW2_STAGE') or 'dist'
assert stage_name=='dist' or re.fullmatch(r'\.staging[\\/][a-zA-Z0-9_-]+',stage_name), 'Invalid project-local stage path'
EXE=ROOT/'apps/webview2'/stage_name/'ZerotoHero.exe'
assert EXE.exists(), 'Build the C++ host first'

def close_window(proc):
    user32=ctypes.windll.user32
    user32.GetWindowThreadProcessId.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.DWORD)]
    user32.PostMessageW.argtypes=[wintypes.HWND,wintypes.UINT,wintypes.WPARAM,wintypes.LPARAM]
    callback_type=ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
    def callback(hwnd,_):
        pid=wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
        if pid.value==proc.pid:
            user32.PostMessageW(hwnd,0x0010,0,0)
        return True
    user32.EnumWindows(callback_type(callback),0)
    try:proc.wait(timeout=10)
    except subprocess.TimeoutExpired:proc.kill();proc.wait()

with tempfile.TemporaryDirectory(prefix='zth-native-',ignore_cleanup_errors=True) as temp:
    fixture=Path(temp)
    missing_match='--missing-match-chunk' in sys.argv
    if missing_match:
        # Damage only a disposable copy, never the user's installation/resources.
        isolated=fixture/'app'
        shutil.copytree(EXE.parent,isolated)
        EXE=isolated/EXE.name
        match_chunk=next((isolated/'ui/assets').glob('Match-*.js'))
        disabled_chunk=match_chunk.with_suffix('.disabled')
        match_chunk.rename(disabled_chunk)
    data=[{'id':'10001','title':'Native Mocha fixture','sourceUrl':'https://quizlet.com/10001/', 'origin':'manual','cards':[{'term':'tea','definition':'trà'},{'term':'milk','definition':'sữa'}],'fetchedAt':'2026-11-12T00:00:00Z'}]
    (fixture/'sets.json').write_text(json.dumps(data),encoding='utf-8')
    # Prevent real-session probing and automatic preview by using an isolated APPDATA.
    env={**os.environ,'ZTH_STORE_DIR':str(fixture),'ZTH_WEBVIEW_PROFILE':str(fixture/'webview'),'APPDATA':str(fixture/'appdata')}
    with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    env['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS']=f'--remote-debugging-port={port} --remote-debugging-address=127.0.0.1'
    startup=subprocess.STARTUPINFO()
    startup.dwFlags|=subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow=1 # A visible surface is required for WebView2 screenshot capture.
    started=time.perf_counter()
    proc=subprocess.Popen([str(EXE)],env=env,startupinfo=startup)
    try:
        with sync_playwright() as p:
            deadline=time.monotonic()+30
            browser=None
            while time.monotonic()<deadline:
                if proc.poll() is not None:raise RuntimeError(f'Native host exited: {proc.returncode}')
                try:browser=p.chromium.connect_over_cdp(f'http://127.0.0.1:{port}',timeout=1000);break
                except Exception:time.sleep(.2)
            assert browser, 'WebView2 CDP did not become available'
            context=browser.contexts[0]
            page=context.pages[0]
            page.wait_for_url('https://app.zerotohero.local/**')
            errors=[]
            retired_rpc_errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('console',lambda message:retired_rpc_errors.append(message.text) if message.type=='error' and ('Unsupported method' in message.text or 'Failed to fetch app version' in message.text) else None)
            page.locator('.library-card').first.wait_for()
            ready_ms=round((time.perf_counter()-started)*1000)
            expect(page.locator('.card-main h2')).to_have_text('Native Mocha fixture')
            assert page.evaluate('!!window.chrome.webview')
            listed=page.evaluate('window.quizletApi.listSets()')
            assert listed[0]['cardCount']==2
            page.evaluate("window.quizletApi.updateCardStarred('10001',1,true)")
            stored=page.evaluate("window.quizletApi.getSet('10001')")
            assert stored['cards'][1]['starred'] is True
            page.evaluate("window.quizletApi.updateSetTitle('10001','Native renamed')")
            page.reload()
            expect(page.locator('.card-main h2')).to_have_text('Native renamed')
            page.evaluate('document.fonts.ready')
            profile=page.locator('.workspace-sidebar .profile-trigger')
            profile.click()
            assert page.get_by_role('menuitem',name='Đồng bộ Quizlet',exact=True).count()==0
            page.get_by_role('menuitem',name='Chỉnh sửa hồ sơ',exact=True).click()
            editor=page.get_by_role('dialog',name='Chỉnh sửa hồ sơ',exact=True)
            editor.get_by_label('Tên hiển thị').fill('Native Learner')
            editor.locator('input[type=file]').dispatch_event('cancel', {'bubbles': True})
            expect(editor).to_be_visible()
            expect(editor.get_by_label('Tên hiển thị')).to_have_value('Native Learner')
            editor.get_by_role('switch',name='Tự động đồng bộ').uncheck()
            editor.get_by_role('button',name='Lưu thay đổi').click()
            expect(profile).to_have_attribute('aria-label','Tài khoản: Native Learner')
            page.reload()
            expect(page.locator('.library-card')).to_have_count(1)
            expect(profile).to_have_attribute('aria-label','Tài khoản: Native Learner')
            persisted=json.loads((fixture/'preferences.json').read_text(encoding='utf-8'))
            assert persisted['displayName']=='Native Learner' and persisted['autoSync']==False
            profile.click();page.get_by_role('menuitem',name='Chỉnh sửa hồ sơ',exact=True).click()
            expect(editor.get_by_label('Tên hiển thị')).to_have_value('Native Learner')
            page.screenshot(path=str(OUT/'native-edit-profile.png'),full_page=True,animations='disabled')
            page.keyboard.press('Escape');expect(editor).not_to_be_visible();expect(profile).to_be_focused()
            cdp=context.new_cdp_session(page)
            cdp.send('DOM.enable');cdp.send('CSS.enable')
            root=cdp.send('DOM.getDocument')['root']['nodeId']
            quote_node=cdp.send('DOM.querySelector',{'nodeId':root,'selector':'.sidebar-note p'})['nodeId']
            quote_fonts=cdp.send('CSS.getPlatformFontsForNode',{'nodeId':quote_node})['fonts']
            assert quote_fonts and all(f['isCustomFont'] and f['familyName']=='Lora' for f in quote_fonts),quote_fonts
            metrics=page.evaluate('''() => ({bodyFont:getComputedStyle(document.body).fontFamily,buttonFont:getComputedStyle(document.querySelector('.library-title .primary-button')).fontSize,buttonHeight:document.querySelector('.library-title .primary-button').getBoundingClientRect().height,quoteFont:getComputedStyle(document.querySelector('.sidebar-note p')).fontSize})''')
            assert 'Be Vietnam Pro' in metrics['bodyFont'] and metrics['buttonHeight']>=48
            page.screenshot(path=str(OUT/'native-library.png'),full_page=True,animations='disabled')
            page.locator('.sidebar-note').screenshot(path=str(OUT/'native-vietnamese-quote.png'),animations='disabled')
            page.locator('.card-main').click()
            expect(page.locator('.term-row .term-ipa')).to_have_text(['/ti/', '/mɪlk/'])
            expect(page.locator('.term-row .term-pos')).to_have_text(['N', 'N'])
            # Check the packaged host exposes writeText, then capture writes in the fixture.
            assert page.evaluate("typeof navigator.clipboard?.writeText === 'function'")
            page.evaluate("() => { navigator.clipboard.writeText = async text => { window.copiedText = text } }")
            for option, expected in [('Chỉ tiếng Anh', 'tea\nmilk'), ('Tiếng Anh và bản dịch', 'tea\ttrà\nmilk\tsữa')]:
                page.get_by_role('button', name='Sao chép tất cả', exact=True).click()
                page.get_by_role('button', name=option, exact=True).click()
                expect(page.get_by_role('dialog', name='Sao chép từ vựng')).not_to_be_visible()
                assert page.evaluate('window.copiedText') == expected
            page.evaluate("delete navigator.clipboard.writeText")
            page.goto('https://app.zerotohero.local/index.html#/set/10001/flashcards')
            page.locator('.flash-current').wait_for()
            page.wait_for_timeout(300)
            page.get_by_role('button',name='Lật thẻ',exact=True).click()
            page.wait_for_function("document.querySelector('.flash-current .paper-flip-stage').getAnimations().some(a=>a.transitionProperty==='transform')")
            physical_flip=page.evaluate('''()=>{
              const rotor=document.querySelector('.flash-current .paper-flip-stage'),a=rotor.getAnimations().find(a=>a.transitionProperty==='transform');a.pause();a.currentTime=a.effect.getTiming().duration*.55;
              const face=rotor.querySelector('.paper-back');
              return {faceWidth:face.getBoundingClientRect().width,sceneWidth:rotor.parentElement.getBoundingClientRect().width,background:getComputedStyle(face).backgroundImage,preserve:getComputedStyle(rotor).transformStyle};
            }''')
            assert physical_flip['faceWidth']<physical_flip['sceneWidth']*.95 and physical_flip['background']!='none' and physical_flip['preserve']=='preserve-3d',physical_flip
            page.locator('.flash-deck').screenshot(path=str(OUT/'native-card-mid-flip.png'),animations='allow')
            page.evaluate("document.querySelector('.flash-current .paper-flip-stage').getAnimations()[0].finish()")
            page.get_by_role('button',name='Đã nhớ',exact=True).click()
            expect(page.locator('.flash-current .paper-flip')).to_have_attribute('aria-pressed','false')
            assert page.locator('.flash-ghost .paper-flip').get_attribute('aria-pressed')=='true'
            page.get_by_role('button',name='Hoàn tác',exact=True).click()
            expect(page.locator('.flash-ghost')).to_have_count(0)
            # Prove the build refuses to replace resources of this running host.
            before=[(EXE.parent/name).stat().st_mtime_ns for name in ['sidecar.cjs','ui/index.html']]
            guard=subprocess.run(['node','--input-type=module','-e',
                "import {assertHostClosed} from './apps/webview2/assert-host-closed.mjs'; await assertHostClosed(process.env.ZTH_TEST_APP_DIR)"],
                cwd=ROOT,env={**os.environ,'ZTH_TEST_APP_DIR':str(EXE.parent)},capture_output=True,encoding='utf-8')
            assert guard.returncode!=0 and 'ZerotoHero đang chạy' in guard.stderr,guard.stderr
            assert before==[(EXE.parent/name).stat().st_mtime_ns for name in ['sidecar.cjs','ui/index.html']]
            page.get_by_role('link',name='Mini game',exact=True).click()
            if missing_match:
                # This was an entirely empty #root before RouteErrorBoundary.
                expect(page.get_by_role('heading',name='Trang này chưa mở được.')).to_be_visible()
                page.locator('.route-error summary').click()
                expect(page.locator('.route-error pre')).to_contain_text('dynamically imported module')
                page.screenshot(path=str(OUT/'native-match-recovery.png'),full_page=True)
                page.get_by_role('link',name='Về thư viện',exact=True).click()
                expect(page.locator('.library-card')).to_have_count(1)
                page.locator('.card-main').click()
                page.locator('.mode-choice[href$="/match"]').click()
                expect(page.locator('.route-error')).to_be_visible()
                # Restore assets, then a real document reload clears rejected lazy imports.
                disabled_chunk.rename(match_chunk)
                page.get_by_role('button',name='Tải lại ứng dụng',exact=True).click()
                page.wait_for_url(lambda url:'?_reload=' in url)
                assert page.url.endswith('#/set/10001/match'),page.url
            expect(page.locator('.game-choice')).to_have_count(2)
            page.locator('.game-choice').first.click()
            page.locator('.match-illustration').wait_for()
            page.get_by_role('button',name='Bắt đầu ghép',exact=True).click()
            expect(page.locator('.match-tile')).to_have_count(4)
            def tile(word):return page.locator('.match-tile').filter(has_text=word)
            tile('tea').click();tile('milk').click()
            expect(page.locator('.match-tile.is-wrong')).to_have_count(2)
            page.wait_for_timeout(600)
            tile('tea').click();tile('trà').click()
            expect(page.locator('.match-tile.is-matched')).to_have_count(2)
            tile('milk').click();tile('sữa').click()
            expect(page.get_by_role('button',name='Chơi một vòng nữa',exact=True)).to_be_visible()
            page.get_by_role('button',name='Chơi một vòng nữa',exact=True).click()
            expect(page.locator('.match-tile.is-matched')).to_have_count(0)
            expect(page.locator('.match-tile')).to_have_count(4)
            page.screenshot(path=str(OUT/'native-match-board.png'),full_page=True)
            page.get_by_role('button',name='Chọn mini game',exact=False).click()
            page.locator('.snake-choice').click()
            expect(page.get_by_role('button',name='Bắt đầu săn từ',exact=False)).to_be_visible()
            page.screenshot(path=str(OUT/'native-snake-intro.png'),full_page=True)
            page.evaluate('''() => {
              const sequence=[196.2/380,196.2/379,196.2/378,196.2/377,196.2/376];
              let i=0;const random=Math.random;Math.random=()=>i<sequence.length ? sequence[i++] : random();
            }''')
            page.get_by_role('button',name='Bắt đầu săn từ',exact=False).click()
            page.locator('#gold-answer').wait_for(timeout=5000)
            expect(page.get_by_label('Điểm hiện tại',exact=True)).to_have_text('40')
            meaning=page.locator('.gold-definition').inner_text()
            word=next(card['term'] for card in stored['cards'] if card['definition']==meaning)
            page.locator('#gold-answer').fill(word.upper())
            page.locator('#gold-answer').press('Enter')
            expect(page.get_by_label('Điểm hiện tại',exact=True)).to_have_text('90')
            page.screenshot(path=str(OUT/'native-gold-correct.png'),full_page=True)
            page.get_by_role('button',name='Tiếp tục chơi',exact=False).click()
            page.keyboard.press('Escape')
            expect(page.get_by_role('heading',name='Nghỉ một nhịp.')).to_be_visible()
            # No bridge delivery from external documents; navigation is canceled by the host.
            blocked=page.evaluate("new Promise(resolve=>{const old=location.href;location.href='https://example.com/';setTimeout(()=>resolve(location.href===old),400)})")
            assert blocked
            assert not errors,errors
            assert not retired_rpc_errors,retired_rpc_errors
            report={'realNativeHost':True,'readyIncludingCDPms':ready_ms,'fixtureStore':True,'origin':page.url,'checks':['native window startup','WebView2 local asset mapping','private pipe listSets','star write/read','rename persisted after reload','external navigation blocked','no page errors','Vietnamese glyphs rendered by local Lora font','local Be Vietnam Pro typography and 48px button target','whole painted card rotates in native WebView2','next card resets face while outgoing card preserves back','undo cancels departure'],'physicalFlip':physical_flip,'typography':metrics,'quoteFonts':quote_fonts,'errors':errors}
            report['checks']+=['running native host blocks resource replacement','open Match from study navigation','two-pair native Match: mismatch, completion and replay']
            report['checks']+=['mini game hub has two choices','native snake start and pause']
            report['checks']+=['native four green apples, gold vocabulary grading and 50-point reward']
            report['checks']+=['native profile dialog save/read across reload, settings persistence and Escape focus']
            report['checks']+=['packaged offline IPA for English terms']
            report['checks']+=['packaged offline word classes beside English terms']
            report['checks']+=['WebView2 clipboard available and both copy formats exclude generated IPA']
            report['checks']+=['avatar picker cancel preserves editor and unsaved draft']
            if missing_match:report['checks']+=['missing lazy chunk shows recovery instead of blank window','return to library after route failure','restore assets and reload successfully on same Match route']
            (OUT/('recovery-report.json' if missing_match else 'report.json')).write_text(json.dumps(report,indent=2),encoding='utf-8')
            print(json.dumps(report))
            browser.close()
    finally:close_window(proc)
