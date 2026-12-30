"""Account-menu UI with an injected provider; no real account/session/store."""
from pathlib import Path
import json
from playwright.sync_api import sync_playwright, expect
OUT=Path('tmp/profile-tests');OUT.mkdir(parents=True,exist_ok=True)
checks=[]
with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',headless=True)
    context=browser.new_context(viewport={'width':1440,'height':1000})
    context.add_init_script(r'''(() => {
      let loggedIn=true;
      let user={name:'Linh Nguyễn',username:'linhnguyen',avatarUrl:'https://profile.example.test/avatar.svg'};
      const listeners=[];window.__profileTest={logoutCalls:0,previewCalls:0,emit(next){user=next;listeners.forEach(cb=>cb({loggedIn:true,user,checkedAt:new Date().toISOString()}))}};
      let prefs={displayName:'',avatarUrl:'',studyFolder:'D:\\Study',autoSync:!localStorage.getItem('test-disable-auto-sync'),autoUpdate:!!localStorage.getItem('test-auto-update')};
      const methods={getPreferences:async()=>prefs,savePreferences:async input=>(prefs=input),selectStudyFolder:async()=> 'D:\\NewStudy',checkForUpdates:async()=>({currentVersion:'0.1.0',latestVersion:'v0.2.0',available:true,releaseUrl:'https://github.com/Gmoon32/ZerotoHero/releases/tag/v0.2.0',message:'Update available v0.2.0.'}),getLoginStatus:async()=>({loggedIn,user:loggedIn?user:undefined,checkedAt:new Date().toISOString()}),listSets:async()=>[],fetchHocPhanSets:async()=>{window.__profileTest.previewCalls++;return []},cancelSync:async()=>({ok:true}),logout:async()=>{window.__profileTest.logoutCalls++;loggedIn=false},onLoginStatusUpdated:cb=>{listeners.push(cb);return()=>{const i=listeners.indexOf(cb);if(i>=0)listeners.splice(i,1)}}};
      window.quizletApi=new Proxy(methods,{get(t,k){if(k==='then')return undefined;if(k in t)return t[k];if(String(k).startsWith('on'))return()=>()=>{};return async()=>undefined}});
    })()''')
    context.route('https://profile.example.test/**',lambda route:route.fulfill(status=200,content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#73503c"/><circle cx="20" cy="15" r="7" fill="#f6f1ea"/></svg>'))
    page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:5173')
    trigger=page.locator('.workspace-sidebar').get_by_role('button',name='Tài khoản: Linh Nguyễn',exact=True)
    expect(trigger).to_be_visible()
    assert page.locator('.workspace-header').get_by_role('button',name='Đăng xuất',exact=True).count()==0
    expect(trigger.locator('img')).to_be_visible()
    checks.append('desktop profile name/avatar; no header logout')
    chevron=trigger.locator('svg.profile-chevron')
    expect(chevron).to_have_count(1)
    assert chevron.bounding_box()['width']==18 and chevron.bounding_box()['height']==18
    geometry=trigger.bounding_box();trigger.hover()
    frames=trigger.evaluate('''async el => {
      const frames=[];
      for(let i=0;i<12;i++){await new Promise(requestAnimationFrame);const r=el.getBoundingClientRect();frames.push({x:r.x,y:r.y,width:r.width,height:r.height});}
      return frames;
    }''')
    assert all(abs(frame[key]-geometry[key])<.25 for frame in frames for key in geometry)
    checks.append('18px SVG chevron; hover leaves profile geometry stationary')
    trigger.click();menu=page.get_by_role('menu',name='Tùy chọn tài khoản')
    motion=menu.evaluate('''el => {
      const fade=el.getAnimations().find(a=>a.transitionProperty==='opacity');
      if(!fade)return null;
      fade.pause();const frames=[];
      for(const time of [0,60,120]){fade.currentTime=time;const s=getComputedStyle(el),r=el.getBoundingClientRect();frames.push({opacity:+s.opacity,transform:s.transform,x:r.x,y:r.y,width:r.width,height:r.height});}
      fade.finish();return frames;
    }''')
    assert motion and motion[0]['opacity']==0 and 0<motion[1]['opacity']<1 and motion[2]['opacity']==1,motion
    assert all(frame['transform']=='none' and all(frame[k]==motion[0][k] for k in ['x','y','width','height']) for frame in motion)
    checks.append('menu fades without translation, scaling or layout movement')
    expect(menu).to_be_visible();expect(menu.get_by_text('@linhnguyen')).to_be_visible()
    expect(menu.get_by_role('menuitem',name='Chỉnh sửa hồ sơ')).to_be_focused()
    page.keyboard.press('ArrowDown');expect(menu.get_by_role('menuitem',name='Kiểm tra cập nhật')).to_be_focused()
    page.keyboard.press('End');expect(menu.get_by_role('menuitem',name='Đăng xuất')).to_be_focused()
    page.keyboard.press('Escape');expect(menu).not_to_be_visible();expect(trigger).to_be_focused()
    checks.append('keyboard focus, arrows and Escape restore')
    trigger.click();page.locator('.library-title').click();expect(menu).not_to_be_visible()
    checks.append('outside click closes menu')
    closed=page.locator('.workspace-sidebar .profile-popover')
    assert closed.evaluate('el=>el.hidden && el.inert')
    trigger.evaluate('el=>{el.click();el.click();el.click()}')
    expect(menu).to_be_visible();page.keyboard.press('Escape');expect(menu).not_to_be_visible()
    checks.append('closed menu is inert; rapid toggles settle and Escape closes')
    count=page.evaluate('window.__profileTest.previewCalls')
    page.evaluate("window.__profileTest.emit({name:'Linh đã cập nhật',username:'linh_moi',avatarUrl:'https://profile.example.test/new.svg'})")
    trigger=page.locator('.workspace-sidebar').get_by_role('button',name='Tài khoản: Linh đã cập nhật',exact=True)
    expect(trigger).to_be_visible();expect(trigger.locator('img')).to_have_attribute('src','https://profile.example.test/new.svg')
    page.wait_for_timeout(250)
    assert page.evaluate('window.__profileTest.previewCalls')==count
    checks.append('profile broadcast updates avatar/name without launching another sync')
    trigger.click()
    menu.evaluate('el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{})))')
    assert menu.evaluate('el=>getComputedStyle(el).opacity')=='1'
    page.screenshot(path=str(OUT/'desktop-menu.png'),full_page=True,animations='disabled')
    assert menu.get_by_role('menuitem',name='Đồng bộ Quizlet').count()==0
    menu.get_by_role('menuitem',name='Chỉnh sửa hồ sơ').click()
    editor=page.get_by_role('dialog',name='Chỉnh sửa hồ sơ',exact=True)
    expect(editor).to_be_visible()
    editor.get_by_label('Tên hiển thị').fill('Tên riêng')
    # File inputs bubble `cancel`; it must not be treated as dialog Escape.
    editor.locator('input[type=file]').dispatch_event('cancel', {'bubbles': True})
    expect(editor).to_be_visible()
    expect(editor.get_by_label('Tên hiển thị')).to_have_value('Tên riêng')
    checks.append('cancel avatar picker keeps editor and unsaved name')
    editor.get_by_role('button',name='Đổi thư mục').click()
    expect(editor.get_by_label('Thư mục lưu học phần')).to_have_value('D:\\NewStudy')
    editor.get_by_role('switch',name='Tự động đồng bộ').uncheck()
    editor.get_by_role('switch',name='Tự động kiểm tra cập nhật').check()
    editor.get_by_role('button',name='Hủy',exact=True).click()
    trigger.click();menu.get_by_role('menuitem',name='Chỉnh sửa hồ sơ').click()
    expect(editor.get_by_label('Tên hiển thị')).to_have_value('')
    editor.get_by_label('Tên hiển thị').fill('Tên riêng')
    editor.get_by_role('switch',name='Tự động đồng bộ').uncheck()
    editor.get_by_role('button',name='Lưu thay đổi').click()
    trigger=page.locator('.workspace-sidebar').get_by_role('button',name='Tài khoản: Tên riêng',exact=True)
    expect(trigger).to_be_visible()
    trigger.click();menu.get_by_role('menuitem',name='Chỉnh sửa hồ sơ').click()
    expect(editor.get_by_label('Tên hiển thị')).to_have_value('Tên riêng')
    expect(editor.get_by_role('switch',name='Tự động đồng bộ')).not_to_be_checked()
    page.screenshot(path=str(OUT/'edit-profile-desktop.png'),full_page=True,animations='disabled')
    page.keyboard.press('Escape');expect(editor).not_to_be_visible();expect(trigger).to_be_focused()
    trigger.click();menu.get_by_role('menuitem',name='Kiểm tra cập nhật').click()
    updater=page.get_by_role('dialog',name='Cập nhật ứng dụng',exact=True)
    expect(updater.get_by_role('button',name='Xem trên GitHub')).to_be_visible()
    updater.get_by_role('button',name='Đóng',exact=True).click()
    checks.append('edit cancel/save, shared identity, switches, folder picker, Escape and update dialog')
    trigger.click();menu.get_by_role('menuitem',name='Chỉnh sửa hồ sơ').click()
    editor.get_by_label('Tên hiển thị').fill('')
    editor.get_by_role('button',name='Lưu thay đổi').click()
    trigger=page.locator('.workspace-sidebar').get_by_role('button',name='Tài khoản: Linh đã cập nhật',exact=True)
    trigger.click();menu.get_by_role('menuitem',name='Đăng xuất').click()
    assert page.evaluate('window.__profileTest.logoutCalls')==1
    expect(page.locator('.workspace-sidebar').get_by_role('button',name='Tài khoản: Không gian cá nhân')).to_be_visible()
    assert page.locator('.workspace-sidebar .account-monogram img').count()==0
    checks.append('logout invoked once; cached identity no longer displayed')
    page.reload();page.set_viewport_size({'width':375,'height':812})
    mobile=page.locator('.workspace-header').get_by_role('button',name='Tài khoản: Linh Nguyễn',exact=True)
    expect(mobile).to_be_visible();mobile.click();expect(menu).to_be_visible()
    box=menu.bounding_box();assert box['x']>=0 and box['x']+box['width']<=375
    page.screenshot(path=str(OUT/'mobile-menu.png'),full_page=True,animations='disabled')
    checks.append('mobile avatar and menu fit viewport')
    page.keyboard.press('Escape')
    page.emulate_media(reduced_motion='reduce')
    assert mobile.evaluate("el=>parseFloat(getComputedStyle(el).transitionDuration)")<.001
    mobile.click();expect(menu).to_be_visible()
    assert menu.evaluate("el=>parseFloat(getComputedStyle(el).transitionDuration)")<.001
    page.keyboard.press('Escape')
    checks.append('reduced motion removes profile/menu transitions')
    context.route('https://broken.example.test/**',lambda route:route.abort())
    page.evaluate("window.__profileTest.emit({name:'Linh',username:'linh',avatarUrl:'https://broken.example.test/avatar.png'})")
    failed=page.locator('.workspace-header').get_by_role('button',name='Tài khoản: Linh',exact=True)
    expect(failed.locator('img')).to_have_count(0)
    expect(failed.locator('.account-monogram')).to_have_text('L')
    checks.append('failed avatar falls back to initials')
    failed.click();menu.get_by_role('menuitem',name='Chỉnh sửa hồ sơ').click()
    expect(editor).to_be_visible()
    bounds=editor.bounding_box();assert bounds['x']>=0 and bounds['x']+bounds['width']<=375
    assert editor.evaluate('el=>el.scrollWidth<=el.clientWidth')
    editor.locator('input[type=file]').set_input_files({'name':'invalid.png','mimeType':'image/png','buffer':b'invalid image'})
    expect(editor.get_by_role('alert')).to_contain_text('Không đọc được ảnh')
    import base64
    png=page.evaluate("(()=>{const canvas=document.createElement('canvas');canvas.width=4;canvas.height=4;canvas.getContext('2d').fillRect(0,0,4,4);return canvas.toDataURL('image/png').split(',')[1]})()")
    editor.locator('input[type=file]').set_input_files({'name':'avatar.png','mimeType':'image/png','buffer':base64.b64decode(png)})
    expect(editor.get_by_alt_text('Ảnh đại diện')).to_have_attribute('src',__import__('re').compile('^data:image/png;base64,'))
    selected_avatar=editor.get_by_alt_text('Ảnh đại diện').get_attribute('src')
    editor.locator('input[type=file]').dispatch_event('cancel', {'bubbles': True})
    expect(editor).to_be_visible()
    expect(editor.get_by_alt_text('Ảnh đại diện')).to_have_attribute('src',selected_avatar)
    editor.get_by_label('Tên hiển thị').fill('Mobile learner')
    page.screenshot(path=str(OUT/'edit-profile-mobile.png'),full_page=True,animations='disabled')
    editor.get_by_role('button',name='Lưu thay đổi').click()
    expect(page.locator('.workspace-header .profile-trigger img')).to_have_attribute('src',__import__('re').compile('^data:image/png;base64,'))
    checks.append('mobile modal fits, invalid image feedback, local avatar upload and save')
    page.evaluate("localStorage.setItem('test-disable-auto-sync','1')")
    page.reload();expect(page.locator('.workspace-header .profile-trigger')).to_be_enabled()
    page.wait_for_timeout(300)
    assert page.evaluate('window.__profileTest.previewCalls')==0
    checks.append('disabled startup sync does not call preview')
    page.evaluate("localStorage.setItem('test-auto-update','1')")
    page.reload()
    expect(page.get_by_role('dialog',name='Cập nhật ứng dụng',exact=True)).to_be_visible()
    checks.append('automatic update check shows new GitHub release on startup')
    assert not errors,errors
    browser.close()
(OUT/'report.json').write_text(json.dumps({'checks':checks,'errors':errors},ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'passed':len(checks),'errors':errors},ensure_ascii=False))
