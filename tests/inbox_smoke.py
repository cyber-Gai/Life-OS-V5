"""Loopback-only synthetic workspace test. Never send requests to an external service."""
import os
from urllib.parse import urlparse,parse_qs
notes={}
from playwright.sync_api import sync_playwright,expect
writes=[]
ai_calls=[]
unexpected=[]
spaces=[dict(id='one',owner_id='fixture',name='Personal',kind='personal'),
        dict(id='two',owner_id='fixture',name='Studies',kind='academic'),
        dict(id='other',owner_id='another',name='Guest',kind='academic')]
def handle(r):
    url=urlparse(r.request.url)
    if url.netloc=='127.0.0.1:4174':
        return r.continue_()
    if url.netloc=='fixture.invalid':
        if url.path.endswith('/private_thoughts'):
            q=parse_qs(url.query)
            if r.request.method=='POST':
                row=r.request.post_data_json
                assert row['actor']=='fixture' and row['workspace_id'] in ('one','two')
                assert row['id'] not in notes
                notes[row['id']]=dict(**row,revision='first',created_at='2027-01-01T12:00:00Z')
                return r.fulfill(json={'id':row['id']})
            assert q['actor']==['eq.fixture']
            rows=[row for row in notes.values() if 'eq.'+row['workspace_id']==q['workspace_id'][0]]
            if r.request.method=='GET':return r.fulfill(json=rows)
            row=next(a for a in rows if q['id']==['eq.'+a['id']])
            if q['revision']!=['eq.'+row['revision']]:return r.fulfill(json=[])
            if r.request.method=='PATCH':
                assert list(r.request.post_data_json)==['body']
                row.update(**r.request.post_data_json,revision='edited')
            elif r.request.method=='DELETE':del notes[row['id']]
            else:raise AssertionError('Unexpected method')
            return r.fulfill(json=[row])
        if url.path.endswith('/functions/v1/gai') and os.getenv('TEST_ORGANIZE'):
            body=r.request.post_data_json
            ai_calls.append(body)
            if len(ai_calls)==1:
                return r.fulfill(json={'items':[dict(kind='Task',quote='invented',destination='other')]})
            return r.fulfill(json={'items':[dict(kind='Task',quote='Pack maps tomorrow'),dict(kind='Expense',quote='I spent GHS 8 today'),dict(kind='Idea',quote='Start a club')]})
        if url.path.endswith('ensure_default_workspaces'):
            return r.fulfill(json=spaces)
        if url.path.endswith('apply_mutation'):
            writes.append(r.request.post_data_json)
            return r.fulfill(json=dict(status='applied',version=1))
        if r.request.method=='GET' and url.path.split('/')[-1] in ['tasks','projects','milestones','goals','habits','habit_logs','events']:
            if url.path.endswith('tasks') and 'eq.two' in url.query:
                return r.fulfill(json=[dict(id='local',workspace_id='two',title='Other private title',done=False,priority='Low',due='2020-01-01',version=1)])
            if url.path.endswith('projects') and 'eq.one' in url.query:
                return r.fulfill(json=[dict(id='trip',workspace_id='one',title='Trail weekend',version=1,status='active')])
            return r.fulfill(json=[])
    unexpected.append(url.path)
    r.abort()

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    p=b.new_page(timezone_id='America/Los_Angeles',service_workers='block',viewport=dict(width=390,height=862))
    p.clock.set_fixed_time('2027-01-04T00:15:00Z')
    p.context.route('**/*',handle)
    p.set_default_timeout(5000)
    p.add_init_script("""localStorage.setItem('sb-fixture-auth-token',JSON.stringify({
      access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,
      user:{id:'fixture',email:'test@example.invalid'}}))""")
    p.goto('http://127.0.0.1:4174/')
    def click(name):
        p.get_by_role('button',name=name,exact=True).click()
    click('Gai')
    p.get_by_role('button',name='Actions',exact=True).click()
    text=p.get_by_label('Brain dump')
    if os.getenv('TEST_ORGANIZE'):
        text.fill('Transaction ID: 1234567890')
        click('Organize with AI')
        expect(p.locator('.organizer')).to_contain_text('Possible private')
        click('Cancel')
        message='Pack maps tomorrow\nI spent GHS 8 today\nStart a club'
        text.fill(message)
        click('Organize with AI')
        expect(p.locator('.organizer blockquote')).to_have_text(message)
        click('Cancel')
        assert not ai_calls
        for n in range(2):
            click('Organize with AI')
            p.get_by_label('I checked this text',exact=False).check()
            expect(p.get_by_role('button',name='Send once to Luna')).to_be_disabled()
            p.get_by_label('I also approve',exact=False).check()
            if not n:
                p.get_by_label('Use Sol once',exact=False).check()
                click('Send once to Sol')
                expect(text).to_have_value(message)
                expect(p.locator('.captureBox [role=alert]')).to_contain_text('safely organize')
            else:
                if os.getenv('PREVIEW_DIR'):
                    p.screenshot(path=os.path.join(os.environ['PREVIEW_DIR'],'organize.png'))
                click('Send once to Luna')
        proposals=p.locator('.proposal')
        expect(proposals).to_have_count(3)
        assert len(ai_calls)==2 and ai_calls[0]['sol'] and not writes
        assert set(ai_calls[1])=={'message','workspace','rid','finance','organize'} and ai_calls[1]['message']==message
        expect(proposals.first.get_by_label('Item workspace')).to_have_value('')
        expect(proposals.nth(1).get_by_label('Item workspace')).to_have_value('one')
        expect(proposals.last).to_contain_text('Session only')
        p.once('dialog',lambda d:d.accept())
        proposals.first.get_by_label('Item workspace').select_option('two')
        expect(proposals.first.get_by_role('checkbox')).not_to_be_checked()
        assert not writes
        p.once('dialog',lambda d:d.accept())
        click('Discard all')
    else:
        expect(p.get_by_role('button',name='Organize with AI')).to_have_count(0)
    text.fill('Task: Pack the trail map tomorrow\nEvent: Meet the group today 08:00\nIdea: Start a walking club')
    text.blur()
    p.evaluate('document.fonts.ready')
    for w in (320,390,1360):
        p.set_viewport_size(dict(width=w,height=880))
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        if w>320 and os.getenv('PREVIEW_DIR'):
            p.screenshot(path=os.path.join(os.environ['PREVIEW_DIR'],f'inbox-{w}.png'))
    p.set_viewport_size(dict(width=390,height=862))
    click('Review lines')
    dest=p.get_by_label('Default for new lines',exact=True)
    expect(dest.locator('option')).to_have_count(2)
    dest.select_option('two')
    items=p.locator('.proposal')
    expect(items).to_have_count(3)
    items.nth(0).get_by_role('checkbox').check()
    items.nth(0).get_by_label('Title').fill('Pack the trail maps')
    expect(items.nth(0).get_by_role('checkbox')).not_to_be_checked()
    items.nth(0).get_by_role('checkbox').check()
    route=items.nth(1).get_by_label('Item workspace')
    expect(route).to_have_value('one')
    p.once('dialog',lambda d:d.dismiss())
    route.select_option('two')
    expect(route).to_have_value('one')
    p.once('dialog',lambda d:d.accept())
    route.select_option('two')
    expect(items.first.get_by_label('Item workspace')).to_have_value('one')
    items.nth(1).locator('summary').click()
    expect(items.nth(1).get_by_label('Date')).to_have_value('2027-01-04')
    expect(items.nth(1).get_by_label('Start')).to_have_value('08:00')
    expect(items.nth(1)).to_contain_text('Africa/Accra')
    items.nth(1).get_by_label('Minutes').fill('30')
    items.nth(1).locator('summary').click()
    items.nth(1).get_by_role('checkbox').check()
    for width in [320,390]:
        p.set_viewport_size(dict(width=width,height=862))
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    expect(items.nth(2).get_by_role('checkbox')).to_have_count(0)
    p.locator('legend').evaluate("el=>el.scrollIntoView({block:'start'})")
    if os.getenv('PREVIEW_DIR'):
        p.screenshot(path=os.path.join(os.environ['PREVIEW_DIR'],'mixed-review.png'))
    p.once('dialog',lambda d:d.dismiss())
    click('Confirm Personal · 1')
    assert not writes
    p.once('dialog',lambda d:d.accept())
    click('Confirm Personal · 1')
    expect(items).to_have_count(2)
    expect(p.get_by_text('Personal · Pack the trail maps — queued')).to_be_visible()
    p.once('dialog',lambda d:d.accept())
    click('Confirm Studies · 1')
    expect(items).to_have_count(1)
    expect(p.get_by_text('Studies · Meet the group — queued')).to_be_visible()
    click('Life')
    click('Review inbox · 1')
    expect(items).to_have_count(1)
    p.get_by_label('Workspace',exact=True).select_option('two')
    click('Talk')
    p.locator('.tools > summary').click()
    expect(p.locator('.focus')).to_contain_text('Other private title')
    p.get_by_label('Workspace',exact=True).select_option('one')
    expect(p.locator('.nudge')).to_contain_text('Studies (1)')
    expect(p.get_by_text('Other private title',exact=False)).to_have_count(0)
    p.get_by_text('Workspace context',exact=True).click()
    p.locator('.guide').get_by_label('Studies',exact=False).uncheck()
    expect(p.get_by_text('Studies · Excluded')).to_be_visible()
    expect(p.locator('.nudge')).to_have_count(0)
    p.get_by_label('Workspace',exact=True).select_option('two')
    expect(items).to_have_count(0)
    p.get_by_label('Workspace',exact=True).select_option('one')
    expect(items).to_have_count(1)
    text.fill('Expense: GHS 5 Bus today')
    click('Review lines')
    money=items.last.get_by_label('Item workspace')
    expect(money).to_be_disabled()
    expect(money).to_have_value('one')
    expect(money.locator('option')).to_have_count(1)
    text.fill('Thought: A synthetic reflection')
    click('Review lines')
    expect(items.last).to_contain_text('Session only until saved')
    expect(items.last.get_by_role('checkbox')).to_have_count(0)
    assert not notes
    p.once('dialog',lambda d:d.dismiss())
    click('Save thought in Studies')
    assert not notes
    p.once('dialog',lambda d:d.accept())
    click('Save thought in Studies')
    expect(items).to_have_count(2)
    expect(items.first.get_by_label('Type')).to_have_value('Idea')
    p.once('dialog',lambda d:d.accept())
    click('Save idea in Personal')
    expect(items).to_have_count(1)
    assert len(notes)==2
    # Independent browser context with no shared device storage.
    second=b.new_page(viewport=dict(width=320,height=720),service_workers='block')
    second.context.route('**/*',handle)
    second.add_init_script("""localStorage.setItem('sb-fixture-auth-token',JSON.stringify({
      access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,
      user:{id:'fixture',email:'test@example.invalid'}}))""")
    second.goto('http://127.0.0.1:4174/')
    second.get_by_role('button',name='Life',exact=True).click()
    second.locator('.thoughts > button').first.click()
    expect(second.locator('.thoughts article')).to_contain_text('walking club')
    assert second.evaluate('document.documentElement.scrollWidth<=innerWidth')
    second.close()
    p.reload()
    click('Life')
    p.locator('.thoughts > button').first.click()
    expect(p.locator('.thoughts article')).to_have_count(1)
    expect(p.locator('.thoughts')).to_contain_text('walking club')
    expect(p.locator('.thoughts')).not_to_contain_text('synthetic reflection')
    p.get_by_label('Workspace',exact=True).select_option('two')
    p.locator('.thoughts > button').first.click()
    expect(p.locator('.thoughts')).to_contain_text('synthetic reflection')
    click('Edit')
    p.get_by_label('Edit entry').fill('Synthetic edit')
    click('Save changes')
    expect(p.locator('.thoughts article')).to_contain_text('Synthetic edit')
    p.set_viewport_size(dict(width=1280,height=810))
    p.reload()
    click('Life')
    p.locator('.thoughts > button').first.click()
    expect(p.locator('.thoughts article')).to_contain_text('Synthetic edit')
    p.once('dialog',lambda d:d.dismiss())
    click('Delete')
    assert len(notes)==2
    p.once('dialog',lambda d:d.accept())
    click('Delete')
    expect(p.locator('.thoughts article')).to_have_count(0)
    assert len(notes)==1
    p.set_viewport_size(dict(width=390,height=862))
    p.get_by_label('Workspace',exact=True).select_option('other')
    expect(p.locator('.thoughts')).to_have_count(0)
    p.get_by_label('Workspace',exact=True).select_option('one')
    click('Gai')
    p.get_by_role('button',name='Actions',exact=True).click()
    expect(text).to_be_visible()
    expect(items).to_have_count(0)
    event=next(w['p_payload'] for w in writes if w['p_entity']=='events')
    assert event['timezone']=='Africa/Accra' and event['starts_at']=='2027-01-04T08:00:00.000Z' and event['ends_at']=='2027-01-04T08:30:00.000Z'
    assert len(writes)==2 and {w['p_entity'] for w in writes}=={'tasks','events'}
    assert {w['p_entity']:w['p_workspace_id'] for w in writes}=={'tasks':'one','events':'two'} and not unexpected
    p.evaluate("""() => {
      const original=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(value,key){
        if(String(key).startsWith("m:") && value.payload?.title==="Blocked")
          throw new DOMException("Fixture storage failure","QuotaExceededError");
        return original.call(this,value,key);
      };
    }""")
    text.fill('Task: First\nTask: Blocked\nTask: Later')
    click('Review lines')
    for i in range(3):
        items.nth(i).get_by_role('checkbox').check()
    p.once('dialog',lambda d:d.accept())
    click('Confirm Personal · 3')
    expect(items).to_have_count(2)
    for result in ['First — queued','Blocked — queue unconfirmed','Later — skipped']:
        expect(p.get_by_text(result,exact=False)).to_be_visible()
    b.close()
    print('Inbox, cancellation, routing and isolation passed')
