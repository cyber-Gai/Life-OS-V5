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
    browser.close()
    print('processed test disabled, reminders available')
