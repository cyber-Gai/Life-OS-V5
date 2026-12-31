"""Use the same loopback fixture build as gai_smoke.py. No external traffic."""
import os
from datetime import date, timedelta
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = dict(workspace_id='one', version=1)
data = {
    'goals': [dict(base, id='g', title='Run my first half marathon', status='active',
                   target_date=str(date.today()+timedelta(days=58)))],
    'projects': [dict(base, id='p', title='Race day preparation', goal_id='g', status='active')],
    'milestones': [dict(base, id='m'+str(i), title=t, project_id='p', done=i<1)
                   for i,t in enumerate(['Build a 5 km base','Complete a 15 km run','Cross the finish line'])],
    'tasks': [dict(base, id='t'+str(i), title=t, project_id='p', done=i<2, priority='Medium')
              for i,t in enumerate(['Register for the race','Choose a training plan','Map the weekend route'])]
}
writes = []

def handle(route):
    url = urlparse(route.request.url)
    if url.netloc == '127.0.0.1:4174':
        return route.continue_()
    if url.netloc != 'fixture.invalid':
        return route.abort()
    if url.path.endswith('/ensure_default_workspaces'):
        return route.fulfill(json=[dict(id='one',name='Personal'),dict(id='two',name='Other')])
    if route.request.method == 'GET':
        rows = data.get(url.path.split('/')[-1], []) if 'eq.one' in url.query else []
        return route.fulfill(json=rows)
    writes.append(route.request.post_data_json)
    route.abort()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    page = browser.new_page(service_workers='block')
    page.set_default_timeout(5000)
    page.context.route('**/*', handle)
    page.add_init_script("""localStorage.setItem('sb-fixture-auth-token', JSON.stringify({
        access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,
        user:{id:'fixture',email:'alex@example.invalid'}}))""")
    page.goto('http://127.0.0.1:4174/')
    page.get_by_role('navigation').get_by_role('button',name='Goals').click()
    expect(page.get_by_role('checkbox')).to_have_count(6)
    expect(page.get_by_label('Goal completion')).to_have_attribute('value','67')
    page.evaluate('document.fonts.ready')
    for width, height, view in [(1360,940,'desktop'), (768,900,None), (320,700,None), (390,844,'mobile')]:
        page.set_viewport_size(dict(width=width,height=height))
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        nav = page.get_by_role('navigation')
        names = ['Today','Plan','Gai','Money','Life'] if width <= 920 else ['Goals','Tasks','Gai']
        expect(nav.get_by_role('button')).to_have_count(len(names))
        for i,name in enumerate(names):
            expect(nav.get_by_role('button').nth(i)).to_have_accessible_name(name)
        if width > 920:
            assert nav.bounding_box()['y'] < 80
            continue
        original = nav.bounding_box()
        owl = nav.locator('.owl').bounding_box()
        assert abs(owl['x'] + owl['width']/2 - width/2) < 1 and owl['width'] >= 60
        assert original['y'] > height - 110
        if view and os.getenv('PREVIEW_DIR'):
            page.mouse.move(0,0)
            page.screenshot(path=os.path.join(os.environ['PREVIEW_DIR'],'life-os-mobile-dock.png'))
        page.evaluate('window.scrollTo(0,document.body.scrollHeight)')
        assert page.evaluate('scrollY > 0') and nav.bounding_box() == original
        last = page.get_by_text('Add standalone project').bounding_box()
        assert last['y'] + last['height'] < owl['y']
        for name in ['Gai','Life','Money','Today','Plan']:
            tab = nav.get_by_role('button',name=name,exact=True)
            tab.click()
            expect(tab).to_have_attribute('aria-pressed','true')
            assert page.evaluate('scrollY === 0')
            assert nav.bounding_box() == original
            if name == 'Plan':
                page.get_by_placeholder('Add a task').focus()
                expect(nav).to_be_hidden()
                page.get_by_placeholder('Add a task').blur()
                expect(nav).to_be_visible()
                page.get_by_role('button',name='Goals & projects').click()
    page.get_by_label('Account',exact=True).click()
    page.keyboard.press('Escape')
    expect(page.get_by_text('Sign out',exact=True)).to_be_hidden()
    page.get_by_label('Options for Race day preparation').click()
    page.once('dialog',lambda d:d.dismiss())
    page.get_by_text('Delete project').click()
    page.get_by_text('New goal').click()
    expect(page.get_by_label('Goal title')).to_be_focused()
    page.keyboard.press('Escape')
    assert not writes
    page.get_by_text('Map the weekend route').click()
    expect(page.get_by_label('Goal completion')).to_have_attribute('value','100')
    page.get_by_text('Complete a 15 km run').click()
    expect(page.get_by_role('checkbox',checked=True)).to_have_count(5)
    page.get_by_text('Add milestone').click()
    page.get_by_placeholder('Add milestone').fill('Stretch')
    page.get_by_text('Add',exact=True).click()
    expect(page.get_by_text('Stretch')).to_be_visible()
    page.get_by_label('Workspace',exact=True).select_option('two')
    expect(page.get_by_role('checkbox')).to_have_count(0)
    expect(page.get_by_text('Stretch')).to_have_count(0)
    page.context.unroute_all(behavior="wait")
    browser.close()
    print('Responsive workspace and offline controls passed')
