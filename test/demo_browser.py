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
    page=browser.new_page(viewport={'width':width,'height':860}, timezone_id='Asia/Shanghai')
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
    if os.getenv('SCREENSHOT_DIR'):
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
    try:
        initial=page.inner_text('#content')
        assert 'Jordan' in initial
        if os.getenv('SCREENSHOT_DIR'):
            page.screenshot(path=os.environ['SCREENSHOT_DIR']+'/demo'+str(width)+'.png')
        click('tour')
        click('step')
        click('exit')
        click('task')
        click('word')
        click('link')
        assert page.locator('textarea').count()==2
        click('grades')
        original=page.inner_text('[data-result]')
        page.fill('[data-field="grade-0"]','50')
        assert page.inner_text('[data-result]')!=original
        page.click('[data-reset]')
        assert page.inner_text('[data-result]')==original
        click('records')
        assert 'Tardy' in page.inner_text('#content')
        click('plan')
        page.click('#generate button')
        click('reject')
        assert not page.locator('[data-move]').count()
        page.click('#generate button')
        click('accept')
        assert page.locator('[data-move]').count()>1
        click('calendar')
        assert 'Half day' in page.inner_text('#content') and 'Pendulum lab report' in page.inner_text('#content')
        with page.expect_download() as info:
            click('export')
        raw=info.value.path().read_text()
        assert 'Busy' in raw and 'Pendulum' not in raw
        page.set_input_files('#file',dict(name='test.ics',mimeType='text/calendar',buffer=b'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:sample\r\nSUMMARY:Sample <img src=x>\r\nDTSTART;VALUE=DATE:20261011\r\nDTEND;VALUE=DATE:20261012\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'))
        click('import')
        assert 'Sample <img' in page.inner_text('#content') and not page.locator('img').count()
        click('current')
        for _ in range(4):
            click('change')
        click('news')
        assert 'Schedule conflict' in page.inner_text('#content')
        click('read')
        click('plan')
        page.click('#generate button')
        click('accept')
        assert 'Conflict detected' not in page.inner_text('#content')
        click('finish')
        click('ask')
        page.click('[data-act=question][data-id="1"]')
        assert 'Vector warm-up' in page.inner_text('#content')
        page.fill('[name=input]','<img src=x>')
        page.click('#question button')
        assert 'scripted demo' in page.inner_text('#content') and not page.locator('img').count()
        click('theme')
        click('language')
        assert '模拟' in page.inner_text('#content')
        click('reset')
        assert page.inner_text('#content')==initial
        assert not errors,errors
        print('PASS demo',width)
    finally:
        print(errors)
        page.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
    for width in [1280,390]:
        run(browser,width)
    browser.close()
server.shutdown()
