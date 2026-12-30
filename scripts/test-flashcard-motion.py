"""Inspect the physical card surface mid-transition, not merely its final text."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
OUT=Path('tmp/flashcard-motion');OUT.mkdir(parents=True,exist_ok=True)
checks=[];errors=[]
with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',headless=True)
    page=browser.new_page(viewport={'width':1440,'height':1050})
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:5173/#/set/7654321/flashcards')
    page.locator('.flash-current').wait_for()
    page.evaluate('document.fonts.ready')
    page.wait_for_timeout(500)
    flip=page.get_by_role('button',name='Lật thẻ',exact=True)
    original=page.locator('.flash-current .paper-front .paper-face-copy').inner_text()
    geometry=page.evaluate('''() => {
      const button=document.querySelector('.flash-current .paper-flip'),rotor=button.firstElementChild,face=rotor.firstElementChild;
      window.motionRotor=rotor;
      return {perspective:getComputedStyle(button).perspective,preserve:getComputedStyle(rotor).transformStyle,backface:getComputedStyle(face).backfaceVisibility,paint:getComputedStyle(face).backgroundImage,border:getComputedStyle(face).borderTopWidth,width:face.getBoundingClientRect().width,sceneWidth:button.getBoundingClientRect().width};
    }''')
    assert float(geometry['perspective'].removesuffix('px'))>=1000 and geometry['preserve']=='preserve-3d'
    assert geometry['backface']=='hidden' and geometry['paint']!='none' and float(geometry['border'].removesuffix('px'))>0
    checks.append('entire painted card face and border share the 3D rotor, with perspective and hidden backfaces')
    flip.click()
    page.wait_for_function("document.querySelector('.flash-current .paper-flip-stage').getAnimations().some(a=>a.transitionProperty==='transform')")
    page.evaluate("window.flipTransition=window.motionRotor.getAnimations().find(a=>a.transitionProperty==='transform');window.flipTransition.pause()")
    samples=[]
    for fraction in [0,.2,.35,.55,1]:
        sample=page.evaluate('''fraction=>{
          const a=window.flipTransition;a.currentTime=a.effect.getTiming().duration*fraction;
          const rotor=window.motionRotor,front=rotor.querySelector('.paper-front'),button=rotor.parentElement;
          return {fraction,width:front.getBoundingClientRect().width,sceneWidth:button.getBoundingClientRect().width,transform:getComputedStyle(rotor).transform};
        }''',fraction)
        samples.append(sample)
        page.locator('.flash-deck').screenshot(path=str(OUT/f'flip-{fraction}.png'),animations='allow')
    assert min(s['width'] for s in samples)<geometry['width']*.25,samples
    assert max(s['sceneWidth'] for s in samples)-min(s['sceneWidth'] for s in samples)<1,samples
    checks.append('mid-turn card becomes edge-on while the surrounding layout remains stationary')
    page.evaluate('window.flipTransition.finish()')
    expect(flip).to_have_attribute('aria-pressed','true')
    flip.click();page.wait_for_timeout(550)
    expect(flip).to_have_attribute('aria-pressed','false')
    for _ in range(5):
        flip.click(force=True);page.wait_for_timeout(35)
    page.wait_for_timeout(550)
    expect(flip).to_have_attribute('aria-pressed','true')
    assert page.evaluate("window.motionRotor===document.querySelector('.flash-current .paper-flip-stage')")
    checks.append('rapid reversal reuses the rotor and settles on the requested side')
    page.keyboard.press('Space');expect(flip).to_have_attribute('aria-pressed','false')
    page.wait_for_timeout(550)
    checks.append('Space flips exactly once')
    flip.click()
    page.wait_for_function("document.querySelector('.flash-current .paper-flip-stage').getAnimations().some(a=>a.transitionProperty==='transform')")
    interrupted_pose=page.evaluate("const a=window.motionRotor.getAnimations().find(a=>a.transitionProperty==='transform');a.pause();a.currentTime=150;getComputedStyle(window.motionRotor).transform")
    page.get_by_role('button',name='Đã nhớ',exact=True).click()
    assert page.locator('.flash-ghost .paper-flip-stage').evaluate('(e)=>getComputedStyle(e).transform')==interrupted_pose
    checks.append('advancing mid-flip preserves the exact interrupted 3D pose without snapping to the final face')
    assert page.locator('.flash-ghost .paper-flip').get_attribute('aria-pressed')=='true'
    expect(page.locator('.flash-current .paper-flip')).to_have_attribute('aria-pressed','false')
    assert page.locator('.flash-current .paper-front .paper-face-copy').inner_text()!=original
    assert page.locator('.flash-ghost').evaluate('(e)=>getComputedStyle(e).pointerEvents')=='none'
    checks.append('next card enters face-up; departing card keeps its previous back face and cannot intercept input')
    page.get_by_role('button',name='Hoàn tác',exact=True).click()
    expect(page.locator('.flash-ghost')).to_have_count(0)
    expect(page.locator('.flash-current .paper-front .paper-face-copy')).to_have_text(original)
    checks.append('undo cancels the old departure and restores the correct card')
    page.set_viewport_size({'width':375,'height':812})
    page.wait_for_timeout(300)
    page.get_by_role('button',name='Cần ôn lại',exact=True).click()
    for delay in [30,100,180]:
        page.wait_for_timeout(delay)
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    checks.append('departure does not create horizontal scroll at mobile width')
    pacing=page.evaluate('''async()=>{
      const intervals=[];let last=0,active=true;
      const tick=t=>{if(last)intervals.push(t-last);last=t;if(active)requestAnimationFrame(tick)};
      requestAnimationFrame(tick);
      const tasks=[];const observer=new PerformanceObserver(list=>tasks.push(...list.getEntries().map(e=>e.duration)));
      observer.observe({entryTypes:['longtask']});
      const button=document.querySelector('.flash-current .paper-flip');
      for(let i=0;i<4;i++){button.click();await new Promise(r=>setTimeout(r,530));}
      active=false;observer.disconnect();intervals.sort((a,b)=>a-b);
      return {sampleFrames:intervals.length,medianIntervalMs:intervals[Math.floor(intervals.length*.5)],p95IntervalMs:intervals[Math.floor(intervals.length*.95)],longTasksOver50ms:tasks};
    }''')
    page.emulate_media(reduced_motion='reduce')
    page.get_by_role('button',name='Lật thẻ',exact=True).click()
    assert page.locator('.flash-current .paper-flip-stage').evaluate('(e)=>parseFloat(getComputedStyle(e).transitionDuration)')<.01
    checks.append('reduced motion keeps flipping functional without animated rotation')
    assert not errors,errors
    report={'checks':checks,'geometry':geometry,'samples':samples,'framePacingObservation':pacing,'errors':errors}
    (OUT/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    (OUT/'frames.html').write_text('<!doctype html><meta charset="utf-8"><title>Flashcard flip frames</title><style>body{background:#f6f1ea;font:16px system-ui;margin:32px}section{display:inline-block;width:46%;margin:1%}img{width:100%}</style><h1>Physical card flip — sampled transition</h1>'+''.join(f'<section><p>{s["fraction"]*100:.0f}% of duration</p><img src="flip-{s["fraction"]}.png"></section>' for s in samples),encoding='utf-8')
    print(json.dumps({'count':len(checks),'checks':checks,'geometry':geometry,'framePacingObservation':pacing},ensure_ascii=False))
    browser.close()
