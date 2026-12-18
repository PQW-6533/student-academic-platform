"""Optional end-to-end suite. All networking intercepted with synthetic fixtures."""
import os
from datetime import datetime, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / 'docs'
ORIGIN = 'https://student.invalid'


def run(browser, width, classic):
    ctx = browser.new_context(viewport={'width': width, 'height': 900},
                              timezone_id='America/Los_Angeles')
    page = ctx.new_page()
    errors, writes = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    # Keep the chart's three-day offset stable across midnight and DST.
    instant = datetime(2026, 12, 18, 17, tzinfo=timezone.utc)
    page.clock.set_fixed_time(instant)
    now = int(instant.timestamp() * 1000)
    tasks = [dict(id=i, sectionId=1, title='Demo '+str(i), dueAt=None, grade=None, canSubmit=True)
             for i in range(155)]
    tasks[0].update(dueAt=now-3600000, status='Missing', grade=0)
    tasks[1].update(dueAt=now+3*86400000)
    tasks[2].update(status='Excused')
    tasks[3].update(grade=0, dueAt=now-7200000)
    tasks[4].update(status='Incomplete', grade=1)
    data = dict(user=dict(uid=1, name='Demo'), provider='schoology',
                sync=dict(complete=False,
                          completeness=dict(grades=True, assignments=True, deadlines=True, submissions=True),
                          errors=[dict(scope='course', reason='forbidden', count=1)]),
                courses=[dict(id=1, title='Art', current=True, grade=89.5)],
                assignments=tasks)
    workspace = dict(version=0, items=[])
    def route(request):
        url = request.request.url
        if not url.startswith(ORIGIN+'/'):
            errors.append('Unexpected origin')
            return request.abort()
        path = url[len(ORIGIN):].split('?')[0]
        if path == '/api/config':
            return request.fulfill(json=dict(microsoft=dict(enabled=True, mock=True)))
        if path == '/api/me/ms':
            return request.fulfill(json=dict(connected=True, account=dict(name='Demo')))
        if path == '/api/me/ms/files':
            return request.fulfill(json=dict(items=[dict(id='sample', name='Demo.docx', kind='file')]))
        if path == '/api/me/links':
            if request.request.method == 'GET':
                return request.fulfill(json=dict(links={}))
            assert request.request.post_data_json == dict(sectionId=1, assignmentId=1, itemId='sample')
            return request.fulfill(json=dict(link=dict(id='link', name='Demo.docx', via='picked',
                webUrl='https://example.invalid/demo', at=instant.isoformat())))
        if path == '/api/me/workspace':
            if request.request.method == 'POST':
                change = request.request.post_data_json
                assert change['version'] == workspace['version']
                assert change['fields'] == dict(completed=True)
                workspace.update(version=1, items=[dict(id=change['id'], kind='assignment', fields=change['fields'])])
            return request.fulfill(json=workspace)
        if path == '/api/me/summary':
            return request.fulfill(json=data)
        if path == '/api/me/submit':
            writes.append(request.request.post_data_json)
            if len(writes) == 1:
                return request.fulfill(status=503, json=dict(status='not_sent', ok=False))
            return request.fulfill(status=202, json=dict(status='unverified', ok=False))
        if path == '/api/logout':
            return request.fulfill(json=dict(ok=True))
        file = ROOT / path.lstrip('/')
        if file.is_file() and ROOT in file.resolve().parents:
            return request.fulfill(path=file)
        return request.fulfill(status=404, json=dict(error='Not found'))
    ctx.route('**/*',route)
    page.add_init_script("""if(!localStorage.boot) {
      localStorage.boot='1';localStorage.api='https://other.invalid';localStorage.token='fixture';
      localStorage.username='sample';localStorage.sap_lang='en';localStorage.sap_done='["0"]';
    }""")
    page.set_default_timeout(4000)
    page.on('dialog',lambda d:d.accept())
    page.goto(ORIGIN+('/classic' if classic else '')+'/main.html?api=https://other.invalid')
    assert not page.evaluate("localStorage.getItem('api')")
    assert not errors, errors
    if classic:
        page.wait_for_selector('#upcoming button')
        assert not page.is_visible('#login-form'), 'Classic login form visible during an active session'
        assert 'Partial' in page.inner_text('#dash-msg')
        page.click('#upcoming button')
    else:
        page.wait_for_selector('#kpi-todo')
        assert page.inner_text('#kpi-todo .kpi-value')=='153'
        assert page.is_visible('#partial-sync')
        assert 'Past course details' in page.inner_text('#partial-sync')
        assert '89.5%' in page.inner_text('#avg-badge')
        assert page.inner_text('#kpi-recent .ring-center') == '50%'
        page.click('#kpi-todo')
        assert page.locator('#full-assignment-list .task-card').count()==150
        page.click('#more-items')
        assert page.locator('#full-assignment-list .task-card').count()==153
        page.fill('#assignment-search','zzz')
        page.evaluate('document.querySelector(\'[data-view="overview"]\').click()')
        page.click('.bar-col[data-i="3"]')
        assert page.locator('#full-assignment-list .task-card').count()==1
        page.click('#full-assignment-list .task-card')
        # A partial Schoology sync must not hide the connected Microsoft tools.
        assert page.is_visible('#doc-create')
        page.click('#doc-pick')
        page.click('#picker-list [data-item="sample"]')
        page.wait_for_selector('.docs-box .doc-row')
        assert 'Demo.docx' in page.inner_text('.docs-box')
        assert page.inner_text('#kpi-recent .ring-center') == '50%'
    page.fill('#ti-text','中文🙂')
    page.set_input_files('#ti-files', {'name': 'demo.txt', 'mimeType': 'text/plain', 'buffer': b'demo'})
    page.click('#ti-send')
    assert 'Choose either' in page.inner_text('#ti-msg')
    assert not writes
    page.set_input_files('#ti-files', [])
    page.click('#ti-send')
    page.wait_for_function("document.getElementById('ti-msg').textContent.includes('Nothing was sent')")
    assert len(writes) == 1 and page.input_value('#ti-text') == '中文🙂'
    page.click('#ti-send')
    page.wait_for_function("document.getElementById('ti-msg').textContent.includes('unconfirmed')")
    assert len(writes) == 2 and writes[0] == writes[1]
    assert str(writes[0]['assignmentId']) == '1' and writes[0]['text'] == '中文🙂'
    if not classic:
        page.keyboard.press('Escape')
        page.click('#btn-lang')
        assert page.get_attribute('html','lang')=='zh-CN'
        page.click('#full-assignment-list [data-toggle-done]')
        page.wait_for_function("data.snapshot.version===1")
        assert workspace['items'][0]['id']=='ext:["schoology","1","assignment","1","1"]'
        assert not page.evaluate("localStorage.getItem('sap_done:schoology:1')")
        data['user']['uid']=2
        page.reload()
        page.wait_for_selector('#kpi-todo')
        assert page.inner_text('#kpi-todo .kpi-value')=='153'
        page.click('#btn-account')
    else:
        page.keyboard.press('Escape')
    page.click('#logout' if classic else '#btn-logout')
    page.wait_for_selector('#login-form')
    assert not page.evaluate('localStorage.token')
    assert not errors, errors
    ctx.close()
    print('PASS', 'classic' if classic else 'dashboard', width)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
    for classic in [False, True]:
        for width in [1280,390]:
            run(browser,width,classic)
    browser.close()
