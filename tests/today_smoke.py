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
    expect(page.get_by_label('Agenda day')).to_have_value('2026-05-01')
    expect(page.locator('.events')).to_contain_text('Meet the group')
    expect(page.locator('.today .check').first).to_contain_text('Collect the map')
    expect(page.locator('.today .check').nth(1)).to_contain_text('Book a train')
    page.evaluate('document.fonts.ready')
    for w in [1360,320,390]:
        page.set_viewport_size(dict(width=w,height=844))
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        if os.getenv('PREVIEW_DIR'):
            page.screenshot(path=os.path.join(os.environ['PREVIEW_DIR'],f'today-{w}.png'))
    expect(page.locator('.brief')).to_contain_text('Explore the coast › Route')
    expect(page.locator('.brief')).to_contain_text('Collect the map')
    expect(page.locator('.brief')).to_contain_text('Google preview separate')
    page.get_by_text('Review overlap').click()
    expect(page.locator('#schedule')).to_be_focused()
    page.get_by_role('button',name='Talk to Gai').click()
    expect(page.locator('.hello')).to_contain_text('Collect the map')
    page.get_by_role('button',name='Got it').click()
    expect(page.locator('.hello')).not_to_contain_text('Collect the map')
    page.get_by_role('navigation').get_by_role('button',name='Today').click()
    expect(page.locator('.brief')).to_contain_text('caught up')
    assert not writes
    page.get_by_role('button',name='Next day').click()
    expect(page.get_by_label('Agenda day')).to_have_value('2026-05-02')
    expect(page.get_by_label('Morning walk')).to_be_disabled()
    page.get_by_role('navigation').get_by_role('button',name='Today').click()
    expect(page.get_by_label('Agenda day')).to_have_value('2026-05-01')
    page.get_by_label('Quick capture').fill('Pack water')
    page.get_by_role('button',name='Add task').click()
    expect(page.get_by_label('Pack water')).to_be_visible()
    with page.expect_request('**/rpc/apply_mutation') as retry:
        page.evaluate("window.dispatchEvent(new Event('online'))")
    assert retry.value.post_data_json['p_op_id']==writes[0]['p_op_id']
    page.set_viewport_size(dict(width=320,height=640))
    page.get_by_role('navigation').get_by_role('button',name='Gai').click()
    def ask(message):
        page.get_by_label('Message Gai').fill(message)
        page.get_by_role('button',name='Ask',exact=True).click()
    ask('Help me plan my day')
    expect(page.get_by_role('status')).to_contain_text('Today · 2026-05-01')
    expect(page.get_by_role('status')).to_contain_text('Collect the map')
    ask('What about the week?')
    expect(page.get_by_role('status')).to_contain_text('2026-05-03')
    ask('When?')
    expect(page.get_by_role('status')).to_contain_text('Nothing booked')
    ask('Break this down')
    page.get_by_text('Dismiss steps').click()
    ask("What’s next?")
    expect(page.get_by_role('status')).to_contain_text('Collect the map')
    ask('Break this down')
    page.get_by_role('button',name='Define what finished looks like',exact=False).click()
    expect(page.get_by_label('Goal and project')).to_have_value('p')
    expect(page.get_by_label('Due',exact=True)).to_have_value('')
    page.get_by_role('button',name='Cancel',exact=True).click()
    ask("What's next?")
    ask('Why?')
    expect(page.get_by_role('status')).to_contain_text('overdue tasks first')
    ask('When?')
    expect(page.get_by_role('status')).to_contain_text('Nothing booked')
    ask('I finished it')
    expect(page.locator('.finishTasks')).to_contain_text('Collect the map')
    expect(page.locator('.finishTasks input:checked')).to_have_count(0)
    page.locator('.finishTasks').get_by_text('Cancel').click()
    ask('What happened?')
    expect(page.get_by_role('status')).to_contain_text('Nothing queued')
    ask('I finished it')
    expect(page.locator('.finishTasks')).to_have_count(0)
    ask("I'm overwhelmed")
    expect(page.get_by_role('status')).to_contain_text('Collect the map')
    page.get_by_text('Dismiss steps').click()
    ask('Break down missing')
    expect(page.get_by_role('status')).to_contain_text('exact title')
    page.once('dialog',lambda d:d.accept())
    page.get_by_role('switch',name='AI mode').click()
    ask('Check all my tasks today as done')
    review=page.locator('.finishTasks')
    expect(review).to_contain_text('Professional')
    expect(review).not_to_contain_text('Collect the map')
    expect(review.locator('input:checked')).to_have_count(0)
    expect(review.get_by_text('Confirm completion (0)')).to_be_disabled()
    ask('Why?')
    expect(page.get_by_role('status')).to_contain_text('selection and confirmation')
    review.get_by_text('Cancel').click()
    expect(review).to_have_count(0)
    assert all(w['p_payload'].get('title')=='Pack water' for w in writes)
    ask('Mark Book a train as done')
    expect(review.locator('input')).to_have_count(1)
    review.locator('input').check()
    review.get_by_text('Confirm completion (1)').evaluate('(b)=>{b.click();b.click()}')
    expect(page.get_by_role('status')).to_contain_text('Queued · Book a train')
    ask('Did it sync?')
    expect(page.get_by_role('status')).to_contain_text('Queued · Book a train')
    ask('Do it again')
    expect(review).to_have_count(0)
    ask('Break down Plan a hike')
    page.get_by_role('button',name='List dates and constraints',exact=False).click()
    page.get_by_label('Task title').fill('List two routes')
    page.get_by_label('Due',exact=True).fill('2026-05-02')
    page.get_by_role('button',name='Confirm creation').evaluate('(b)=>{b.click();b.click()}')
    expect(page.get_by_role('status')).to_contain_text('Queued for sync')
    page.get_by_role('navigation').get_by_role('button',name='Today').click()
    expect(page.get_by_label('Daily progress')).to_have_attribute('value','1')
    page.get_by_label('Morning walk').click()
    expect(page.get_by_label('Daily progress')).to_have_attribute('value','2')
    page.get_by_role('navigation').get_by_role('button',name='Plan').click()
    expect(page.get_by_label('Pack water',exact=True)).to_be_visible()
    page.get_by_role('navigation').get_by_role('button',name='Today').click()
    expect(page.get_by_label('Agenda day')).to_have_value('2026-05-01')
    expect(page.get_by_label('Morning walk')).to_be_checked()
    page.get_by_role('navigation').get_by_role('button',name='Gai').click()
    page.emulate_media(color_scheme='dark')
    ask('Check back with me Friday')
    expect(page.get_by_role('status')).to_contain_text('Which day')
    ask('Remind me tomorrow to pack')
    expect(page.get_by_label('Follow-up date')).to_have_value('2026-05-02')
    page.get_by_role('button',name='Cancel',exact=True).click()
    ask('Check back with me Monday')
    expect(page.get_by_label('Follow-up date')).to_have_value('2026-05-04')
    page.get_by_label('Follow-up title').fill('Review route')
    page.get_by_label('Follow-up date').fill('2026-05-01')
    page.context.set_offline(True)
    page.get_by_text('Confirm follow-up').evaluate('(b)=>{b.click();b.click()}')
    expect(page.get_by_role('status')).to_contain_text('Queued follow-up')
    ask('What did I ask you to remind me about?')
    expect(page.get_by_role('status')).to_contain_text('Today · 2026-05-01 · Review route')
    ask('Remind me today to review route')
    page.get_by_text('Confirm follow-up').click()
    expect(page.get_by_role('status')).to_contain_text('duplicate')
    page.get_by_role('navigation').get_by_role('button',name='Today').click()
    expect(page.locator('.today .check').filter(has_text='Follow-up · Review route')).to_have_count(1)
    page.context.set_offline(False)
    page.get_by_label('Workspace',exact=True).select_option('two')
    expect(page.get_by_text('No habits scheduled for this day.')).to_be_visible()
    expect(page.locator('.brief')).to_have_count(0)
    expect(page.get_by_text('Pack water')).to_have_count(0)
    expect(page.locator('.events')).to_contain_text('No events planned.')
    assert writes and all(w['p_workspace_id']=='one' for w in writes)
    assert writes[0]['p_payload']['due']=='2026-05-01'
    updates=[w for w in writes if w['p_payload']=={'done':True} and w['p_entity']=='tasks']
    assert len({w['p_op_id'] for w in updates})==1 and updates[0]['p_id']=='1'
    steps=[w for w in writes if w['p_payload'].get('title')=='List two routes']
    assert len({w['p_op_id'] for w in steps})==1 and steps[0]['p_payload']['due']=='2026-05-02'
    page.context.unroute_all(behavior='wait')
    browser.close()
    print('Today entry, local date, priorities, recurring events, offline changes and isolation passed')
