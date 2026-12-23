"""Serve docs alone, with no application server, student session or provider."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

class Static(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass

docs = Path(__file__).resolve().parents[1] / 'docs'
server = ThreadingHTTPServer(('127.0.0.1',0),partial(Static,directory=str(docs)))
Thread(target=server.serve_forever,daemon=True).start()
origin = 'http://127.0.0.1:'+str(server.server_port)

def run(browser,width):
    page=browser.new_page(viewport={'width':width,'height':1080 if width==1920 else 720 if width==1280 else 760}, is_mobile=width<600, has_touch=width<600, timezone_id='Asia/Shanghai')
    page.set_default_timeout(3500)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    def guard(route):
        url=route.request.url
        if not (url.startswith(origin+'/') and url.endswith(('.html','.css','.js')) and route.request.method=='GET'):
            errors.append(url)
            return route.abort()
        route.continue_()
    page.route('**/*',guard)
    page.add_init_script("""for(const key of ['localStorage','sessionStorage','indexedDB','fetch','XMLHttpRequest','WebSocket']){
        Object.defineProperty(window,key,{get(){console.error('Forbidden demo access '+key);throw Error(key)}});
    }""")
    page.on('dialog',lambda d:d.accept())
    live='https://zimaos-1.tail78c82d.ts.net/main.html'
    # Verify navigation by fulfilling the destination locally, never contacting the server.
    page.route(live,lambda r:r.fulfill(content_type='text/html',body='<p>Login fixture</p>'))
    page.goto(origin+'/index.html')
    assert page.url==origin+'/index.html'
    assert '学生登录' in page.inner_text('body')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    if os.getenv('SCREENSHOT_DIR') and not os.getenv('TEST_WEBKIT'):
        page.screenshot(path=os.environ['SCREENSHOT_DIR']+'/landing'+str(width)+'.png',full_page=True)
    page.click('a:has-text("Student Sign-in")')
    assert page.url==live and 'Login fixture' in page.inner_text('body')
    page.goto(origin+'/index.html')
    page.click('a:has-text("Explore Demo")')
    assert page.url==origin+'/demo.html'
    assert 'Do not enter real student information' in page.inner_text('#top .safety')
    page.goto(origin+'/demo.html')
    assert "connect-src 'none'" in page.get_attribute('meta[http-equiv="Content-Security-Policy"]','content')
    assert 'href="https://pqw-6533.github.io/student-academic-platform/demo.html"' in (docs/'main.html').read_text()
    def click(key):
        page.locator('[data-act="'+key+'"]').first.click()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),key
    def visible(selector):
        # Read the viewport before another Playwright action can auto-scroll it.
        page.wait_for_function("""sel=>{
            const node=document.querySelector(sel);
            if (!node) return false;
            const r=node.getBoundingClientRect();
            return r.height>0 && r.top>=-1 && r.bottom<=innerHeight+1;
        }""",arg=selector)
    def generate():
        (page.tap if width<600 else page.click)('#generate button')
        page.wait_for_selector('[data-act=accept]',state='attached')
        page.evaluate('() => new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
        visible('[data-act=accept]')
        visible('#preview .metrics')
    def recording():
        def frame(name):
            if os.getenv('SCREENSHOT_DIR') and not os.getenv('TEST_WEBKIT'):
                page.screenshot(path=os.environ['SCREENSHOT_DIR']+'/'+name+str(width)+'.png')
        def contains(selector,*values):
            content=page.inner_text(selector)
            assert all(value in content for value in values),content
        assert not page.locator('#presenter').evaluate('e=>e.open')
        contains('.hero','Michael','6 classes','Pendulum','Gatsby','Quadratics','Soccer practice','SCRIPTED AI')
        contains('.stats','420 min')
        if width>600:
            visible('.stats')
        frame('brief')
        page.click('.hero [data-act=plan]')
        assert page.locator('#generate :checked').count()==5
        assert [page.input_value('#'+key) for key in ['start','end','rest']]==['16:00','21:00','10']
        frame('hours')
        generate()
        contains('#preview .metrics','420 min','0 min','14')
        assert page.locator('#preview [data-move]').count()==14
        visible('#preview .block')
        frame('draft')
        click('accept')
        page.click('#preview [data-act=calendar]')
        contains('.agenda','Soccer practice','Pendulum lab report','Prepare club sign-up sheets','20:40')
        if width>600:
            visible('.agenda .study')
        frame('week')
        page.click('#presenter summary')
        click('story')
        assert not page.locator('[data-act=story]').count()
        contains('.changes','Team meeting','Prepare club sign-up sheets','Vector warm-up','Algebra II','90 → 94',
                 'Build a route finder','2026-10-09 21:00 → 2026-10-07 19:00','3 blocks need review')
        if width>600:
            visible('.changes [data-act=plan]')
        frame('updates')
        page.click('.changes [data-act=plan]')
        contains('.review','Team meeting','Build a route finder','Vector warm-up')
        contains('#preview','Conflict detected')
        frame('review')
        generate()
        contains('#preview .metrics','440 min','0 min','15')
        contains('.review','2026-10-06 17:00','2026-10-07 18:55')
        if width>600:
            visible('.review')
        else:
            click('compare')
            visible('.review')
        frame('revised')
        click('accept')
        click('calendar')
        contains('.agenda','Team meeting')
        assert 'Prepare club sign-up sheets' not in page.inner_text('.agenda')
        assert not page.locator('.agenda .warn').count()
        page.click('[data-act=day][data-id="2026-10-06"]')
        contains('.agenda','Prepare club sign-up sheets','Vector warm-up','Piano lesson')
        click('grades')
        assert page.locator('#courseGrade option:checked').inner_text().startswith('Honors Physics · ')
        assert page.locator('[data-assessment] option:checked').inner_text()=='Forces and Motion test'
        page.fill('.grade-lab > .lab-row input[type=number] >> nth=0','95')
        visible('[data-result]')
        contains('[data-result]','82.90%','85.70%','+2.80 pp')
        frame('physics')
        click('news')
        contains('.changes','Algebra II','Team meeting','Vector warm-up','Build a route finder')
        assert 'Schedule conflict' not in page.inner_text('.changes')
        click('ask')
        for question,expected in [(7,'Build a route finder'),(1,'Vector warm-up'),(0,'Pendulum lab report')]:
            if question!=7:
                page.click('.chat summary')
            page.click(f'[data-act=question][data-id="{question}"]')
            contains('#conversation article:last-child',expected)
            visible('#question input')
            frame('reply'+str(question))
        page.click('#conversation article:last-child [data-act=follow]')
        contains('#preview','Pendulum lab report')
        click('reset')
        assert page.inner_text('#content')==initial
        assert page.locator('[data-act=story]').count()==1
        print('PASS recording',width)
    try:
        initial=page.inner_text('#content')
        assert 'Michael' in initial
        if os.getenv('SCREENSHOT_DIR') and not os.getenv('TEST_WEBKIT'):
            page.screenshot(path=os.environ['SCREENSHOT_DIR']+'/demo'+str(width)+'.png')
        recording()
        if width==1920:
            recording()
            assert not errors,errors
            return
        assert page.locator('.kpi-grid .kpi-card').count()==4
        assert page.locator('.h-bars .h-bar-row').count()==6
        active=page.locator('.topbar .nav-pills .active[aria-current="page"]')
        assert active.get_attribute('data-act')=='home'
        assert active.locator('span').inner_text()=='Overview'
        page.click('.h-bars [data-id="0"]')
        assert page.locator('#courseGrade option:checked').inner_text().startswith('Honors Physics · ')
        click('home')
        page.click('.kpi-grid [data-act=task]')
        assert 'Great Gatsby' in page.inner_text('#content')
        click('home')
        page.click('.task-card .task-title[data-id=lab]')
        page.click('#content [data-act=done][data-id=lab]')
        click('home')
        assert '390 min' in page.inner_text('.stats')
        click('recent')
        assert page.locator('#results .task-card').count()==25
        assert page.locator('.task-card button.check-circle').count()==0
        page.click('.task-card .task-title[data-id=lab]')
        page.click('#content [data-act=done][data-id=lab]')
        click('home')
        assert '420 min' in page.inner_text('.stats')
        page.emulate_media(color_scheme='dark')
        page.click('.theme-opt[data-id=system]')
        assert page.get_attribute('html','data-theme')=='dark'
        click('language')
        assert '总览' in page.inner_text('.nav-pills')
        click('reset')
        click('tour')
        click('step')
        click('exit')
        assert 'Chapter 4 reading' not in page.inner_text('#results')
        page.fill('#search','Pendulum')
        assert page.locator('#results .task-card').count()==1
        page.select_option('#sort','minutes')
        page.select_option('#filterCourse','0')
        click('task')
        report=page.locator('.doc-link a[href^="https://troyk12mi-my.sharepoint.com/"]')
        assert report.count()==1 and report.get_attribute('target')=='_blank'
        assert page.locator('a[download]').count()==0
        click('word')
        assert page.locator('textarea').count()==0
        page.select_option('#drive','1')
        click('link')
        assert page.locator('textarea').count()==1
        click('grades')
        original=page.inner_text('[data-result]')
        assert 'Forces' in page.locator('[data-assessment] option:checked').inner_text()
        page.fill('.grade-lab > .lab-row input[type=number] >> nth=0','95')
        visible('[data-result]')
        click('work')
        assert page.input_value('#search')=='Pendulum'
        click('grades')
        assert page.input_value('.grade-lab > .lab-row input[type=number] >> nth=0')=='95'
        assert '85.70%' in page.inner_text('[data-result]')
        assert '+2.80 pp' in page.inner_text('[data-result]')
        page.click('[data-goal] summary')
        page.click('[data-extra] summary')
        page.fill('[data-extra] [data-field=max]', '42')
        page.select_option('[data-extra] [data-category]',index=1)
        page.fill('[data-field=target]', '85')
        page.fill('[data-goal] [data-field=goalMax]', '80')
        page.select_option('[data-goal] [data-category]',index=0)
        assert page.input_value('[data-extra] [data-field=max]')=='42'
        assert page.input_value('[data-extra] [data-category]')=='1'
        assert '/ 80' in page.inner_text('[data-goal] output')
        page.click('[data-policy] summary')
        page.select_option('[data-method]',index=0)
        assert '85.70%' not in page.inner_text('[data-result]')
        page.click('[data-reset]')
        assert page.inner_text('[data-result]')==original
        click('records')
        assert 'Tardy' in page.inner_text('#content')
        click('plan')
        page.fill('#end','14:00')
        page.click('#generate button')
        visible('#validation')
        assert 'later' in page.inner_text('#validation')
        page.fill('#start','08:00')
        page.fill('#end','09:00')
        generate()
        assert page.is_disabled('[data-act=accept]')
        click('reject')
        assert not page.locator('[data-move]').count()
        page.fill('#start','16:00')
        page.fill('#end','21:00')
        generate()
        assert '420 min' in page.inner_text('#preview .metrics')
        if os.getenv('SCREENSHOT_DIR') and not os.getenv('TEST_WEBKIT'):
            page.screenshot(path=os.environ['SCREENSHOT_DIR']+'/plan'+str(width)+'.png')
        editor=page.locator('#preview .block').first
        editor.locator('summary').click()
        editor.locator('[name=length]').fill('25')
        editor.locator('form button').click()
        assert '415 min' in page.inner_text('#preview .metrics')
        generate()
        click('accept')
        assert page.locator('[data-move]').count()>1
        click('calendar')
        assert 'Pendulum lab report' in page.inner_text('.calendar')
        page.click('[data-act=day][data-id="2026-10-08"]')
        assert 'Half day · TSD' in page.inner_text('.calendar')
        page.click('[data-act=mode][data-id=month]')
        assert page.locator('[data-act=day]').count()==31
        page.click('[data-act=mode][data-id=day]')
        click('current')
        page.select_option('#source','outlook')
        assert 'Pendulum' not in page.inner_text('.calendar')
        page.select_option('#source','')
        page.select_option('#kind','study')
        assert 'Soccer' not in page.inner_text('.calendar')
        page.select_option('#kind','')
        page.click('[data-act=mode][data-id=week]')
        with page.expect_download() as info:
            click('export')
        raw=info.value.path().read_text()
        assert 'Busy' in raw and 'Pendulum' not in raw
        page.set_input_files('#file',dict(name='test.ics',mimeType='text/calendar',buffer=b'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:sample\r\nSUMMARY:Sample <img src=x>\r\nDTSTART;VALUE=DATE:20261011\r\nDTEND;VALUE=DATE:20261012\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'))
        click('import')
        assert 'Sample <img' in page.inner_text('#content') and not page.locator('img').count()
        click('current')
        page.click('#presenter summary')
        for _ in range(4):
            click('change')
        click('news')
        assert 'Schedule conflict' in page.inner_text('#content')
        page.click('.changes + details > summary')
        click('read')
        click('plan')
        assert 'Conflict detected' in page.inner_text('#preview')
        generate()
        click('accept')
        assert 'Conflict detected' not in page.inner_text('#content')
        click('finish')
        click('ask')
        visible('#question input')
        page.click('[data-act=question][data-id="1"]')
        assert 'Vector warm-up' in page.inner_text('#content')
        assert not page.locator('.chat details').evaluate('e=>e.open')
        click('follow')
        assert 'Vector warm-up' in page.inner_text('#results')
        click('ask')
        visible('#question input')
        page.fill('[name=input]','<img src=x>')
        page.click('#question button')
        assert 'scripted demo' in page.inner_text('#content') and not page.locator('img').count()
        visible('#question input')
        assert 'scripted demo' in page.locator('#conversation article').last.inner_text()
        assert page.locator('#conversation').evaluate('e=>e.scrollHeight-e.scrollTop-e.clientHeight<3')
        page.click('.theme-opt[data-id=dark]')
        assert page.get_attribute('html','data-theme')=='dark'
        click('language')
        assert '模拟' in page.inner_text('#content')
        click('reset')
        assert page.inner_text('#content')==initial
        assert not errors,errors
        # Exercise the live-mode controls in both browser engines using only
        # the shared calculator script and a synthetic period.
        page.evaluate("""() => GradeLab.mount(document.querySelector('#content'), [{
            live:true, id:'q', title:'Quarter', sectionId:'s', grade:80,
            items:[{id:'a',title:'Quiz',max:10,grade:8}]
        }], 'zh')""")
        lab=page.locator('#content .live-lab')
        assert '规则未知' in lab.locator('[data-warning]').inner_text()
        lab.locator('[data-assume]').evaluate('e=>e.click()')
        for name,score in [('Lab','9'),('Final','10')]:
            lab.locator('[data-extra] summary').click()
            lab.locator('[data-name]').fill(name)
            lab.locator('[data-field=max]').fill('10')
            lab.locator('[data-add]').click()
            lab.locator('[data-field=grade-0]').fill(score)
        assert '90.00%' in lab.locator('[data-result]').inner_text()
        lab.locator('[data-undo]').click()
        assert '85.00%' in lab.locator('[data-result]').inner_text()
        lab.locator('[data-reset]').click()
        assert lab.locator('[data-assessment] option').count()==1
        assert '80.00%' in lab.locator('[data-result]').inner_text()
        assert not errors,errors
        print('PASS demo',width)
    finally:
        print(errors)
        page.close()

with sync_playwright() as pw:
    browser=pw.webkit.launch() if os.getenv('TEST_WEBKIT') else pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
    for width in [1280,390,1920]:
        run(browser,width)
    browser.close()
server.shutdown()
