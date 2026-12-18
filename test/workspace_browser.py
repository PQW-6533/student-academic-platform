"""Playwright against the actual SQLite routes, isolated sessions and a synthetic summary."""
import json
import os
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SERVER = """
import http from 'node:http';
const root = process.argv[1];
const {handle} = await import(root+'/server.js');
const {putUser} = await import(root+'/lib/store.js');
const {newSession} = await import(root+'/lib/auth.js');
global.fetch = async () => { throw Error('Provider network disabled'); };
putUser('example',{uid:1});
const tokens = [1,2].map(()=>newSession('example',{key:'fixture',secret:'fixture'}));
const server = http.createServer(handle).listen(0,'127.0.0.1',()=>{
  console.log(JSON.stringify([server.address().port,...tokens]));
});
"""


def run(browser, width, origin, token, second):
    errors = []
    summary = dict(user=dict(uid=1, name='Sample'), provider='schoology', sync=dict(complete=False, completeness=dict(grades=True, assignments=False, deadlines=False, submissions=False)),
                   courses=[dict(id=1, title='Physics', current=True, grade=88)],
                   assignments=[dict(id=2, sectionId=1, title='Lab', type='assignment',
                                     dueAt=1797609600000, submission='unknown', grade=None)])
    def route(r):
        if not r.request.url.startswith(origin+'/'):
            errors.append('external request')
            return r.abort()
        if '/api/me/summary' in r.request.url:
            return r.fulfill(json=summary)
        return r.continue_()

    def device(session):
        page = browser.new_page(viewport=dict(width=width, height=840), timezone_id='Asia/Shanghai')
        page.set_default_timeout(6000)
        page.route('**/*', route)
        page.on('dialog', lambda d: d.accept())
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script("localStorage.token="+json.dumps(session)+";localStorage.username='example';")
        page.goto(origin+'/main.html')
        page.wait_for_selector('#kpi-todo')
        return page

    page = device(token)
    other = device(second)

    def save():
        page.click('#ws-save')
        page.wait_for_selector('#editor', state='hidden')

    page.click('[data-view=courses]')
    page.click('#new-course')
    page.fill('#ws-title', 'Design')
    page.fill('#ws-estimate', '96')
    page.fill('#ws-target', '98')
    save()
    assert '88.0%' in page.inner_text('#avg-badge')
    page.click('[data-view=assignments]')
    page.click('#new-assignment')
    page.fill('#ws-title', 'Portfolio')
    page.select_option('#ws-courseKey', label='Design')
    page.select_option('#ws-type', 'project')
    page.fill('#ws-dueAt', '2026-12-19')
    page.click('#ws-add')
    page.fill('#ws-subtasks input[type=text]', 'Sketch')
    page.check('#ws-subtasks input[type=checkbox]')
    save()
    page.click('#full-assignment-list .task-card:has-text("Portfolio")')
    assert 'Sketch' in page.inner_text('#modal-detail-body')
    assert not page.locator('#doc-create').count()
    page.click('#ws-copy')
    page.fill('#ws-title','Copy')
    save()
    page.click('#full-assignment-list .task-card:has-text("Copy")')
    page.click('#ws-edit')
    page.check('#ws-archived')
    save()
    page.click('#archive-assignment')
    page.click('[data-restore]')
    page.click('#ws-delete')
    page.wait_for_selector('#editor', state='hidden')
    page.click('#full-assignment-list .task-card:has-text("Lab")')
    page.click('#ws-edit')
    page.click('#ws-later')
    page.fill('#ws-notes','Private')
    save()
    assert 'Deadlines differ' in page.inner_text('#full-assignment-list')
    summary['assignments'][0]['title'] = 'Updated lab'
    page.reload()
    page.click('[data-view=assignments]')
    page.click('[data-filter=all]')
    page.click('#full-assignment-list .task-card:has-text("Updated lab")')
    assert 'Private' in page.inner_text('#modal-detail-body')
    page.click('#ws-edit')
    page.click('[data-reset=dueAt]')
    save()
    assert 'Deadlines differ' not in page.inner_text('#full-assignment-list')
    page.click('#full-assignment-list .task-card:has-text("Updated lab")')
    assert 'Private' in page.inner_text('#modal-detail-body')
    page.click('#ws-edit')
    page.click('#ws-restore')
    page.wait_for_selector('#editor',state='hidden')
    other.click('[data-view=courses]')
    other.click('#new-course')
    other.fill('#ws-title','Stale')
    other.click('#ws-save')
    other.wait_for_selector('#ws-error:not(:empty)')
    assert 'Another device' in other.inner_text('#ws-error')
    other.reload()
    other.click('[data-view=courses]')
    other.wait_for_selector('.course-card:has-text("Design")')
    other.close()
    assert not errors, errors
    page.close()
    print('PASS workspace',width)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
    for width in [1280,390]:
        with tempfile.TemporaryDirectory() as directory:
            Path(directory,'docs').symlink_to(ROOT/'docs',target_is_directory=True)
            with subprocess.Popen(['node','--input-type=module','-e',SERVER,str(ROOT)], cwd=directory,
                                  stdout=subprocess.PIPE, text=True) as proc:
                try:
                    port, token, other = json.loads(proc.stdout.readline())
                    run(browser,width,'http://127.0.0.1:'+str(port),token,other)
                finally:
                    proc.terminate()
