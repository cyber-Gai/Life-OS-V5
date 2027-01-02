"""Run with Python Playwright and Chromium on a fixture.invalid build served on loopback port 4174."""
import os
import json
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    page = browser.new_page(has_touch=True,timezone_id='America/Los_Angeles',service_workers='block', viewport={'width':375, 'height':812})
    page.clock.set_fixed_time('2027-01-04T00:15:00Z')
    page.set_default_timeout(4000)
    writes = []
    prompts = []
    notes = {}
    mail = []
    calendar = []
    searches = []

    def handle(route):
        url = route.request.url
        if url.startswith('http://127.0.0.1:4174/'):
            return route.continue_()
        if url.startswith('https://accounts.google.com/o/oauth2/v2/auth?'):
            if 'state=calendar' in url:
                return route.fulfill(status=302,headers={'location':'http://127.0.0.1:4174/calendar-return.html?state=calendar&code=fixture'})
            target = 'error=access_denied' if len(mail)==1 else 'code=fixture'
            return route.fulfill(status=302,headers={'location':'http://127.0.0.1:4174/mail-return.html?state=test&'+target})
        if url.endswith('/functions/v1/search'):
            item = route.request.post_data_json
            assert set(item)=={'query','workspace','rid'}
            searches.append(item['query'])
            return route.fulfill(json={'results':[dict(title='Fixture link',url='https://source.invalid/',snippet='<img> Source')]})
        if url.endswith('/functions/v1/calendar'):
            item = route.request.post_data_json
            calendar.append(item['action'])
            if item['action'] == 'begin':
                return route.fulfill(json=dict(url='https://accounts.google.com/o/oauth2/v2/auth?state=calendar',proof='calendar-proof'))
            if item['action'] == 'finish':
                assert item['proof']=='calendar-proof'
                if calendar.count('finish')==1: return route.fulfill(status=403,json=dict(category='identity_match',extra='private-fixture'))
                return route.fulfill(json=dict(handle='calendar-only',until=page.evaluate('Date.now()+600000')))
            assert item['handle']=='calendar-only'
            if item['action'] == 'events':
                if calendar.count('events')==1:return route.fulfill(status=400,json={'private':'private-fixture'})
                assert set(item)=={'action','workspace','handle','day'} and item['workspace']=='one' and item['day']==preview_day
                return route.fulfill(json=dict(events=[
                    dict(title='<img> Day off',start=preview_day,end='2027-01-05',allDay=True),
                    dict(title='Ended yesterday',start='2020-04-04',end='2020-04-05',allDay=True),
                    dict(title='Over midnight',start='2027-01-03T23:30:00Z',end='2027-01-04T00:30:00Z',allDay=False),
                    dict(title='Fixture meeting',start=preview_day+'T08:00:00Z',end=preview_day+'T09:00:00Z',allDay=False)]))
            return route.fulfill(json={})
        if url.endswith('/functions/v1/mail'):
            item = route.request.post_data_json
            mail.append(item['action'])
            if item['action'] == 'begin':
                return route.fulfill(json=dict(url='https://accounts.google.com/o/oauth2/v2/auth?state=test',proof='fixture'))
            if item['action'] == 'finish':
                assert item['state']=='test' and item['code']=='fixture'
                return route.fulfill(json=dict(handle='fixture',until=page.evaluate('Date.now()+600000')))
            if item['action'] == 'search':
                return route.fulfill(json={'results':[{'subject':'Fixture subject','from':'Fixture sender','selection':'ticket'}]})
            if item['action'] == 'preview':
                assert item['selection']=='ticket'
                return route.fulfill(json=dict(snippet='<img src=x> Fixture text'))
            return route.fulfill(json={})
        if '/gai_memory?' in url:
            key = 'one' if 'eq.one' in url else 'two'
            return route.fulfill(json=[notes[key]] if key in notes else [])
        if url.endswith('/rpc/save_gai_memory'):
            change = route.request.post_data_json
            key = change['ws']
            if change['expected'] != notes.get(key, {}).get('revision'):
                return route.fulfill(status=400,json={'message':'reload memory','code':'P0001'})
            revision = str(len(str(change['content'])))
            notes[key] = dict(note=change['content'], revision=revision)
            return route.fulfill(json=revision)
        if '/tasks?' in url and 'eq.one' in url:
            return route.fulfill(json=[dict(id='map',workspace_id='one',title='Map the weekend route',done=False,priority='High',due=None,version=1)])
        if '/projects?' in url and 'eq.two' in url:
            return route.fulfill(json=[dict(id='p',workspace_id='two',goal_id='g',title='Sprint',status='active',version=1)])
        if '/goals?' in url and 'eq.two' in url:
            return route.fulfill(json=[dict(id='g',workspace_id='two',title='Fitness',status='active',version=1)])
        if url.endswith('/functions/v1/gai'):
            prompts.append(route.request.post_data_json)
            if prompts[-1]['message'] in ['Google calendar is connected','Why?','What about that?','Tell me more','Any ideas?','I feel tired and need advice']:
                return route.fulfill(json={'text':'Fixture response '+str(len(prompts))})
            if 'laundry tomorrow' in prompts[-1]['message']:return route.fulfill(json={'text':'Synthetic summary with invented trip'})
            if prompts[-1]['message']=='Fixture interruption':return route.fulfill(status=502,json={'category':'incomplete','extra':'private-fixture'})
            if prompts[-1]['message']=='Budget fixture':return route.fulfill(status=429,json={})
            return route.fulfill(json={'text':'FAKE PROVIDER', 'draft':{'entity':'tasks','title':'Draft only'}})
        if url.endswith('/rpc/ensure_default_workspaces'):
            return route.fulfill(json=[dict(id='one', name='First', kind='personal',owner_id='fixture'), dict(id='two', name='Second')])
        if route.request.method == 'GET':
            return route.fulfill(json=[])
        if url.endswith('/rpc/apply_mutation'):
            title = route.request.post_data_json['p_payload'].get('title')
            if title == 'Acknowledged fixture':
                return route.fulfill(json=dict(status='applied',version=1))
            if title == 'Rejected fixture':
                return route.fulfill(json=dict(status='rejected',reason='First workspace only'))
        writes.append(route.request.post_data_json)
        route.abort()

    page.context.route('**/*', handle)
    page.add_init_script("""localStorage.setItem('sb-fixture-auth-token', JSON.stringify({
        access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,
        user:{id:'fixture',email:'test@example.invalid'}}))""")
    page.goto('http://127.0.0.1:4174/')
    def click(name):
        if page.viewport_size['width']<=920:
            if name=='Gmail':
                page.get_by_role('navigation').get_by_role('button',name='Life').click()
                return page.get_by_role('button',name='Gmail').click()
            name={'Tasks':'Plan','Agenda':'Today'}.get(name,name)
        if name in ('Gai','Tasks','Plan','Today','Agenda','Gmail'):
            page.get_by_role('navigation').get_by_role('button',name=name,exact=True).click()
        else:
            page.get_by_role('button',name='Cancel',exact=True).click() if name=='Cancel' else page.get_by_text(name, exact=True).click()
    def ask(message):
        page.get_by_label('Message Gai').fill(message)
        click('Ask')
    click('Tasks')
    for title in ['Acknowledged fixture','Rejected fixture']:
        page.get_by_placeholder('Add a task').fill(title)
        click('Add')
    expect(page.get_by_text('First workspace only',exact=False)).to_be_visible()
    expect(page.get_by_text('Acknowledged fixture',exact=True)).to_be_visible()
    page.get_by_label('Workspace',exact=True).select_option('two')
    expect(page.get_by_text('First workspace only',exact=False)).to_have_count(0)
    expect(page.get_by_text('Acknowledged fixture',exact=True)).to_have_count(0)
    page.get_by_label('Workspace',exact=True).select_option('one')
    expect(page.get_by_text('First workspace only',exact=False)).to_be_visible()
    click('Discard')
    click('Gai')
    for width,height in [(320,650),(390,844),(1280,800),(390,470),(375,812)]:
        page.set_viewport_size(dict(width=width,height=height))
        page.evaluate("document.activeElement.blur()")
        page.wait_for_timeout(140)
        if os.getenv("CHAT_VIEW"): page.screenshot(path="../rest"+str(width)+".png")
        page.get_by_label('Message Gai').focus()
        page.wait_for_timeout(130)
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        box=page.locator('.composer').bounding_box()
        dock=page.locator('.dock').bounding_box() if width<920 else None
        assert box['y']+box['height']<=(dock['y'] if dock else height), (width,box,dock)
        if os.getenv('CHAT_VIEW'): page.screenshot(path='../view'+str(width)+'.png')
    if os.getenv('TEST_AI'):
        message=page.get_by_label('Message Gai')
        toggle=page.get_by_role('switch',name='AI mode')
        for width in (320,390):
            page.set_viewport_size(dict(width=width,height=760))
            message.fill('Keep my draft')
            page.evaluate('''() => {
              Object.defineProperty(visualViewport,'height',{configurable:true,value:315})
              Object.defineProperty(visualViewport,'offsetTop',{configurable:true,value:41})
              visualViewport.dispatchEvent(new Event('resize'))
            }''')
            expect(page.locator('.chatRoom.typing')).to_be_visible()
            for checked in (True,False):
                if checked:page.once('dialog',lambda d:d.accept())
                toggle.tap()
                expect(toggle).to_have_attribute("aria-checked",str(checked).lower())
                expect(message).to_have_value('Keep my draft')
                expect(message).to_be_focused()
                for item in (toggle,message):
                    box=item.bounding_box()
                    assert box['y']>=41 and box['y']+box['height']<=356,box
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            page.evaluate('''() => {
              delete visualViewport.height
              delete visualViewport.offsetTop
              visualViewport.dispatchEvent(new Event('scroll'))
            }''')
            expect(page.locator('.chatRoom.typing')).to_have_count(0)
        message.fill('')
        page.set_viewport_size(dict(width=375,height=812))
        assert not prompts
    page.locator('.tools > summary').click()
    ask('summary')
    expect(page.locator(".mine")).to_have_text("summary")
    expect(page.locator(".composer")).to_be_in_viewport()
    expect(page.get_by_text('Request history (0)')).to_be_visible()
    page.get_by_label('Save requests', exact=False).check()
    if os.getenv('TEST_AI'):
        ask('I feel tired after a fictional hike')
        ask('Any advice?')
        expect(page.get_by_text('Request history (0)')).to_be_visible()
        page.once('dialog',lambda d:d.accept())
        toggle.click()
        page.get_by_label('Sol for next AI request').click()
        page.get_by_label('Message Gai').fill('Draft only')
        page.set_viewport_size(dict(width=320,height=760))
        page.emulate_media(color_scheme='dark')
        click('Review AI')
        dialog=page.get_by_role('dialog',name='Review this AI request')
        expect(dialog.locator('pre')).to_have_text('Draft only')
        assert not prompts
        assert dialog.evaluate('d=>d.scrollWidth<=d.clientWidth')
        dialog.get_by_text('Edit message').click()
        click('Review AI')
        dialog.get_by_text('Cancel',exact=True).click()
        expect(page.get_by_label('Message Gai')).to_have_value('Draft only')
        expect(toggle).to_have_attribute('aria-checked','true')
        page.get_by_role('button',name='Send to AI').evaluate('(b)=>{b.click();b.click()}')
        expect(page.get_by_role('status')).to_contain_text('Draft only')
        assert len(prompts) == 1 and prompts[0]['message'] == 'Draft only'
        assert set(prompts[0]) == {'message','rid','workspace'}
        click('Cancel')
        click('Request history (1)')
        click('Forget')
        click('Request history (0)')
    if os.getenv('TEST_MEMORY'):
        click('Saved memory · across devices')
        note = page.get_by_label('Memory note')
        note.fill('Prefer mornings')
        click('Save memory')
        expect(note).to_have_value('Prefer mornings')
        expect(page.get_by_text('Delete memory')).to_be_enabled()
        page.context.set_offline(True)
        expect(note).to_be_disabled()
        page.context.set_offline(False)
        expect(note).to_have_value('Prefer mornings')
        note.fill('Evenings')
        click('Save memory')
        expect(page.get_by_text('Delete memory')).to_be_enabled()
        page.get_by_label('Use my evening preference',exact=False).check()
        ask('What context are you using?')
        expect(page.get_by_role('status')).to_contain_text('You chose evenings')
        click('Stop using evening preference')
        ask('What context are you using?')
        expect(page.get_by_role('status')).to_contain_text('No time preference selected')
        if os.getenv('TEST_AI'):
            expect(toggle).to_have_attribute('aria-checked','true')
            page.get_by_label('Share this saved note',exact=False).check()
            page.get_by_label('Message Gai').fill('Suggest')
            page.set_viewport_size(dict(width=1280,height=820))
            click('Review AI')
            expect(dialog.locator('pre')).to_have_text(['Suggest','Evenings'])
            click('Send to AI')
            click('Cancel')
            assert prompts[-1]['memory'] == '8' and 'Evenings' not in str(prompts)
            expect(toggle).to_have_attribute('aria-checked','true')
            page.get_by_label('Message Gai').fill('Budget fixture')

            click('Send to AI')
            expect(page.get_by_role('status')).to_contain_text('spending limit')
            assert len(prompts)==3 and 'memory' not in prompts[-1]
            page.set_viewport_size(dict(width=320,height=760))
            expect(toggle).to_have_attribute('aria-checked','true')
            page.get_by_label('Message Gai').fill('How to prepare?')
            page.get_by_label('Sol for next AI request').tap()
            page.get_by_role('button',name='Review AI',exact=True).tap()
            expect(dialog.locator('pre')).to_have_text('How to prepare?')
            dialog.get_by_text('Cancel',exact=True).click()
            assert len(prompts)==3
            toggle.click()
            page.set_viewport_size(dict(width=375,height=812))
            click('Request history (1)')
            click('Forget')
            click('Request history (0)')
        else:
            use=page.get_by_label('Use my evening preference',exact=False)
            expect(use).not_to_be_checked()
            use.check()
            expect(page.locator('.focus')).to_contain_text('evening')
            assert not prompts and not writes
            for width in (320,390,1300):
                page.set_viewport_size(dict(width=width,height=844))
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                if width==390 and os.getenv('PREVIEW_DIR'):
                    page.screenshot(path=os.path.join(os.environ['PREVIEW_DIR'],'gai-review.png'),full_page=True)
            page.set_viewport_size(dict(width=375,height=812))
            notes['one']=dict(note='Newer revision',revision='changed')
            note.fill('Stale edit')
            expect(use).to_have_count(0)
            click('Save memory')
            expect(page.get_by_text('Memory changed',exact=False)).to_be_visible()
            click('Refresh memory')
            expect(note).to_have_value('Newer revision')
            page.get_by_label('Workspace',exact=True).select_option('two')
            expect(page.get_by_text('Saved memory · across devices')).to_have_count(0)
            ask('What do you remember about me?')
            expect(page.get_by_role('status')).to_contain_text('verified workspace')
            page.get_by_label('Workspace',exact=True).select_option('one')
            click('Saved memory · across devices')
            expect(note).to_have_value('Newer revision')
            assert not prompts
            consent=page.get_by_label('Save requests',exact=False)
            expect(consent).not_to_be_checked()
            consent.check()
        page.once('dialog', lambda dialog: dialog.accept())
        click('Delete memory')
        expect(note).to_have_value('')
        assert notes['one']['note'] is None
        page.set_viewport_size(dict(width=320,height=760))
        page.emulate_media(color_scheme='dark')
        before=len(prompts)
        ask('Remember that I study best in mornings')
        pref=page.get_by_label('Time preference')
        expect(pref).to_have_value('I study best in mornings')
        pref.fill('I study best in evenings')
        click('Cancel review')
        assert notes['one']['note'] is None
        ask('Remember that I study best in mornings')
        pref.fill('I study best in evenings')
        click('Confirm save across devices')
        expect(page.get_by_text('Memory saved.',exact=True)).to_be_visible()
        click('Close review')
        assert notes['one']['note']=='I study best in evenings'
        ask('What do you remember about me?')
        expect(page.locator('.memory blockquote')).to_have_text('I study best in evenings')
        click('Close review')
        ask('Forget that preference')
        expect(page.get_by_text('Confirm removal across devices')).to_be_visible()
        notes['one']=dict(note='Different fixture note',revision='55')
        click('Confirm removal across devices')
        expect(page.get_by_text('Memory changed',exact=False)).to_be_visible()
        click('Close review')
        ask('Forget that preference')
        expect(page.get_by_text('I can’t isolate',exact=False)).to_be_visible()
        expect(page.get_by_text('Confirm removal across devices')).to_have_count(0)
        click('Cancel review')
        ask('Remember mornings')
        expect(page.get_by_text('You already have a note',exact=False)).to_be_visible()
        click('Cancel review')
        assert notes['one']['note']=='Different fixture note'
        notes['one']=dict(note='Prefer evenings',revision='56')
        ask('Forget that preference')
        click('Confirm removal across devices')
        expect(page.get_by_text('Memory deleted.',exact=True)).to_be_visible()
        click('Close review')
        assert notes['one']['note'] is None
        page.context.set_offline(True)
        ask('Remember mornings')
        expect(page.get_by_text('Offline. Reconnect',exact=False)).to_be_visible()
        expect(page.get_by_text('Confirm save across devices')).to_have_count(0)
        click('Cancel review')
        page.context.set_offline(False)
        assert len(prompts)==before
        page.get_by_role('button',name='Memory',exact=True).click()
        expect(page.get_by_text('Request history (0)')).to_be_visible()
    ask('create goal Never save')
    page.get_by_label('Goal title',exact=True).fill('Edited preview')
    click('Cancel')
    ask('add task Wrong workspace')
    page.get_by_label('Workspace',exact=True).select_option('two')
    expect(page.get_by_text('Confirm creation')).to_have_count(0)
    page.locator('.tools > summary').click()
    expect(page.get_by_text('Request history (0)')).to_be_visible()
    # Workspace switches reset the tools menu.
    assert not writes
    page.get_by_label('Save requests', exact=False).check()
    ask('add task Read book tomorrow')
    expect(page.get_by_label('Task title')).to_have_value('Read book')
    assert page.get_by_label('Due',exact=True).input_value()
    page.get_by_label('Due',exact=True).fill('2031-05-06')
    page.get_by_label('Priority').select_option('High')
    page.get_by_label('Goal and project').select_option(label='Fitness / Sprint')
    page.get_by_text('Confirm creation',exact=True).evaluate('(button)=>{button.click();button.click()}')
    expect(page.get_by_text('Queued for sync.', exact=False)).to_be_visible()
    expect(page.get_by_text('High · 2031-05-06')).to_be_visible()
    page.wait_for_timeout(200)
    assert len({w['p_op_id'] for w in writes})==1
    assert writes and writes[0]['p_workspace_id'] == 'two'
    assert writes[0]['p_payload'] == dict(title='Read book',due='2031-05-06',priority='High',project_id='p')
    click('Tasks')
    expect(page.get_by_text('Read book', exact=True)).to_be_visible()
    page.reload()
    expect(page.get_by_label('Workspace',exact=True)).to_have_value('two')
    page.get_by_label('Workspace',exact=True).select_option('one')
    click('Gai')
    page.locator('.tools > summary').click()
    click('Request history (2)')
    click('Clear history')
    expect(page.get_by_text('Request history (0)')).to_be_visible()
    page.get_by_label('Workspace',exact=True).select_option('two')
    page.locator(".tools > summary").click()
    click('Request history (1)')
    expect(page.get_by_text('add task Read book tomorrow', exact=True)).to_be_visible()
    click('Reuse')
    expect(page.get_by_label('Message Gai')).to_have_value('add task Read book tomorrow')
    click('Forget')
    expect(page.get_by_text('Request history (0)')).to_be_visible()
    if os.getenv('TEST_AGENDA'):
        click('Agenda')
        click('Manage habits')
        page.get_by_label('Habit name').fill('Walk')
        click('Add habit')
        page.get_by_label('Walk').click()
        expect(page.get_by_label('Walk')).to_be_checked()
        expect(page.get_by_text('Current streak 1', exact=False)).to_be_visible()
        click('New event')
        page.get_by_label('Event name').fill('Call')
        page.get_by_label('Repeat',exact=True).select_option('daily')
        click('Add event')
        expect(page.get_by_text('Call',exact=False).first).to_be_visible()
        page.get_by_label('Event name').fill('Review')
        click('Add event')
        expect(page.get_by_text('· Overlap', exact=True)).to_have_count(2)
        page.get_by_role('button',name='Next day').click()
        expect(page.get_by_text('· Overlap', exact=True)).to_have_count(0)
        expect(page.get_by_text('Call',exact=False).first).to_be_visible()
        click('Export workspace')
        with page.expect_download() as dl:
            click('Download workspace JSON')
        snapshot = json.loads(dl.value.path().read_text())
        assert len(snapshot['workspaces']) == 1
        tables = snapshot['workspaces'][0]['tables']
        assert all(r['workspace_id']=='two' for table in tables.values() for r in table)
        assert len(tables['events']) == 2 and tables['habit_logs'][0]['done']
        assert 'Evenings' not in str(snapshot)
        click('Gai')
        expect(page.get_by_text('· Overlap', exact=True)).to_have_count(2)
        page.get_by_label('Workspace',exact=True).select_option('one')
        click('Agenda')
        expect(page.get_by_role('heading', name='Today')).to_be_visible()
        expect(page.get_by_text('Walk')).to_have_count(0)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    if os.getenv('TEST_CALENDAR'):
        count = len(prompts),{json.dumps(w,sort_keys=True) for w in writes}
        click('Gai')
        expect(page.get_by_text('Google Calendar · Read only')).to_have_count(0)
        click('Agenda')
        click('Google Calendar · Read only · Disconnected')
        click('Connect Calendar')
        expect(page.get_by_text('Choose the verified Google account used for Life OS.')).to_be_visible()
        expect(page.get_by_text('private-fixture')).to_have_count(0)
        assert calendar==['begin','finish']
        click('Connect Calendar')
        expect(page.get_by_label('Owned calendar')).to_have_count(0)
        preview_day=page.get_by_label('Calendar preview day').input_value()
        assert preview_day=='2027-01-04'
        expect(page.get_by_text('Primary calendar · Africa/Accra',exact=False)).to_be_visible()
        for width in (320,390,1280,375):
            page.set_viewport_size(dict(width=width,height=812))
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert calendar==['begin','finish','begin','finish']
        click('Preview day · Ghana time')
        expect(page.locator('summary').filter(has_text='Google Calendar')).to_contain_text('Preview unavailable')
        expect(page.get_by_text('Calendar sign-in succeeded',exact=False)).to_be_visible()
        expect(page.get_by_text('private-fixture',exact=False)).to_have_count(0)
        click('Preview day · Ghana time')
        expect(page.locator('summary').filter(has_text='Google Calendar')).to_contain_text('Preview loaded')
        expect(page.get_by_text('<img> Day off')).to_be_visible()
        expect(page.locator('p').filter(has_text='<img> Day off')).to_contain_text('All day')
        expect(page.locator('p').filter(has_text='Fixture meeting')).to_contain_text('08:00')
        expect(page.locator('p').filter(has_text='Over midnight')).to_contain_text('23:30')
        expect(page.locator('p').filter(has_text='Over midnight')).to_contain_text('00:30')
        expect(page.get_by_text('Ended yesterday')).to_have_count(0)
        expect(page.get_by_text('Fixture meeting')).to_be_visible()
        click('Agenda')
        expect(page.get_by_text('Fixture meeting')).to_be_visible()
        click('Disconnect Calendar')
        expect(page.get_by_text('Calendar access revoked.')).to_be_visible()
        expect(page.get_by_text('Fixture meeting')).to_have_count(0)
        page.get_by_label('Workspace',exact=True).select_option('two')
        expect(page.get_by_text('Google Calendar · Read only')).to_have_count(0)
        page.get_by_label('Workspace',exact=True).select_option('one')
        assert calendar==['begin','finish','begin','finish','events','events','disconnect'] and not mail
        assert count==(len(prompts),{json.dumps(w,sort_keys=True) for w in writes})
    if os.getenv('TEST_SEARCH'):
        click('Gai')
        click('Web search')
        count = len(prompts),len(mail),len(calendar)
        page.get_by_label('Web query').fill('sample search')
        assert not searches
        click('Search web')
        expect(page.get_by_text('<img> Source')).to_be_visible()
        expect(page.get_by_role('link',name='Fixture link')).to_have_attribute('href','https://source.invalid/')
        assert searches==['sample search']
        assert count==(len(prompts),len(mail),len(calendar))
        assert page.locator('article img').count()==0
    elif not os.getenv('TEST_CALENDAR'):
        click('Gai')
        expect(page.get_by_text('Web search',exact=True)).to_have_count(0)
        expect(page.get_by_text('Google Calendar · Read only')).to_have_count(0)
    if os.getenv('TEST_MAIL'):
        count = len(prompts)
        click('Gmail')
        expect(page.get_by_role('button',name='Connect Gmail')).to_be_disabled()
        page.get_by_label('Allow a Personal session',exact=False).check()
        click('Connect Gmail')
        expect(page.get_by_text('Request canceled',exact=False)).to_be_visible()
        assert mail == ['begin']
        click('Connect Gmail')
        page.get_by_label('Search Gmail').fill('test')
        click('Search')
        expect(page.get_by_text('Fixture subject')).to_be_visible()
        assert mail[-1]=='search'
        click('Preview')
        expect(page.get_by_text('<img src=x> Fixture text')).to_be_visible()
        assert page.locator('blockquote img').count()==0
        click('Disconnect Gmail')
        expect(page.get_by_text('Access revoked.')).to_be_visible()
        assert mail==['begin','begin','finish','search','preview','disconnect']
        assert len(prompts)==count
        expect(page.get_by_text('Fixture subject')).to_have_count(0)
    else:
        expect(page.get_by_text('Gmail',exact=True)).to_have_count(0)
    if os.getenv('TEST_AI'):
        page.clock.set_fixed_time('2027-01-01T00:15:00Z')
        click('Gai')
        click('Talk')
        if toggle.get_attribute('aria-checked')=='false':
            page.once('dialog',lambda d:d.accept())
            toggle.click()
        page.set_viewport_size(dict(width=320,height=720))
        context_button=page.locator('.modeLine > button').filter(has_text='Context')
        context_button.click()
        panel=page.get_by_role('dialog',name='Chat context')
        panel.locator('select').select_option('6')
        panel.get_by_text('Done').click()
        expected=[]
        for question in ['Google calendar is connected','Why?','What about that?','Tell me more','I feel tired and need advice']:
            n=len(prompts)
            message.fill(question)
            click('Send to AI')
            answer='Fixture response '+str(n+1)
            expect(page.get_by_role('status')).to_contain_text(answer)
            assert prompts[-1].get('context',[])==expected[-6:]
            expected.extend([dict(role='user',content=question),dict(role='assistant',content=answer)])
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        context_button.click()
        panel.get_by_text('Clear context').click()
        panel.get_by_text('Done').click()
        message.fill('Any ideas?')
        click('Send to AI')
        expect(page.get_by_role('status')).to_contain_text('Fixture response '+str(n+2))
        assert 'context' not in prompts[-1]
        page.get_by_label('Workspace',exact=True).select_option('two')
        expect(context_button).to_have_count(0)
        page.get_by_label('Workspace',exact=True).select_option('one')
        expect(context_button).to_have_text('Context 0/6')
        context_button.click()
        panel.locator('select').select_option('0')
        panel.get_by_text('Done').click()
        message.fill('Fixture interruption')
        click('Send to AI')
        expect(page.get_by_role('status')).to_contain_text('stopped before finishing')
        before=len(prompts),len(writes)
        ask('why')
        expect(page.get_by_role('status')).to_contain_text('didn’t retry or switch')
        expect(page.get_by_text('private-fixture',exact=False)).to_have_count(0)
        ask('Design a weekly schedule as tasks and suggest healthy habits. I have pottery tomorrow at 8am')
        proposals=page.locator('.proposal')
        expect(proposals).to_have_count(9)
        expect(proposals.first.locator('textarea')).to_have_value('pottery at 8am')
        expect(proposals.first.locator('[type=date]')).to_have_value('2027-01-02')
        expect(proposals.last.get_by_label('Repeat')).to_have_value('')
        expect(proposals.locator('input:checked')).to_have_count(0)
        page.once('dialog',lambda d:d.accept())
        click('Discard all')
        click('Talk')
        assert before==(len(prompts),len(writes))
        ask('my bank balance')
        message.fill('I have several plans: laundry tomorrow, clothes shopping Sunday, pharmacy work starts Monday Jan 4, TA duties resume Jan 8')
        click('Send to AI')
        expect(page.get_by_role('status')).to_contain_text('invented trip')
        message.fill("Let's make them into tasks")
        click('Ask')
        rows=page.locator('.proposal')
        expect(rows).to_have_count(4)
        assert rows.locator('textarea').evaluate_all('els=>els.map(e=>e.value)')==['laundry','clothes shopping','pharmacy work starts','TA duties resume']
        assert rows.locator('[type=date]').evaluate_all('els=>els.map(e=>e.value)')==['2027-01-02','2027-01-03','2027-01-04','2027-01-08']
        expect(rows.locator('input:checked')).to_have_count(0)
        rows.first.locator('textarea').fill('Wash clothes')
        page.once('dialog',lambda d:d.accept())
        click('Discard all')
        click('Talk')
        message.fill('add those')
        click('Ask')
        expect(page.get_by_role('status')).to_contain_text('fresh list')
        expect(rows).to_have_count(0)
        toggle.click()
        ask('Paint tomorrow; Walk Sunday')
        ask('start over')
        ask('make these tasks')
        expect(page.get_by_role('status')).to_contain_text('fresh list')
        expect(rows).to_have_count(0)
        ask('Paint tomorrow; Walk Sunday')
        ask('add those')
        expect(rows).to_have_count(2)
        assert (len(prompts),len(writes))==(before[0]+1,before[1])
    # Verify the PWA navigation fallback never consumes the popup callback.
    pwa = browser.new_page(service_workers='allow')
    pwa.context.route('**/*', lambda route: route.continue_() if route.request.url.startswith('http://127.0.0.1:4174/') else route.abort())
    pwa.goto('http://127.0.0.1:4174/')
    pwa.wait_for_function('navigator.serviceWorker.controller !== null',timeout=10000)
    pwa.goto('http://127.0.0.1:4174/mail-return.html?code=fictional&state=test')
    expect(pwa.get_by_text('Return to Life OS.',exact=False)).to_be_visible()
    assert pwa.url.endswith('/mail-return.html')
    pwa.goto('http://127.0.0.1:4174/calendar-return.html?code=fictional&state=test')
    expect(pwa.get_by_text('Return to Life OS.',exact=False)).to_be_visible()
    assert pwa.url.endswith('/calendar-return.html')
    print('Fixture smoke passed')
    browser.close()
