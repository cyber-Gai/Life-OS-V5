"""Run on the loopback production build with the fixture.invalid Supabase URL."""
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = dict(workspace_id='one',version=1)
data = {
    'tasks':[dict(base,id=str(i),title=t,done=False,due=d,priority=p) for i,(t,d,p) in enumerate([
        ('Check the itinerary','2026-05-01','Medium'),('Book a train','2026-05-01','High'),
        ('Collect the map','2026-04-30','Low'),('Plan a hike',None,'Medium')])],
    'habits':[dict(base,id='h',title='Morning walk',active=True,weekdays=list(range(7)))],
    'goals':[dict(base,id='g',title='Explore the coast',status='active')],
    'events':[dict(base,id='e',title='Meet the group',starts_at='2026-04-30T17:00:00Z',
                   ends_at='2026-04-30T18:00:00Z',timezone='America/Los_Angeles',recurrence='daily',all_day=False)]
}
data['events'].append(dict(data['events'][0],id='f',title='Other meeting'))
data['projects']=[dict(base,id='p',title='Route',goal_id='g',status='active')]
data['tasks'][2]['project_id']='p'
data['events']=[]
data['goals']=[dict(base,id=k,title=k,status='active',target_date='2026-03-05') for k in ['Finished','Pending']]
data['projects']=[dict(base,id=k,title='Project '+k,status='active',goal_id=k) for k in ['Finished','Pending']]
data['tasks']=[dict(base,id=k,title='Task '+k,done=k=='Finished',project_id=k,due=None,priority='Medium') for k in ['Finished','Pending']]
writes=[]
def route(r):
    u=urlparse(r.request.url)
    if u.netloc=='127.0.0.1:4174':
        return r.continue_()
    if u.netloc!='fixture.invalid':
        return r.abort()
    if u.path.endswith('/ensure_default_workspaces'):
        return r.fulfill(json=[dict(id='one',owner_id='fixture',name='Professional'),dict(id='two',name='Other')])
    if r.request.method=='GET':
        return r.fulfill(json=data.get(u.path.split('/')[-1],[]) if 'eq.one' in u.query else [])
    writes.append(r.request.post_data_json)
    if writes[-1]['p_kind']=='update' and writes[-1]['p_id']=='1' and any(w['p_kind']=='update' for w in writes[:-1]):
        data['tasks'][1].update(done=True,version=2)
        return r.fulfill(json=dict(status='applied',version=2))
    if len(writes)>2 and writes[-1]['p_kind']=='create' and writes[-1]['p_entity']=='tasks': return r.fulfill(json=dict(status='applied',version=1))
    r.abort()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    page=browser.new_page(service_workers='block',timezone_id='America/Los_Angeles')
    page.set_default_timeout(5000)
    page.context.route('**/*',route)
    page.clock.set_fixed_time('2026-05-01T01:30:00Z')
    page.add_init_script("""localStorage.setItem('sb-fixture-auth-token',JSON.stringify({
        access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,
        user:{id:'fixture',email:'test@example.invalid'}}))""")
    page.goto('http://127.0.0.1:4174/')
    expect(page.locator('.brief')).to_contain_text('Pending')
    expect(page.locator('.today')).not_to_contain_text('Finished')
    nav=page.get_by_role('navigation')
    nav.get_by_role('button',name='Goals',exact=True).click()
    finished=page.locator('article.panel').filter(has_text='Finished')
    expect(finished).to_contain_text('100% complete')
    expect(finished).not_to_contain_text('overdue')
    expect(page.locator('article.panel').filter(has_text='Pending')).to_contain_text('57 days overdue')
    nav.get_by_role('button',name='Gai',exact=True).click()
    expect(page.locator('.hello')).to_contain_text('Pending')
    for w in [1038,1549,390,320]:
        page.set_viewport_size(dict(width=w,height=810))
        page.wait_for_timeout(150)
        width=page.locator('.chatRoom').bounding_box()['width']
        print(w,width,flush=True)
        assert w<921 or width>=900
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert page.locator('.composer').bounding_box()['y']<810
    page.get_by_label('Message Gai').fill('Plan my day')
    page.get_by_role('button',name='Ask',exact=True).click()
    expect(page.locator('.latest')).to_contain_text('Pending')
    expect(page.locator('.latest')).not_to_contain_text('Finished')
    assert not writes
    browser.close()
    print('Completion and Talk width passed')
