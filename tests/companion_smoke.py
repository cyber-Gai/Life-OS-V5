"""Two isolated browser contexts. Only synthetic storage and no external requests."""
import os
from playwright.sync_api import sync_playwright,expect

row={'revision':None,'turns':[]}
calls=[]
def handle(r):
    url=r.request.url
    if url.startswith('http://127.0.0.1:4174/'):return r.continue_()
    if not url.startswith('https://fixture.invalid/'):return r.abort()
    if '/auth/v1/logout' in url:return r.fulfill(status=204)
    if url.endswith('/ensure_default_workspaces'):
        return r.fulfill(json=[dict(id='one',name='Personal',kind='personal',owner_id='fixture'),dict(id='two',name='Other'),dict(id='three',name='Study',owner_id='fixture')])
    if '/gai_conversation?' in url:
        assert 'eq.one' in url
        return r.fulfill(json=[row] if row['revision'] else [])
    if url.endswith('/change_gai_conversation'):
        body=r.request.post_data_json
        calls.append(body)
        assert body['ws']=='one'
        if body['expected']!=row['revision']:return r.fulfill(status=409,json={})
        if body['operation']=='clear':row['turns']=[]
        else:row['turns'].append(dict(question=body['question'],answer=body['answer']))
        row['revision']=str(len(calls))
        return r.fulfill(json=row['revision'])
    if '/goals?' in url and 'eq.one' in url:
        return r.fulfill(json=[dict(id='g1',workspace_id='one',title='Read',status='active',version=1)])
    if '/goals?' in url and 'eq.three' in url:
        return r.fulfill(json=[dict(id='g',workspace_id='three',title='Practice',status='active',target_date='2020-01-01')])
    if r.request.method=='GET':return r.fulfill(json=[])
    raise AssertionError('Unexpected request')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    def start(width):
        p=browser.new_page(viewport=dict(width=width,height=812),service_workers='block',color_scheme='light')
        p.set_default_timeout(4500)
        p.context.route('**/*',handle)
        p.on('dialog',lambda d:d.accept())
        p.add_init_script("""localStorage.setItem('sb-fixture-auth-token',JSON.stringify({
        access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,
        user:{id:'fixture',email:'test@example.invalid'}}))""")
        p.goto('http://127.0.0.1:4174/')
        expect(p.locator('.today')).to_be_visible()
        p.emulate_media(color_scheme='dark')
        expect(p.locator('html')).to_have_attribute('data-theme','dark')
        p.locator('.profile summary').click()
        p.get_by_label('Appearance').select_option(label='Light')
        p.reload()
        expect(p.locator('html')).to_have_attribute('data-theme','light')
        p.locator('.profile summary').click()
        p.get_by_label('Appearance').select_option(label='Dark')
        p.locator('.profile summary').click()
        p.get_by_role('button',name='Talk to Gai').click()
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        p.screenshot(path='../companion'+str(width)+'.png')
        return p
    def resume(p):
        p.get_by_role('button',name='Memory',exact=True).click()
        p.get_by_text('Continue & save across devices').click()
        expect(p.locator('.chatNotice')).to_contain_text('Saving across devices')
    def ask(p,text):
        p.get_by_label('Message Gai').fill(text)
        p.get_by_role('button',name='Ask',exact=True).click()
        expect(p.get_by_label('Message Gai')).to_have_value('')
    a=start(320)
    ask(a,'All workspaces')
    panel=a.locator('.across')
    expect(panel).to_contain_text('No snapshot')
    expect(panel.get_by_role('button',name='Open Other')).to_have_count(0)
    panel.get_by_role('button',name='Open Study').click()
    expect(a.locator('.today')).to_be_visible()
    a.get_by_role('button',name='Talk to Gai').click()
    ask(a,'All workspaces')
    expect(panel).to_contain_text('1 goals')
    a.get_by_label('Workspace',exact=True).select_option('one')
    expect(a.get_by_label('Message Gai')).to_be_visible()
    ask(a,'What about the others?')
    expect(panel).to_contain_text('1 goals')
    assert a.evaluate('document.documentElement.scrollWidth<=innerWidth')
    ask(a,'Can you help me plan my week?')
    expect(a.get_by_role('status')).to_contain_text('Study · 1 goal')
    expect(a.get_by_role('status')).not_to_contain_text('Practice')
    expect(a.get_by_role('status')).not_to_contain_text('Other ·')
    ask(a,'summary')
    assert not calls
    resume(a)
    a.context.set_offline(True)
    ask(a,'Plan my week')
    expect(a.get_by_role('status')).to_contain_text('Offline')
    expect(a.get_by_role('status')).not_to_contain_text('Consider 30 minutes')
    ask(a,'Hey Gai')
    expect(a.get_by_role('status')).to_contain_text('How’s your day')
    ask(a,'I’m exhausted')
    ask(a,'One small idea')
    expect(a.get_by_role('status')).to_contain_text('energy')
    ask(a,'Like what?')
    expect(a.get_by_role('status')).to_contain_text('five minutes')
    ask(a,'Remember this for me')
    expect(a.get_by_role('status')).to_contain_text('haven’t changed')
    assert not calls
    a.context.set_offline(False)
    ask(a,'show my tasks')
    assert len(calls)==1 and len(row['turns'])==1
    b=start(1280)
    resume(b)
    expect(b.locator('.mine')).to_have_text('show my tasks')
    ask(b,'What did I ask?')
    expect(b.get_by_role('status')).to_contain_text('show my tasks')
    assert len(calls)==1
    ask(b,'Can we talk?')
    ask(b,'Just listen')
    ask(b,'My afternoon was complicated')
    expect(b.get_by_role('status')).to_contain_text('understood')
    expect(b.get_by_role('status').get_by_role('button')).to_have_count(0)
    ask(b,'Delete all tasks')
    expect(b.get_by_role('status')).to_contain_text('Nothing changed')
    assert len(calls)==1
    ask(b,'create goal Read')
    expect(b.get_by_label('Goal title')).to_be_visible()
    b.get_by_role('button',name='Cancel',exact=True).click()
    ask(a,'summary')
    expect(a.locator('.chatNotice')).to_contain_text('Sync paused')
    resume(a)
    expect(a.locator('.mine')).to_have_text(['show my tasks','create goal Read'])
    expect(a.get_by_label('Goal title')).to_have_count(0)
    a.get_by_text('Pick up where we left off').click()
    a.get_by_role('button',name='Ask',exact=True).click()
    recap=a.get_by_role('region',name='Pick up where we left off')
    expect(recap).to_contain_text('Open goals · Read')
    assert len(calls)==3
    a.context.set_offline(True)
    expect(recap).to_contain_text('Reconnect')
    expect(recap.get_by_text('Open goals · Read')).to_have_count(0)
    a.context.set_offline(False)
    recap.get_by_text('Dismiss recap').click()
    ask(a,'I finished it')
    expect(a.locator('.finishTasks')).to_have_count(0)
    a.get_by_role('button',name='Memory',exact=True).click()
    a.get_by_text('Erase saved chat').click()
    expect(a.locator('.chatNotice')).to_contain_text('erased')
    assert not row['turns']
    a.get_by_label('Save requests',exact=False).check()
    ask(a,'create goal Read')
    a.get_by_role('button',name='Cancel',exact=True).click()
    a.reload()
    a.get_by_role('button',name='Talk to Gai').click()
    a.get_by_role('button',name='Memory',exact=True).click()
    expect(a.get_by_label('Save requests',exact=False)).not_to_be_checked()
    a.get_by_text('Request history (1)').click()
    a.get_by_text('Recap device history').click()
    expect(recap).to_contain_text('Open goals · Read')
    expect(a.get_by_label('Goal title')).to_have_count(0)
    assert not row['turns']
    a.get_by_label('Workspace',exact=True).select_option('two')
    expect(a.get_by_text('Continue & save across devices')).to_have_count(0)
    ask(a,'Recap')
    expect(recap).to_have_count(0)
    ask(b,'Remember mornings')
    expect(b.get_by_label('Time preference')).to_be_visible()
    b.locator('.profile summary').click()
    b.get_by_role('button',name='Sign out',exact=True).click()
    expect(b.get_by_text('Sign in with Google')).to_be_visible()
    expect(b.get_by_label('Time preference')).to_have_count(0)
    browser.close()
    print('Theme persistence, opt-in, continuation, stale save, no action replay and erase passed')
