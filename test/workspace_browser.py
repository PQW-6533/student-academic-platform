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
const {newSession,hashPassword} = await import(root+'/lib/auth.js');
global.fetch = async () => { throw Error('Provider network disabled'); };
putUser('example',{uid:1,pw:hashPassword('fixture-password')});
const tokens = [1,2].map(()=>newSession('example',{key:'fixture',secret:'fixture'}));
tokens.push(newSession('schoology:1',{token:'fixture',tokenSecret:'fixture'}));
const server = http.createServer(handle).listen(0,'127.0.0.1',()=>{
  console.log(JSON.stringify([server.address().port,...tokens]));
});
"""


def run(browser, width, origin, token, second, oauth):
    errors = []
    unavailable = False
    summary = dict(user=dict(uid=1, name='Sample'), provider='schoology', sync=dict(complete=False, completeness=dict(grades=True, assignments=False, deadlines=False, submissions=False)),
                   courses=[dict(id=1, title='Physics', current=True, grade=88)],
                   assignments=[dict(id=2, sectionId=1, title='Lab', type='assignment',
                                     dueAt=1797609600000, submission='unknown', grade=None)])
    def route(r):
        if not r.request.url.startswith(origin+'/'):
            errors.append('external request')
            return r.abort()
        if '/api/version/latest' in r.request.url:
            assert not r.request.headers.get('authorization')
            return r.fulfill(json=dict(latest='1.2.0',update=True))
        if '/api/public/calendar' in r.request.url:
            assert not r.request.headers.get('authorization')
            def feed(key, rows):
                return dict(id=key, enabled=key!='troy-board', page='https://www.troy.k12.mi.us/resources/calendars-schedules',
                            checkedAt=1797609600000, syncedAt=1797609600000, stale=False, partial=False,
                            events=[dict(id=key+uid, provider=key, externalId=uid, occurrence='', title=title, category='event',
                                         description='<img src=x>', original=dict(status=None), allDay=True,
                                         startAt='2026-12-19', endAt='2026-12-20', timezone='America/Detroit',
                                         capabilities=dict(edit=False,writeExternal=False)) for uid,title in rows])
            board=('b','TSD Board Workshop')
            return r.fulfill(json=dict(feeds=[feed('troy-district',[board,('d','District event')]),feed('troy-board',[board]),
                                             feed('troy-high',[]),feed('troy-activities',[('a','School concert')])]))
        if '/api/me/summary' in r.request.url:
            if unavailable:
                return r.fulfill(status=503, json=dict(error='Fixture outage'))
            return r.fulfill(json=summary)
        return r.continue_()

    def device(session, classic=False):
        page = browser.new_page(viewport=dict(width=width, height=840), timezone_id='Asia/Shanghai')
        page.set_default_timeout(6000)
        page.route('**/*', route)
        page.on('dialog', lambda d: d.accept('Important') if d.type == 'prompt' else d.accept())
        page.on('pageerror', lambda e: errors.append(str(e)))
        # Deliberately leave the same display username on both login types.
        page.add_init_script("if(!localStorage.boot){localStorage.boot='1';localStorage.token="+
                             json.dumps(session)+";localStorage.username='example';}")
        page.goto(origin+('/classic' if classic else '')+'/main.html')
        page.wait_for_selector('#disconnect' if classic else '#kpi-todo')
        return page

    page = device(token)
    other = device(second)
    version=page.request.get(origin+'/api/version').json()
    assert set(version)=={'version','commit','branch','builtAt'}
    assert version['version'] in page.inner_text('#version-footer')
    page.click('[data-view=account]')
    page.click('#version-check')
    page.locator('#version-status').filter(has_text='Update available').wait_for()
    assert '1.2.0' in page.inner_text('#version-status')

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
    page.click('#q-visible')
    page.select_option('#q-action','high')
    page.click('#q-apply')
    page.wait_for_selector('#q-apply:disabled')
    assert page.evaluate("data.assignments.every(a=>a.priority==='high')")
    page.click('#full-assignment-list .task-card:has-text("Portfolio") [data-pin]')
    page.wait_for_selector('#full-assignment-list [data-pin][aria-pressed=true]')
    page.check('#q-pinned')
    page.select_option('#q-sort','difficulty')
    page.click('#q-save')
    page.wait_for_selector('#q-saved option[value="Important"]', state='attached')
    page.reload()
    page.wait_for_selector('#kpi-todo')
    page.click('[data-view=assignments]')
    page.select_option('#q-saved','Important')
    assert page.is_checked('#q-pinned') and page.input_value('#q-sort')=='difficulty'
    assert page.locator('#full-assignment-list .task-card').count()==1
    page.click('#q-reset')
    page.click('#full-assignment-list .task-card:has-text("Portfolio") .task-title')
    assert 'Sketch' in page.inner_text('#modal-detail-body')
    assert not page.locator('#doc-create').count()
    page.click('#ws-copy')
    page.fill('#ws-title','Copy')
    save()
    page.click('#full-assignment-list .task-card:has-text("Copy") .task-title')
    page.click('#ws-edit')
    page.check('#ws-archived')
    save()
    page.click('#archive-assignment')
    page.click('[data-restore]')
    page.click('#ws-delete')
    page.wait_for_selector('#editor', state='hidden')
    page.click('#full-assignment-list .task-card:has-text("Lab") .task-title')
    page.click('#ws-edit')
    page.click('#ws-later')
    page.fill('#ws-notes','Private')
    save()
    assert 'Deadlines differ' in page.inner_text('#full-assignment-list')
    summary['assignments'][0]['title'] = 'Updated lab'
    page.reload()
    page.click('[data-view=assignments]')
    page.click('[data-filter=all]')
    page.click('#full-assignment-list .task-card:has-text("Updated lab") .task-title')
    assert 'Private' in page.inner_text('#modal-detail-body')
    page.click('#ws-edit')
    page.click('[data-reset=dueAt]')
    save()
    assert 'Deadlines differ' not in page.inner_text('#full-assignment-list')
    page.click('#full-assignment-list .task-card:has-text("Updated lab") .task-title')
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
    page.click('[data-view=courses]')
    page.click('.course-card:has-text("Design")')
    assert not page.is_visible('[data-ctab=files]'), 'personal courses have no Schoology files'
    page.click('#ws-edit-course')
    page.click('#ws-delete')
    page.wait_for_selector('#ws-error:not(:empty)')
    assert 'Reassign' in page.inner_text('#ws-error')
    page.fill('#ws-title','Visual Design')
    save()
    assert 'Visual Design' in page.inner_text('#course-head'), 'the open course page shows the edit'
    page.click('#course-back')
    page.click('.course-card:has-text("Physics")')
    for tab in ['files','assign','grades']:
        page.click(f'[data-ctab={tab}]')
        assert page.is_visible('#ws-edit-course'), tab
    # A local what-if scenario must leave the official course grade intact.
    page.click('#course-body summary')
    page.click('#grade-lab [data-add]')
    page.fill('#grade-lab [data-field=grade-0]', '95')
    assert '95.00%' in page.inner_text('#grade-lab [data-result]')
    assert '88%' in page.inner_text('#course-head')
    page.evaluate('load(true)')
    assert page.is_visible('#grade-lab')
    assert page.input_value('#grade-lab [data-field=grade-0]') == '95'
    # Actual course UI with an intercepted provider snapshot, at both widths.
    physics=summary['courses'][0]
    items=[dict(id='one',title='Quiz 1',grade=80,max=100,categoryId='a'),
           dict(id='two',title='Next quiz',grade=None,max=100,categoryId='a',dueAt=2200000000000),
           dict(id='three',title='Practice',grade=20,max=20,categoryId='b')]
    physics['gradebook']=[dict(id='q1',sectionId='1',title='Fall',grade=86,policy='weighted',
        categories=[dict(id='a',title='Quiz',grade=80,weight=70),dict(id='b',title='Practice',grade=100,weight=30)],
        items=items),dict(id='q2',sectionId='1',title='Winter',grade=None,categories=[],items=[])]
    page.evaluate('load(true)')
    page.click('#open-calculator')
    lab=page.locator('#grade-lab')
    assert 'Next quiz' in lab.locator('[data-assessment] option:checked').inner_text()
    assert 'Provider method' in lab.locator('[data-warning]').inner_text()
    lab.locator('[data-field=percent]').fill('90')
    assert '89.50%' in lab.locator('[data-result]').inner_text()
    assert '+3.50 pp' in lab.locator('[data-result]').inner_text()
    assert lab.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    lab.locator('[data-goal] summary').click()
    lab.locator('[data-solve]').select_option('0')
    lab.locator('[data-field=target]').fill('89.5')
    assert '90 / 100' in lab.locator('output').inner_text()
    items.reverse()
    physics['gradebook'].reverse()
    page.evaluate('load(true)')
    assert lab.locator('[data-period] option:checked').inner_text()=='Fall'
    assert lab.locator('[data-field=percent]').input_value()=='90'
    summary['sync']['completeness']['grades']=False
    book=physics.pop('gradebook')
    page.evaluate('load(true)')
    assert 'last available snapshot' in lab.locator('[data-warning]').inner_text()
    physics['gradebook']=book
    summary['sync']['completeness']['grades']=True
    page.evaluate('load(true)')
    assert lab.locator('[data-field=percent]').input_value()=='90'
    items[1]['grade']=72
    page.evaluate('load(true)')
    assert lab.locator('[data-field=percent]').input_value()=='72'
    assert 'Source changed' in lab.locator('[data-warning]').inner_text()
    lab.locator('[data-period]').select_option('0')
    lab.locator('[data-reset]').click()
    lab.locator('[data-period]').select_option('1')
    lab.locator('[data-reviewed]').click()
    assert 'Source changed' not in lab.locator('[data-warning]').inner_text()
    points=lab.locator('[data-field=grade-1]')
    maximum=lab.locator('[data-field=max-1]')
    points.fill('-1')
    maximum.fill('120')
    projected=lab.locator('[data-result] b').nth(2)
    assert projected.inner_text()=='—'
    points.fill('80')
    assert projected.inner_text()!='—'
    maximum.fill('-2')
    points.fill('81')
    assert projected.inner_text()=='—'
    assert '88%' in page.inner_text('#course-head')
    lab.locator('[data-reset]').click()
    assert 'differs' in lab.locator('[data-warning]').inner_text()
    del physics['gradebook']
    page.evaluate('load(true)')
    page.emulate_media(reduced_motion='reduce')
    assert page.evaluate('''() => {
        const b = document.querySelector('#btn-refresh');
        b.classList.add('spinning');
        const animation = getComputedStyle(b.querySelector('svg')).animationName;
        b.classList.remove('spinning');
        return animation === 'none';
    }''')
    page.emulate_media(reduced_motion='no-preference')
    # An assignment opened over the course page keeps its own Customize button.
    page.click('[data-ctab=assign]')
    page.click('#course-assign .task-card:has-text("Updated lab")')
    page.click('#ws-edit')
    assert page.input_value('#ws-title') == 'Updated lab'
    page.keyboard.press('Escape')
    page.wait_for_selector('#editor', state='hidden')
    page.evaluate("closeModal('modal-detail')")
    # Two edits in a row: the second must not be refused as stale.
    for name in ['Physics B','Mechanics']:
        page.click('#ws-edit-course')
        page.fill('#ws-title',name)
        save()
    page.click('[data-view=assignments]')
    assert 'Mechanics' in page.inner_text('#course-filters')
    page.click('[data-view=calendar]')
    assert page.is_visible('#calendar-incomplete')
    page.fill('#cal-date', '2026-12-19')
    page.wait_for_selector('.cal-agenda:has-text("Portfolio")')
    page.click('#cal-next')
    assert page.input_value('#cal-date') == '2027-01-19'
    page.click('#cal-prev')
    page.click('.cal-date[data-day="2026-12-18"]')
    # School days from the official district calendar, labelled in the month.
    winter = '.cal-cell:has([data-day="2026-12-21"])'
    assert page.is_visible(winter+' .cal-school.closed')
    assert 'No school' in page.inner_text(winter)
    assert 'Winter break' in page.get_attribute(winter+' .cal-date','aria-label')
    page.click(winter+' .cal-school')
    assert 'No school · Winter break' in page.inner_text('.cal-agenda')
    assert page.evaluate("document.querySelector('#calendar-body').getBoundingClientRect().bottom <= document.querySelector('#public-calendars').getBoundingClientRect().top"), 'calendar choices sit under the calendar'
    assert page.evaluate("document.querySelector('.cal-month').scrollWidth <= document.querySelector('.cal-month').clientWidth + 1")
    page.uncheck('[data-school="troy-district"]')
    page.wait_for_selector('.cal-school', state='detached')
    page.check('[data-school="troy-district"]')
    page.wait_for_selector(winter+' .cal-school')
    if os.environ.get('SCREENSHOT_DIR'):
        page.screenshot(path=os.environ['SCREENSHOT_DIR']+f'/calendar-{width}.png', full_page=True)
    page.click('.cal-date[data-day="2026-12-19"]')
    assert page.get_attribute('[data-period=month]','aria-pressed') == 'true', 'choosing a day keeps the month'
    assert page.locator('.cal-month').count() == 1 and page.locator('.cal-agenda').count() == 1
    assert page.get_attribute('.cal-date[data-day="2026-12-19"]','aria-pressed') == 'true'
    assert 'December 19' in page.inner_text('.cal-agenda h3') and 'Portfolio' in page.inner_text('.cal-agenda')
    page.click('[data-period=day]')
    board='[data-school="troy-board"]'
    page.wait_for_selector(board)
    assert not page.is_checked(board)
    assert page.is_checked('[data-school="troy-activities"]')
    assert 'No published events' in page.inner_text('#public-calendars')
    assert not page.inner_text('#public-calendars [role=status]')
    assert 'TSD Board Workshop' not in page.inner_text('#calendar-body')
    page.click('.cal-entry:has-text("School concert")')
    assert '<img src=x>' in page.inner_text('#public-detail')
    assert not page.locator('#public-detail img').count()
    assert not page.is_visible('#editor')
    page.click('#school-close')
    page.check(board)
    page.wait_for_selector('.cal-agenda .cal-entry:has-text("TSD Board Workshop")')
    assert page.locator('.cal-agenda .cal-entry:has-text("TSD Board Workshop")').count()==1
    page.select_option('#cal-provider','troy-board')
    assert 'District event' not in page.inner_text('#calendar-body')
    assert 'TSD Board Workshop' in page.inner_text('#calendar-body')
    page.select_option('#cal-provider','troy-activities')
    assert 'School concert' in page.inner_text('#calendar-body')
    page.select_option('#cal-provider','')
    page.click('.cal-agenda .cal-entry:has-text("Portfolio")')
    page.click('#ws-edit')
    page.click('#ws-later')
    save()
    assert 'Portfolio' not in page.inner_text('#calendar-body')
    page.click('#cal-next')
    assert 'Portfolio' in page.inner_text('#calendar-body')
    assert 'No time specified' in page.inner_text('#calendar-body')
    page.click('#new-event')
    page.fill('#ws-title','Review')
    page.select_option('#ws-type','study')
    page.select_option('#ws-courseKey',label='Visual Design')
    page.check('#ws-allDay')
    assert page.input_value('#ws-endAt')=='2026-12-21'
    save()
    page.click('.cal-entry:has-text("Review")')
    page.fill('#ws-title','Review day')
    save()
    page.click('[data-period=week]')
    assert page.locator('.cal-agenda').count()==7
    page.select_option('#cal-course',label='Visual Design')
    assert 'Review day' in page.inner_text('#calendar-body')
    page.select_option('#cal-provider','schoology')
    assert 'Review day' not in page.inner_text('#calendar-body')
    page.select_option('#cal-provider','personal')
    assert 'All day' in page.inner_text('#calendar-body')
    page.click('#calendar-settings')
    page.select_option('#ws-timezone','Asia/Shanghai')
    page.select_option('#ws-weekStart','1')
    page.select_option('#ws-view','day')
    save()
    assert 'Review day' in page.inner_text('#calendar-body')
    assert 'Asia/Shanghai' in page.inner_text('#calendar-zone')
    page.click('#new-event')
    page.fill('#ws-title','Presentation')
    save()
    page.click('.cal-entry:has-text("Presentation")')
    page.click('#ws-delete')
    page.wait_for_selector('#editor',state='hidden')
    assert 'Presentation' not in page.inner_text('#calendar-body')
    page.click('#ics-export')
    assert page.locator('#ics-list input:checked').count()==2
    page.select_option('#ics-kind','personal')
    page.fill('#ics-from','2026-12-20')
    page.fill('#ics-to','2026-12-20')
    with page.expect_download() as download:
        page.click('#ics-go')
    exported=download.value.path().read_text()
    assert 'SUMMARY:Portfolio' in exported and 'Review day' not in exported
    assert 'DTSTART;VALUE=DATE:20261220' in exported
    sample = b"""BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:private@example.test
