"""Playwright regression against local Vite; uses only the standalone demo store."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('ZTH_UI_TEST_URL', 'http://127.0.0.1:5173')
OUT = Path('tmp/mocha-tests')
OUT.mkdir(parents=True, exist_ok=True)
checks = []
errors = []
def check(name, fn):
    fn()
    checks.append(name)

with sync_playwright() as p:
    browser = p.chromium.launch(channel='msedge', headless=True)
    ipa = browser.new_page(viewport={'width': 1920, 'height': 1000})
    ipa.on('pageerror', lambda e: errors.append(str(e)))
    ipa.add_init_script("""window.quizletApi = {
        getLoginStatus: async () => ({ loggedIn: false }),
        listSets: async () => [],
        getSet: async id => ({ id, title: 'English', origin: 'manual', cards: [
            {term: 'Education', definition: 'nền giáo dục / việc học'},
            {term: 'area of specialization', definition: 'chuyên ngành / lĩnh vực chuyên sâu'},
            {term: 'breakfast', definition: 'bữa sáng'},
            {term: 'skip breakfast', definition: 'bỏ bữa sáng'},
            {term: 'apple (n.)', definition: 'quả táo'},
            {term: 'Can’t   wait!', definition: 'rất háo hức'},
            {term: 'tiếng Việt', definition: 'Vietnamese'},
            {term: 'skip xyyzzq', definition: 'unknown word'},
            {term: 'tea /ti/', definition: 'existing IPA'},
            {term: 'learn', definition: 'học'},
            {term: 'beautiful', definition: 'đẹp'},
            {term: 'quickly', definition: 'nhanh chóng'},
            {term: 'Break the ice!', definition: 'phá tan sự ngượng ngùng'},
            {term: 'give up', definition: 'từ bỏ'},
            {term: 'book (v.)', definition: 'đặt trước'},
            {term: 'run', definition: '(n) lần chạy'},
            {term: 'to study', definition: 'học'},
            {term: 'a piece of cake', definition: 'việc dễ như ăn bánh'},
            {term: 'hit the road (idiom)', definition: 'lên đường'},
            {term: 'record (n.)', definition: 'bản ghi'},
            {term: 'record', definition: '(v.) ghi âm'},
            {term: 'live', definition: 'sống'},
            {term: '[adj] live', definition: 'trực tiếp'},
            {term: 'to record', definition: 'ghi âm'},
            {term: 'book (n./v.)', definition: 'quyển sách / đặt trước'},
            {term: 'live', definition: '[adj, adv] trực tiếp'},
            {term: 'record (v. / n.)', definition: 'ghi âm / bản ghi'},
            {term: 'record (n./music)', definition: 'ghi chú riêng'}
        ] })
    }""")
    ipa.goto(BASE+'/#/set/10001')
    expect(ipa.locator('.term-row:nth-child(-n+9) .term-ipa')).to_have_text([
        '/ˌɛdʒəˈkeɪʃən/', '/ˈɛriə/; /əv/; /ˌspɛʃələˈzeɪʃən/', '/ˈbrɛkfəst/', '/skɪp/; /ˈbrɛkfəst/',
        '/ˈæpəl/', '/kænt/; /weɪt/'
    ])
    rows = ipa.locator('.term-row')
    expect(rows.first.locator('.term-pos')).to_have_text('N')
    expect(rows.first.locator('.term-pos')).to_have_attribute('title', 'Danh từ')
    expect(rows.nth(9).locator('.term-pos')).to_have_text('V')
    expect(rows.nth(10).locator('.term-pos')).to_have_text('ADJ')
    expect(rows.nth(11).locator('.term-pos')).to_have_text('ADV')
    expect(rows.nth(6).locator('.term-pos')).to_have_count(0)
    checks.append('offline word classes with Vietnamese labels')
    assert '/ˌɛdʒjuˈkeɪʃən/' in ipa.locator('.term-ipa').first.get_attribute('title')
    for index, label in [(1, 'NP'), (3, 'VP'), (4, 'N'), (8, 'N'), (12, 'idiom'),
                         (13, 'PHR V'), (14, 'V'), (15, 'N'), (16, 'V'), (17, 'idiom'), (18, 'idiom')]:
        expect(rows.nth(index).locator('.term-pos')).to_have_text(label)
    expect(rows.nth(7).locator('.term-pos')).to_have_count(0)
    expect(rows.nth(5).locator('.term-pos')).to_have_text('VP')
    expect(rows.nth(5).locator('.term-pos')).to_have_attribute('title', 'Cụm động từ')
    expect(rows.nth(4).locator('h3')).to_have_text('apple')
    expect(rows.nth(14).locator('h3')).to_have_text('book')
    expect(rows.nth(18).locator('.term-ipa')).to_be_visible()
    for index, tag, sound in [
        (19, 'N', '/ˈrɛkɚd/'), (20, 'V', '/rɪˈkɔrd/'),
        (21, 'V', '/lɪv/'), (22, 'ADJ', '/laɪv/'), (23, 'V', '/tu/; /rɪˈkɔrd/')
    ]:
        expect(rows.nth(index).locator('.term-pos')).to_have_text(tag)
        expect(rows.nth(index).locator('.term-ipa')).to_have_text(sound)
    checks.append('IPA follows the word class for common homographs')
    expect(rows.nth(24).locator('.term-pos')).to_have_text('N/V')
    expect(rows.nth(24).locator('.term-pos')).to_have_attribute('title', 'Danh từ · Động từ')
    expect(rows.nth(24).locator('h3')).to_have_text('book')
    expect(rows.nth(24).locator('.term-ipa')).to_have_text('/bʊk/')
    expect(rows.nth(25).locator('.term-pos')).to_have_text('ADJ/ADV')
    expect(rows.nth(25).locator('.term-ipa')).to_have_text('/laɪv/')
    expect(rows.nth(26).locator('.term-pos')).to_have_text('V/N')
    expect(rows.nth(26).locator('.term-ipa')).to_have_text('/rɪˈkɔrd/')
    expect(rows.nth(27).locator('h3')).to_have_text('record (n./music)')
    checks.append('multiple explicit classes preserve order and unrelated notes')
    heading = ipa.locator('.term-row h3').first.bounding_box()
    phonetic = ipa.locator('.term-ipa').first.bounding_box()
    assert phonetic['x'] > heading['x'] + heading['width']
    assert heading['y'] <= phonetic['y'] < heading['y'] + heading['height']
    ipa.evaluate("() => { speechSynthesis.speak = utterance => { window.spoken = utterance.text } }")
    ipa.get_by_role('button', name='Phát âm skip breakfast', exact=True).click()
    assert ipa.evaluate('window.spoken') == 'skip breakfast'
    rows.nth(24).get_by_role('button', name='Phát âm').click()
    spoken = ipa.evaluate('window.spoken')
    assert spoken == 'book', spoken
    checks.append('speech receives the word without part-of-speech markers')
    for width in [1920, 375]:
        ipa.set_viewport_size({'width': width, 'height': 1000})
        assert ipa.evaluate("document.documentElement.scrollWidth <= innerWidth")
        tag = rows.first.locator('.term-pos').bounding_box()
        word = rows.first.locator('h3').bounding_box()
        assert tag['x'] + tag['width'] < word['x']
        assert word['y'] <= tag['y'] + tag['height'] / 2 <= word['y'] + word['height']
        ipa.locator('.term-rows').screenshot(path=str(OUT/f'ipa-{width}.png'))
    ipa.evaluate("() => { navigator.clipboard.writeText = async text => { window.copiedText = text } }")
    ipa.get_by_role('button', name='Sao chép tất cả', exact=True).click()
    ipa.get_by_role('button', name='Chỉ tiếng Anh', exact=True).click()
    assert ipa.evaluate('window.copiedText').splitlines()[14] == 'book (v.)'
    assert ipa.evaluate('window.copiedText').splitlines()[24] == 'book (n./v.)'
    checks.append('phrases, idioms, explicit tags and original annotated card copied intact')
    ipa.close()
    checks.append('word and phrase IPA, unknown and annotated terms, original speech and responsive layout')
    page = browser.new_page(viewport={'width':1440,'height':1000})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(BASE)
    page.locator('.library-card').first.wait_for()
    assert page.locator('.workspace-sidebar').is_visible()
    checks.append('new workspace header and sidebar')
    page.get_by_role('button', name='Ghim IELTS Speaking', exact=False).click()
    page.get_by_role('tab', name='Đã ghim').click()
    expect(page.locator('.library-card')).to_have_count(1)
    checks.append('pin filter')
    page.reload()
    page.locator('.library-card').first.wait_for()
    page.get_by_role('tab', name='Đã ghim').click()
    expect(page.locator('.library-card')).to_have_count(1)
    checks.append('pin persistence after reload')
    page.get_by_role('tab', name='Tất cả học phần', exact=False).click()
    page.get_by_role('searchbox',name='Tìm học phần',exact=True).fill('tu noi')
    expect(page.locator('.library-card')).to_have_count(1)
    checks.append('Vietnamese accent insensitive search')
    page.get_by_role('searchbox',name='Tìm học phần',exact=True).fill('')
    card=page.locator('.library-card').first
    card.locator('summary').click()
    card.get_by_role('button',name='Lưu trữ',exact=True).click()
    expect(page.locator('.library-card')).to_have_count(1)
    page.get_by_role('tab',name='Lưu trữ',exact=True).click()
    expect(page.locator('.library-card')).to_have_count(1)
    card=page.locator('.library-card').first
    card.locator('summary').click()
    card.get_by_role('button',name='Đưa về thư viện').click()
    expect(page.locator('.library-card')).to_have_count(0)
    checks.append('archive and restore')
    page.get_by_role('tab', name='Tất cả học phần',exact=False).click()
    page.screenshot(path=str(OUT/'library-desktop.png'),full_page=True,animations="disabled")
    page.locator('.card-main').first.click()
    page.locator('.set-workspace').wait_for()
    assert page.locator('.mode-choice').count()==4
    page.get_by_role('searchbox',name='Tìm thuật ngữ').fill('hon nua')
    assert page.locator('.term-row').count()==1
    expect(page.locator('.term-row h3')).to_have_text('moreover')
    expect(page.locator('.term-row .term-ipa')).to_have_text('/mɔˈroʊvɚ/')
    checks.append('American IPA beside the original English term after filtering')
    # Capture writes without replacing the user's system clipboard.
    page.evaluate("""() => {
        navigator.clipboard.writeText = async text => {
            if (window.denyCopy) throw new DOMException('Denied', 'NotAllowedError')
            window.copiedText = text
        }
    }""")
    copy_all = page.get_by_role('button', name='Sao chép tất cả', exact=True)
    expect(copy_all).to_be_visible()
    copy_all.click()
    page.get_by_role('button', name='Chỉ tiếng Anh', exact=True).click()
    assert page.evaluate('window.copiedText') == 'moreover\nnevertheless\nconsequently\narguably\nconversely\nnotably'
    expect(page.get_by_role('status').filter(has_text='Đã sao chép 6 thuật ngữ')).to_be_visible()
    checks.append('copy all English terms in order despite search filter')
    page.get_by_role('searchbox',name='Tìm thuật ngữ').fill('')
    page.get_by_role('button',name='Đánh dấu moreover',exact=True).click()
    page.wait_for_timeout(200)
    assert page.get_by_role('button',name='Đánh dấu moreover',exact=True).get_attribute('aria-pressed')=='true'
    checks.append('set page, term search, persistent star')
    terms = page.locator('.term-row h3').all_text_contents()
    meanings = page.locator('.term-row p').all_text_contents()
    page.get_by_role('button', name='Tất cả thuật ngữ', exact=True).click()
    expect(page.locator('.term-row')).to_have_count(1)
    copy_all.click()
    bilingual = page.get_by_role('button', name='Tiếng Anh và bản dịch', exact=True)
    expect(bilingual).to_be_visible()
    bilingual.click()
    assert page.evaluate('window.copiedText') == '\n'.join(
        f'{term}\t{meaning}' for term, meaning in zip(terms, meanings, strict=True)
    )
    page.get_by_role('button', name='Đã đánh dấu', exact=True).click()
    checks.append('copy all terms and translations as two columns despite star filter')
    page.screenshot(path=str(OUT/'set-desktop.png'),full_page=True,animations="disabled")
    page.set_viewport_size({'width': 375, 'height': 812})
    copy_all.click()
    dialog = page.get_by_role('dialog', name='Sao chép từ vựng')
    title = dialog.get_by_role('heading').bounding_box()
    close = dialog.get_by_role('button', name='Đóng hộp thoại').bounding_box()
    assert close['y'] < title['y'] + title['height'], 'Close button wrapped below title'
    page.evaluate('window.denyCopy = true')
    bilingual.click()
    expect(dialog.get_by_role('alert')).to_contain_text('Không thể sao chép')
    page.evaluate('window.denyCopy = false')
    bilingual.click()
    expect(dialog).not_to_be_visible()
    expect(page.get_by_role('status').filter(has_text='Đã sao chép 6 thuật ngữ')).to_be_visible()
    checks.append('mobile copy dialog, clipboard denial and retry')
    page.set_viewport_size({'width': 1440, 'height': 1000})
    set_id=page.url.split('/set/')[1].split('/')[0]
    page.goto(BASE+'/#/set/'+set_id+'/flashcards')
    page.locator('.paper-flip').wait_for()
    before=page.locator('.paper-face[aria-hidden=false]').inner_text()
    page.get_by_role('button',name='Lật thẻ').click()
    assert page.locator('.paper-face[aria-hidden=false]').inner_text()!=before
    page.get_by_role('button',name='Đã nhớ',exact=True).click()
    assert page.locator('.desk-counter').inner_text().startswith('2')
    page.get_by_role('button',name='Hoàn tác',exact=True).click()
    assert page.locator('.desk-counter').inner_text().startswith('1')
    checks.append('flashcard flip, classify, undo')
    page.screenshot(path=str(OUT/'flashcards-desktop.png'),full_page=True,animations="disabled")
    page.goto(BASE+'/#/set/'+set_id+'/learn')
    page.locator('.answer-option').first.wait_for()
    page.get_by_role('button',name='Chưa nhớ từ này',exact=True).click()
    page.locator('.answer-option.is-correct').click()
    page.wait_for_timeout(200)
    assert page.locator('.question-sheet h3').count()==1
    checks.append('MCQ reveal and continue')
    page.get_by_role('tab',name='Luyện viết',exact=True).click()
    page.get_by_role('button',name='Bắt đầu luyện viết',exact=False).click()
    page.get_by_role('button',name='Kiểm tra',exact=True).click()
    assert page.get_by_role('alert').is_visible()
    page.locator('#written-answer').fill('definitely-wrong')
    page.locator('#written-answer').press('Enter')
    assert page.locator('.answer-feedback.is-wrong').is_visible()
    page.locator('#written-answer').press('Enter')
    assert page.locator('.desk-counter').inner_text().startswith('2')
    checks.append('written empty guard, wrong answer, Enter advancement')
    page.screenshot(path=str(OUT/'written-desktop.png'),full_page=True,animations="disabled")
    page.goto(BASE+'/#/set/'+set_id+'/test')
    page.get_by_role('button',name='Bắt đầu kiểm tra',exact=True).click()
    page.get_by_role('button',name='Chấm bài',exact=True).click()
    page.get_by_role('button',name='Chấm bài ngay',exact=True).click()
    assert page.locator('.result-number').is_visible()
    checks.append('test settings, unanswered confirmation, grading and results')
    page.screenshot(path=str(OUT/'test-result-desktop.png'),full_page=True,animations="disabled")
    page.goto(BASE+'/#/set/'+set_id+'/match')
    expect(page.locator('.game-choice')).to_have_count(2)
    page.locator('.game-choice').first.click()
    page.get_by_role('button',name='Bắt đầu ghép',exact=False).click()
    assert page.locator('.match-tile').count()==12
    page.locator('.match-tile').first.click()
    assert page.locator('.match-tile[aria-pressed=true]').count()==1
    checks.append('match board and selection')
    page.screenshot(path=str(OUT/'match-desktop.png'),full_page=True,animations="disabled")
    for width,height in [(375,812),(768,1024),(1440,1000),(812,375)]:
        page.set_viewport_size({'width':width,'height':height})
        for route in ['', 'set/'+set_id, 'set/'+set_id+'/flashcards', 'set/'+set_id+'/learn', 'set/'+set_id+'/test','set/'+set_id+'/match']:
            page.goto(BASE+'/#/'+route)
            page.wait_for_timeout(180)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (width,route,'overflow')
        checks.append(f'responsive six routes {width}x{height}')
    page.set_viewport_size({'width':375,'height':812})
    page.goto(BASE)
    page.wait_for_timeout(250)
    page.screenshot(path=str(OUT/'library-mobile.png'),full_page=True,animations="disabled")
    page.emulate_media(reduced_motion='reduce')
    durations=page.locator('.library-card').evaluate_all('(els)=>els.map(e=>getComputedStyle(e).animationDuration)')
    assert all(float(s.removesuffix('s')) < .01 for s in durations)
    checks.append('reduced motion')
    page.set_viewport_size({'width':1440,'height':1000})
    page.locator('.library-card').first.locator('summary').click()
    page.get_by_role('button',name='Đổi tên',exact=True).click()
    page.locator('dialog[open] input').fill('12345')
    page.get_by_role('button',name='Lưu tên học phần',exact=True).click()
    expect(page.get_by_role('alert')).to_be_visible()
    page.locator('dialog[open] input').fill('Mocha test học phần')
    page.get_by_role('button',name='Lưu tên học phần',exact=True).click()
    expect(page.locator('.card-main h2').filter(has_text='Mocha test học phần')).to_have_count(1)
    checks.append('redesigned rename dialog validation and save')
    page.get_by_role('button',name='Thêm học phần',exact=True).last.click()
    page.locator('#import-url').fill('https://example.com/123456')
    page.get_by_role('button',name='Lưu vào thư viện',exact=True).click()
    expect(page.get_by_role('alert')).to_be_visible()
    page.get_by_role('button',name='Để sau',exact=True).click()
    checks.append('redesigned import dialog rejects non Quizlet links')
    page.get_by_role('button',name='Sao lưu tiến độ học tập',exact=True).click()
    with page.expect_download() as downloaded:
        page.get_by_role('button',name='Xuất tiến độ',exact=True).click()
    saved_path=OUT/'progress-backup.json'
    downloaded.value.save_as(str(saved_path))
    assert json.loads(saved_path.read_text(encoding='utf-8'))['format']=='zerotohero-progress'
    page.locator('dialog[open] input[type=file]').set_input_files({'name':'progress.json','mimeType':'application/json','buffer':json.dumps({'format':'zerotohero-progress','version':1,'entries':{'quizlet-progress-fixture':json.dumps({'learn':{'known':1,'total':2}})}}).encode()})
    expect(page.locator('dialog[open] [role=status]')).to_contain_text('Đã nhập 1 mục')
    assert page.evaluate("JSON.parse(localStorage.getItem('quizlet-progress-fixture')).learn.known")==1
    page.get_by_role('button',name='Đóng hộp thoại',exact=True).click()
    checks.append('progress export and additive import')
    page.locator('.library-card').first.locator('summary').click()
    page.get_by_role('button',name='Xóa khỏi máy',exact=True).click()
    page.get_by_role('button',name='Giữ lại học phần',exact=True).click()
    expect(page.locator('.library-card')).to_have_count(2)
    page.locator('.library-card').first.locator('summary').click()
    page.get_by_role('button',name='Xóa khỏi máy',exact=True).click()
    page.get_by_role('button',name='Xóa khỏi thiết bị',exact=True).click()
    expect(page.locator('.library-card')).to_have_count(1)
    checks.append('redesigned delete dialog cancel and confirm on demo data')
    assert not errors, errors
    browser.close()

report={'checks':checks,'javascriptErrors':errors,'screenshots':str(OUT),'count':len(checks)}
(OUT/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False))
