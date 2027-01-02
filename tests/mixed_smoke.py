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
    if url.path.endswith('/functions/v1/gai'):
        calls.append(r.request.post_data_json)
        if len(calls)>1:return r.fulfill(status=429,json={})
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
    access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+172800,
    user:{id:'fixture',email:'test@example.invalid'}}))""")
    page.goto('http://127.0.0.1:4174/')
    def click(label):page.get_by_role('button',name=label,exact=True).click()
    click('Talk to Gai')
    click('Actions')
    page.get_by_text('Research & drafts',exact=False).click()
    page.get_by_label('Research question').fill('Bridge opening date')
    page.get_by_label('Source 1 URL').fill('https://test.invalid/notice')
    page.get_by_label('Excerpt 1').fill('Background. Bridge opening date postponed.')
    click('Compare excerpts')
    click('Prepare verification email')
    assert 'Bridge opening date postponed.' in page.get_by_label('Draft message').input_value()
    page.get_by_text('Schedule a follow-up',exact=False).click()
    for k,v in [('Follow-up title','Verify notice'),('Follow-up day','2027-01-03'),('Start in Ghana','09:30'),('Duration in minutes','20')]:
        page.get_by_label(k).fill(v)
    click('Preview event in Actions')
    expect(page.locator('.proposal')).to_have_count(1)
    expect(page.locator('.proposal input:checked')).to_have_count(0)
    click('Clear panel only')
    expect(page.get_by_label('Research question')).to_have_value('')
    assert not writes and not calls
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.reload()
    click('Talk to Gai')
    page.once('dialog',lambda d:d.accept())
    page.get_by_role('switch',name='AI mode').click()
    text='Campus tutorials resume Friday January 8. Official duties begin the following Monday. New job starts Monday Jan 4. I visited the registry. Enrollment agreed Monday Jan 4. I explored my options. Payroll account acceptance is uncertain. HR handles retirement documents. I want exercise, drink water and pray on time.'
    field=page.get_by_label('Message Gai')
    assert field.bounding_box()['height']<=48
    field.fill(text.replace('. Official','.\\nOfficial'.replace('\\n','\n')))
    page.wait_for_timeout(150)
    assert '\n' in field.input_value() and 110<=field.bounding_box()['height']<=134 and field.evaluate('e=>e.scrollHeight>e.clientHeight')
    click('Review locally')
    review=page.locator('.mixedPlan')
    expect(review).to_contain_text('Monday 4 Jan')
    expect(review).to_contain_text('6 tasks and 3 habits')
    assert not calls and not writes
    review.locator('summary').click()
    expect(review).not_to_contain_text('Payroll account')
    expect(review).not_to_contain_text('retirement documents')
    review.get_by_label('Campus tutorials',exact=False).check()
    review.get_by_label('New job',exact=False).check()
    click('Send selected lines once')
    expect(review).to_contain_text('Luna labeled')
    assert len(calls)==1 and set(calls[0])=={'message','workspace','classify','rid'}
    assert calls[0]['message']=='Campus tutorials resume Friday January 8\nNew job starts Monday Jan 4'
    click('Review in Actions')
    rows=page.locator('.proposal')
    expect(rows).to_have_count(9)
    assert rows.get_by_label('Title',exact=True).evaluate_all('els=>els.slice(0,2).map(e=>e.value)')==['Resume campus tutorials','Begin official duties']
    assert rows.locator('[aria-label="Item workspace"]').evaluate_all('els=>els.map(e=>e.value)')==['academic']*2+['professional']*4+['personal']*3
    assert rows.locator('[type=date]').evaluate_all('els=>els.map(e=>e.value)')==['2027-01-08','2027-01-11','2027-01-04','2027-01-04','','']
    assert not writes
    expect(rows.locator('input:checked')).to_have_count(0)
    expect(rows.last.get_by_label('Repeat')).to_have_value('')
    for width in [320,390,1280]:
        page.set_viewport_size(dict(width=width,height=780))
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    rows.first.get_by_role('checkbox').check()
    page.once('dialog',lambda d:d.dismiss())
    click('Confirm Academic · 1')
    assert not writes
    page.once('dialog',lambda d:d.accept())
    click('Confirm Academic · 1')
    expect(rows).to_have_count(8)
    page.wait_for_timeout(350)
    assert len({w['p_op_id'] for w in writes})==1 and all(w['p_workspace_id']=='academic' and w['p_payload']['due']=='2027-01-08' for w in writes)
    page.get_by_label('Brain dump',exact=True).fill('I collected the badge and then I need to meet my manager in two days. Submit assignment the following day. Drink water daily.')
    click('Review as a plan')
    expect(rows).to_have_count(11)
    expect(rows.last.get_by_label('Item workspace')).to_have_value('personal')
    assert rows.locator('[aria-label="Item workspace"]').evaluate_all('els=>els.slice(-3).map(e=>e.value)')==['professional','academic','personal']
    assert rows.locator('[type=date]').evaluate_all('els=>els.slice(-2).map(e=>e.value)')==['2027-01-03','2027-01-04']
    expect(rows.locator('input:checked')).to_have_count(0)
    assert len(calls)==1
    page.reload()
    click('Talk to Gai')
    page.clock.set_fixed_time('2027-01-02T00:20:00Z')
    page.reload()
    click('Talk to Gai')
    sample='Hi Gai. Help me plan my week. Work starts Monday. Visit registration that same morning. Campus activities resume Friday. Official duties begin the following Monday. Bank already sorted. Exercise, drink water and pray daily. Suppose I received GHS500 and spent GHS85. Remind me tomorrow at 5pm to pack. Approval only.'
    field.fill(sample)
    page.wait_for_timeout(180)
    assert page.get_by_role('button',name='Plan',exact=True).bounding_box()['height']<=48
    click('Plan')
    expect(page.locator('.mine').last).to_contain_text(sample)
    expect(page.locator('.latest')).to_contain_text('415.00')
    expect(page.locator('.latest')).to_contain_text('11 Jan')
    if os.getenv('TEST_PUSH'):
        expect(page.locator('.latest input[type=datetime-local]')).to_have_value('2027-01-03T17:00')
    assert len(calls)==1
    review.locator('summary').click()
    if os.getenv('TEST_PUSH'):
        page.get_by_label('Reminder label').fill('Pack folder')
    prior=len(writes)
    for message in ['When?', 'Which two?']:
        field.fill(message)
        click('Ask')
        expect(page.locator('.latest')).to_contain_text('4 Jan')
        expect(page.locator('.latest')).to_contain_text('Visit registration')
        expect(page.locator('.latest')).to_contain_text('Work starts')
        assert len(calls)==1 and len(writes)==prior
    if os.getenv('TEST_PUSH'):
        expect(page.get_by_label('Reminder label')).to_have_value('Pack folder')
    expect(review).not_to_contain_text('GHS')
    expect(review).not_to_contain_text('Approval only')
    review.get_by_label('Work starts Monday').check()
    click('Send selected lines once')
    expect(review).to_contain_text('Budget or request limit reached.')
    assert len(calls)==2 and calls[-1]['message']=='Work starts Monday'
    browser.close()
    print('Synthetic mixed review, selected-only labels, dates, destinations, mobile and confirmation passed')