DTSTART;VALUE=DATE:20261220
SUMMARY:Club
DESCRIPTION:<img src=x>
END:VEVENT
BEGIN:VEVENT
UID:other
DTSTART:20261220T100000Z
SUMMARY:Skipped
END:VEVENT
END:VCALENDAR"""
    def preview():
        page.click('#ics-import')
        page.set_input_files('#ics-file',dict(name='sample.ics',mimeType='text/calendar',buffer=sample))
        page.wait_for_selector('#ics-list input')
        assert '<img src=x>' in page.inner_text('#ics-list')
        assert page.locator('#ics-list img').count()==0
    preview()
    page.check('#ics-list input[value="0"]')
    page.click('#ics-go')
    page.wait_for_selector('#calendar-files',state='hidden')
    preview()
    assert page.is_disabled('#ics-list input[value="0"]')
    assert not page.is_disabled('#ics-list input[value="1"]')
    page.click('#ics-cancel')
    page.select_option('#cal-course','')
    page.select_option('#cal-provider','ical')
    assert 'Skipped' not in page.inner_text('#calendar-body')
    page.click('.cal-entry:has-text("Club")')
    page.fill('#ws-title','Club meeting')
    save()
    page.click('#ics-export')
    page.select_option('#ics-kind','events')
    page.check('#ics-private')
    with page.expect_download() as download:
        page.click('#ics-go')
    masked=download.value.path().read_text()
    assert 'SUMMARY:Busy' in masked and not any(v in masked for v in ['Club','private@','DESCRIPTION'])
    page.click('.cal-entry:has-text("Club meeting")')
    page.click('#ws-delete')
    page.wait_for_selector('#editor',state='hidden')
    page.click('#cal-today')
    assert page.input_value('#cal-date') == page.evaluate("Academic.day(Date.now(),'Asia/Shanghai')")
    page.click('#btn-lang')
    assert '日历' in page.inner_text('#view-calendar')
    assert '特洛伊学区' in page.inner_text('#public-calendars')
    assert page.is_checked(board)
    assert page.evaluate("document.querySelector('#calendar-body').getBoundingClientRect().right <= innerWidth")
    unavailable = True
    page.reload()
    page.wait_for_selector('#dash-error')
    page.click('[data-view=assignments]')
    page.click('[data-filter=all]')
    assert 'Portfolio' in page.inner_text('#full-assignment-list')
    # The OAuth account can delete even during an outage and cannot clear
    # the password account's work despite the same provider UID.
    def delete_and_check(tab):
        assert not tab.is_visible('#login-form')
        with tab.expect_response(lambda r: r.url == origin+'/api/me' and r.request.method == 'DELETE') as response:
            tab.click('#disc-submit')
        assert response.value.status == 200
        tab.wait_for_selector('#login-form')
        assert not tab.evaluate('localStorage.token')

    classic = width == 390
    student = device(oauth, classic)
    if not classic:
        student.click('#btn-account')
    student.click('#disconnect' if classic else '#btn-disconnect')
    student.wait_for_selector('#disc-confirm')
    assert not student.is_visible('#disc-password')
    assert student.inner_text('#disc-account') == 'schoology:1'
    student.fill('#disc-confirm','wrong')
    student.click('#disc-submit')
    assert student.is_visible('#disc-confirm')
    student.fill('#disc-confirm','DELETE')
    delete_and_check(student)
    student.close()
    page.reload()
    page.wait_for_selector('#dash-error')
    page.click('[data-view=assignments]')
    page.click('[data-filter=all]')
    assert 'Portfolio' in page.inner_text('#full-assignment-list')
    page.click('#btn-account')
    page.click('#btn-disconnect')
    page.fill('#disc-password','fixture-password')
    delete_and_check(page)
    assert not errors, errors
    page.close()
    print('PASS workspace',width)


def run_outlook(browser, width, origin, token):
    """The sample Outlook calendar: connect, browse, hide, disconnect."""
    errors = []
    page = browser.new_page(viewport=dict(width=width, height=840), timezone_id='America/Detroit')
    page.set_default_timeout(6000)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('**/api/me/summary*', lambda r: r.fulfill(json=dict(user=dict(uid=1, name='Sample'), provider='schoology',
                                                                   sync=dict(complete=True), courses=[], assignments=[])))
    page.add_init_script("localStorage.token="+json.dumps(token)+";localStorage.username='example';")
    page.goto(origin+'/main.html')
    page.click('[data-view=calendar]')
    page.click('#ol-connect')
    page.wait_for_selector('.toast')
    page.click('[data-view=calendar]')
    page.fill('#cal-date','2026-12-15')
    page.wait_for_selector('.cal-agenda .cal-entry:has-text("Robotics club")')
    assert 'Sample data' in page.inner_text('#outlook-calendar')
    assert 'Room 214' in page.inner_text('.cal-agenda')
    page.click('.cal-date[data-day="2026-12-17"]')
    assert 'Book drive' in page.inner_text('.cal-agenda') and 'Math tutoring' in page.inner_text('.cal-agenda')
    page.click('.cal-agenda .cal-entry:has-text("Math tutoring")')
    assert '2026-12-17 14:30' in page.inner_text('#public-detail')
    page.click('#school-close')
    page.select_option('#cal-provider','outlook')
    assert 'Math tutoring' in page.inner_text('.cal-agenda')
    page.select_option('#cal-provider','')
    page.click('#cal-next')
    page.wait_for_selector('.cal-cell:has([data-day="2027-01-05"]):has-text("Robotics club")', state='attached')
    page.click('#cal-prev')
    page.uncheck('#ol-show')
    assert 'Math tutoring' not in page.inner_text('#calendar-body')
    page.reload()
    page.click('[data-view=calendar]')
    page.wait_for_selector('#ol-show')
    assert not page.is_checked('#ol-show')
    page.check('#ol-show')
    page.fill('#cal-date','2026-12-17')
    page.wait_for_selector('.cal-agenda .cal-entry:has-text("Math tutoring")')
    page.click('#btn-account')
    page.click('#ms-disconnect')
    page.wait_for_selector('#ms-connect')
    page.click('[data-view=calendar]')
    assert page.is_visible('#ol-connect')
    assert 'Math tutoring' not in page.inner_text('#calendar-body')
    assert not errors, errors
    page.close()
    print('PASS outlook',width)


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
    for width in [1280,390]:
        with tempfile.TemporaryDirectory() as directory:
            Path(directory,'docs').symlink_to(ROOT/'docs',target_is_directory=True)
            with subprocess.Popen(['node','--input-type=module','-e',SERVER,str(ROOT)], cwd=directory,
                                  stdout=subprocess.PIPE, text=True) as proc:
                try:
                    port, token, other, oauth = json.loads(proc.stdout.readline())
                    run(browser,width,'http://127.0.0.1:'+str(port),token,other,oauth)
                finally:
                    proc.terminate()
        with tempfile.TemporaryDirectory() as directory:
            Path(directory,'docs').symlink_to(ROOT/'docs',target_is_directory=True)
            with subprocess.Popen(['node','--input-type=module','-e',SERVER,str(ROOT)], cwd=directory,
                                  stdout=subprocess.PIPE, text=True, env={**os.environ,'MS_MOCK':'1'}) as proc:
                try:
                    port, token, *_ = json.loads(proc.stdout.readline())
                    run_outlook(browser,width,'http://127.0.0.1:'+str(port),token)
                finally:
                    proc.terminate()
