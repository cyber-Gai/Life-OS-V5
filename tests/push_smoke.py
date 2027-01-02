"""Synthetic transition plans, isolated browser, fake labels only."""
import os
from playwright.sync_api import sync_playwright,expect
from urllib.parse import urlparse
writes=[]
calls=[]
def handle(r):
    url=urlparse(r.request.url)
    if url.netloc=='127.0.0.1:4174':return r.continue_()
    if url.netloc!='fixture.invalid':return r.abort()
    if url.path.endswith('/ensure_default_workspaces'):
        return r.fulfill(json=[dict(id=k,name=k.title(),kind=k,owner_id='fixture') for k in ['personal','academic','professional']]+[dict(id='guest',name='Guest',owner_id='different')])
    if url.path.endswith('/functions/v1/push'):
        if r.request.post_data_json['action']=='status':return r.fulfill(json={})
        if r.request.post_data_json['action']=='confirm':
            writes.append(r.request.post_data_json)
            return r.fulfill(json={})
        assert r.request.post_data_json=={'action':'ready'}
        return r.fulfill(json={'state':'processed'})
    if url.path.endswith('/functions/v1/gai'):
        calls.append(r.request.post_data_json)
        return r.fulfill(json={'labels':['study','work']})
    if url.path.endswith('/apply_mutation'):
        writes.append(r.request.post_data_json)
        return r.fulfill(json={'status':'applied','version':1})
    if r.request.method=='GET':return r.fulfill(json=[])
    raise AssertionError('Unexpected write')
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    page=browser.new_page(service_workers='block',viewport=dict(width=320,height=780),timezone_id='America/Los_Angeles',color_scheme='dark')
    page.clock.set_fixed_time('2027-01-01T00:20:00Z')
    page.set_default_timeout(4500)
    page.context.route('**/*',handle)
    page.add_init_script("""localStorage.setItem('sb-fixture-auth-token',JSON.stringify({
    access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,
    user:{id:'fixture',email:'test@example.invalid'}}))""")
    page.goto('http://127.0.0.1:4174/')
    def click(label):page.get_by_role('button',name=label,exact=True).click()
    click('Life')
    page.get_by_text('iPhone reminders · pilot').click()
    click('Check availability')
    expect(page.get_by_text('Test already processed.',exact=False)).to_be_visible()
    expect(page.get_by_role('button',name='Test once')).to_be_disabled()
    expect(page.get_by_role('button',name='Review reminder')).to_be_enabled()
    assert not writes
    page.evaluate('''()=>{
       Object.defineProperty(Notification,'permission',{value:'granted'});
       const original=window.matchMedia.bind(window);
       window.matchMedia=s=>s.includes('standalone')?{matches:true}:original(s);
       Object.defineProperty(navigator,'serviceWorker',{value:{getRegistration:async()=>({active:true,pushManager:{getSubscription:async()=>({endpoint:'https://web.push.apple.com/'+'x'.repeat(60)})}})}});
    }''')
    click('Check this device')
    expect(page.get_by_text('No alert sent.',exact=False)).to_be_visible()
    assert not writes
    click('Gai')
    page.get_by_label('Message Gai').fill('Remind me to pack tomorrow at 8am')
    click('Ask')
    expect(page.get_by_label('Reminder label')).to_have_value('pack')
    expect(page.locator('.latest input[type=datetime-local]')).to_have_value('2027-01-02T08:00')
    page.once('dialog',lambda d:d.dismiss())
    click('Confirm one reminder')
    assert not writes
    page.once('dialog',lambda d:d.accept())
    click('Confirm one reminder')
    expect(page.get_by_text('Queued once for',exact=False).first).to_be_visible()
    assert len(writes)==1 and set(writes[0])=={'endpoint','action','when'} and not calls
    click('Life')
    expect(page.get_by_text('2027-01-02 08:00 · pack',exact=False).first).to_be_attached()
    page.get_by_text('iPhone reminders · pilot').click()
    click('Check availability')
    page.get_by_text('Repeat for seven days',exact=False).click()
    page.get_by_label('Repeat time').fill('21:00')
    expect(page.get_by_role('button',name='Review repeated alerts')).to_be_disabled()
    page.get_by_label('Repeat time').fill('09:00')
    page.once('dialog',lambda d:d.dismiss())
    click('Review repeated alerts')
    assert len(writes)==1
    page.once('dialog',lambda d:d.accept())
    click('Review repeated alerts')
    expect(page.get_by_text('0 unsent.',exact=False)).to_be_visible()
    assert [w['when'] for w in writes[1:]]==[f'2027-01-0{i}T09:00' for i in range(1,8)]
    assert all(set(w)=={'endpoint','action','when'} for w in writes) and not calls
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    browser.close()
    print('processed test disabled, reminders available')
