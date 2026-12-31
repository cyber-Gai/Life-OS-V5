"""Loopback-only synthetic workspace test. Never send requests to an external service."""
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
writes=[]
unexpected=[]
spaces=[dict(id='one',owner_id='fixture',name='Personal',kind='personal'),
        dict(id='two',owner_id='fixture',name='Studies',kind='academic'),
        dict(id='other',owner_id='another',name='Guest',kind='academic')]
def handle(r):
    url=urlparse(r.request.url)
    if url.netloc=='127.0.0.1:4174':
        return r.continue_()
    if url.netloc=='fixture.invalid':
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
    p=b.new_page(service_workers='block',viewport=dict(width=390,height=862))
    p.context.route('**/*',handle)
    p.set_default_timeout(5000)
    p.add_init_script("""localStorage.setItem('sb-fixture-auth-token',JSON.stringify({
      access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,
      user:{id:'fixture',email:'test@example.invalid'}}))""")
    p.goto('http://127.0.0.1:4174/')
    def click(name):
        p.get_by_role('button',name=name,exact=True).click()
    click('Gai')
    text=p.get_by_label('Brain dump')
    text.fill('Task: Pack the trail map tomorrow\nEvent: Meet the group tomorrow 08:00\nIdea: Start a walking club')
    text.blur()
    p.evaluate('document.fonts.ready')
    for w in (320,390,1360):
        p.set_viewport_size(dict(width=w,height=880))
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        if w>320 and os.getenv('PREVIEW_DIR'):
            p.screenshot(path=os.path.join(os.environ['PREVIEW_DIR'],f'inbox-{w}.png'))
    p.set_viewport_size(dict(width=390,height=862))
    click('Review lines')
    dest=p.get_by_label('Destination workspace',exact=True)
    expect(dest.locator('option')).to_have_count(3)
    dest.select_option('one')
    items=p.locator('.proposal')
    expect(items).to_have_count(3)
    items.nth(0).get_by_role('checkbox').check()
    items.nth(0).get_by_label('Title').fill('Pack the trail maps')
    expect(items.nth(0).get_by_role('checkbox')).not_to_be_checked()
    items.nth(0).get_by_role('checkbox').check()
    items.nth(1).get_by_label('Minutes').fill('30')
    items.nth(1).get_by_role('checkbox').check()
    expect(items.nth(2).get_by_role('checkbox')).to_have_count(0)
    p.locator('legend').evaluate("el=>el.scrollIntoView({block:'start'})")
    if os.getenv('PREVIEW_DIR'):
        p.screenshot(path=os.path.join(os.environ['PREVIEW_DIR'],'inbox-review.png'))
    p.once('dialog',lambda d:d.dismiss())
    click('Confirm 2 selected')
    assert not writes
    p.once('dialog',lambda d:d.accept())
    click('Confirm 2 selected')
    expect(items).to_have_count(1)
    expect(p.get_by_text('2 queued',exact=False)).to_be_visible()
    click('Life')
    click('Review inbox · 1')
    expect(items).to_have_count(1)
    p.get_by_label('Workspace',exact=True).select_option('two')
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
    p.once('dialog',lambda d:d.accept())
    dest.select_option('two')
    expect(p.get_by_label('Workspace',exact=True)).to_have_value('two')
    expect(dest).to_have_value('')
    expect(items).to_have_count(1)
    p.reload()
    click('Gai')
    expect(text).to_be_visible()
    expect(items).to_have_count(0)
    assert len(writes)==2 and {w['p_entity'] for w in writes}=={'tasks','events'}
    assert all(w['p_workspace_id']=='one' for w in writes) and not unexpected
    b.close()
    print('Inbox, cancellation, routing and isolation passed')
