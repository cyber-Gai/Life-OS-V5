"""Run from repo root on the VITE_FINANCE=true fixture build. No external traffic."""
import json,os,subprocess
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect

db=subprocess.Popen(['node','tests/finance_fixture.mjs'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
workspaces=json.loads(db.stdout.readline())
posts=[]
def handle(route):
    url=urlparse(route.request.url)
    if url.netloc=='127.0.0.1:4174':
        return route.continue_()
    if url.netloc!='fixture.invalid':
        return route.abort()
    rpc=url.path.split('/')[-1]
    if rpc=='ensure_default_workspaces':
        return route.fulfill(json=[dict(w,owner_id='fixture') for w in workspaces])
    if rpc in ('finance_post','finance_snapshot'):
        p=route.request.post_data_json
        print(json.dumps(dict(rpc=rpc,p=p)),file=db.stdin,flush=True)
        response=json.loads(db.stdout.readline())
        if 'code' in response:
            return route.fulfill(status=400,json=response)
        if rpc=='finance_post':
            posts.append(p)
            if len(posts)==1:
                return route.abort()
        return route.fulfill(json=response['value'])
    if route.request.method=='GET':
        return route.fulfill(json=[])
    return route.abort()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    page=browser.new_page(service_workers='block',viewport=dict(width=320,height=745))
    page.set_default_timeout(4500)
    page.context.route('**/*',handle)
    page.add_init_script("""localStorage.setItem('sb-fixture-auth-token',JSON.stringify({
        access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,
        user:{id:'fixture',email:'test@example.invalid'}}))""")
    page.goto('http://127.0.0.1:4174/')
    def click(name):
        page.get_by_role('button',name=name,exact=True).click()
    def field(label):
        return page.get_by_label(label,exact=True)
    def save():
        click('Review')
        click('Confirm entry')
        if len(posts)==1:
            click('Retry entry')
        expect(page.get_by_role('dialog')).to_have_count(0)
        expect(page.locator('.finance .hero')).to_be_visible()
    click('Money')
    for name,amount in [('Wallet','250.00'),('Savings','600.50')]:
        click('Account')
        field('Name').fill(name)
        field('Opening balance (GHS)').fill(amount)
        save()
    assert posts[0]==posts[1]
    click('Category')
    field('Name').fill('Transport')
    save()
    for kind,title,amount in [('income','Design work','400.00'),('transfer','Reserve','100'),('expense','Bus fare','25.75')]:
        click('Record entry')
        page.get_by_role('combobox',name='Type',exact=True).select_option(kind)
        page.locator('[name=src]').select_option(label='Wallet')
        if kind=='transfer':
            page.locator('[name=dest]').select_option(label='Savings')
        if kind=='expense':
            page.locator('[name=category]').select_option(label='Transport')
        field('Amount (GHS)').fill(amount)
        field('Note (optional)').fill(title)
        save()
    expect(page.locator('.finance .hero')).to_contain_text('1,224.75')
    expect(page.locator('.moneyGrid')).to_contain_text('524.25')
    expect(page.locator('.moneyGrid')).to_contain_text('700.50')
    expect(page.locator('.moneyGrid')).to_contain_text('374.25')
    field('Period').select_option('week')
    click('Previous period')
    expect(page.get_by_text('No spending in this period.')).to_be_visible()
    click('Next period')
    page.evaluate('document.fonts.ready')
    page.evaluate('window.scrollTo(0,0)')
    page.mouse.move(0,0)
    for width in [320,390,768,930,1360]:
        page.set_viewport_size(dict(width=width,height=1080 if width>1000 else 940))
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        if width in (390,1360) and os.getenv('PREVIEW_DIR'):
            page.screenshot(path=os.path.join(os.environ['PREVIEW_DIR'],f'money-{width}.png'))
    page.locator('.record').filter(has_text='Bus fare').locator('summary').click()
    click('Void entry')
    field('Reason').fill('Incorrect fare')
    click('Review')
    click('Cancel')
    assert len(posts)==7
    click('Void entry')
    field('Reason').fill('Incorrect fare')
    save()
    expect(page.locator('.finance .hero')).to_contain_text('1,250.50')
    click('Correct a balance')
    page.locator('[name=src]').select_option(label='Wallet')
    field('Signed change (GHS)').fill('-0.50')
    field('Reason').fill('Opening correction')
    save()
    expect(page.locator('.finance .hero')).to_contain_text('1,250.00')
    expect(page.locator('.moneyGrid')).to_contain_text('400.00')
    page.context.set_offline(True)
    expect(page.get_by_text('Balances unavailable',exact=False)).to_be_visible()
    page.context.set_offline(False)
    expect(page.locator('.finance .hero')).to_contain_text('1,250.00')
    click('Gai')
    click('Brain dump')
    field('Brain dump').fill('Expense: GHS 5 Bus today')
    click('Review lines')
    expect(field('Item workspace')).to_be_disabled()
    old=len(posts)
    click('Review in Money')
    click('Choose account and review')
    expect(page.locator('[name=src]')).to_have_value('')
    expect(field('Amount (GHS)')).to_have_value('5')
    page.locator('[name=src]').select_option(label='Wallet')
    click('Review')
    click('Cancel')
    assert old==len(posts)
    click('Choose account and review')
    page.locator('[name=src]').select_option(label='Wallet')
    save()
    assert len(posts)==old+1
    click('Gai')
    click('Brain dump')
    expect(page.get_by_label('Brain dump')).to_be_visible()
    expect(page.locator('.proposal')).to_have_count(0)
    page.set_viewport_size(dict(width=390,height=920))
    expect(page.locator('.dock button')).to_have_count(5)
    click('Money')
    page.locator('.receipts summary').click()
    old=len(posts)
    page.context.grant_permissions(['clipboard-read','clipboard-write'],origin='http://127.0.0.1:4174')
    def paste(text):
        page.evaluate('s=>navigator.clipboard.writeText(s)',text)
        field('Paste receipt').press('Control+v')
        expect(field('Paste receipt')).to_have_value('')
    sample='MTN MoMo: Payment sent successfully to Example Shop. Amount: GHS 20.00. Fee: GHS 0.50. Total debit: GHS 20.50. Transaction ID: 1234567890. Date: 2025-01-01 10:30 GMT.'
    paste('OTP 000000')
    expect(page.locator('.receipts')).to_contain_text('Unsupported')
    paste(sample)
    paste(sample)
    expect(page.locator('.receipts article')).to_have_count(1)
    page.get_by_role('combobox',name='MoMo account').select_option(label='Wallet')
    page.get_by_role('combobox',name='Record as').select_option('transfer')
    expect(page.locator('.receipts')).to_contain_text('blocked')
    page.get_by_role('combobox',name='Record as').select_option('expense')
    for width in [320,390]:
        page.set_viewport_size(dict(width=width,height=920))
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    field('Paste receipt').blur()
    page.locator('.receipts').evaluate("el=>el.scrollIntoView({block:'start'})")
    if os.getenv('PREVIEW_DIR'):
        page.screenshot(path=os.path.join(os.environ['PREVIEW_DIR'],'receipt.png'))
    click('Review receipt')
    expect(page.locator('dialog[open]')).to_contain_text('20.50')
    click('Edit')
    click('Review receipt')
    click('Cancel')
    assert len(posts)==old
    click('Review receipt')
    click('Confirm entry')
    expect(page.locator('.receipts')).to_contain_text('Already recorded')
    expect(page.locator('.finance .hero')).to_contain_text('1,224.50')
    assert len(posts)==old+1 and posts[-1]['minor']=='2050'
    assert 'Example Shop' not in str(posts) and '1234567890' not in str(posts)
    for attempt in [posts[-1],dict(posts[-1],minor='2100'),dict(posts[-1],account=posts[2]['op'])]:
        print(json.dumps(dict(rpc='finance_post',p=attempt)),file=db.stdin,flush=True)
        answer=json.loads(db.stdout.readline())
        if attempt==posts[-1]:
            assert answer['value']==attempt['op']
        else:
            assert answer['message']=='operation mismatch'
    click('Remove draft')
    paste(sample)
    expect(page.locator('.receipts')).to_contain_text('Already recorded')
    paste(sample.replace('20.00','22.00').replace('20.50','22.50'))
    expect(page.locator('.receipts')).to_contain_text('Conflicting details')
    assert len(posts)==old+1
    click('Remove draft')
    paste(sample.replace('1234567890','1234567891'))
    page.get_by_role('combobox',name='MoMo account').select_option(label='Wallet')
    expect(page.locator('.receipts')).to_contain_text('Possible duplicate')
    click('Remove draft')
    paste('MTN MoMo: Transfer received successfully. Amount: GHS 13.75. Fee: GHS 0.00. Transaction ID: 9876543210. Date: 2025-01-02 18:00.')
    page.get_by_role('combobox',name='MoMo account').select_option(label='Wallet')
    page.get_by_role('combobox',name='Record as').select_option('transfer')
    page.get_by_role('combobox',name='From account').select_option(label='Savings')
    click('Review receipt')
    expect(page.locator('dialog[open]')).to_contain_text('Savings → Wallet')
    click('Confirm entry')
    expect(page.locator('.receipts')).to_contain_text('Already recorded')
    expect(page.locator('.finance .hero')).to_contain_text('1,224.50')
    assert posts[-1]['action']=='transfer'
    click('Remove draft')
    before=len(posts)
    paste('Payment made for GHS 42.50 to SAMPLE CONTACT Current Balance: GHS 146.75 . Available Balance: GHS 146.75. Reference: A. Transaction ID: 10000000002. Fee charged: GHS0.75 Tax charged: 0. Download the MoMo App for a Faster & Easier Experience. Click here: https://example.invalid/sample')
    day=field('Booking date from Messages')
    expect(day).to_have_value('')
    page.get_by_role('combobox',name='MoMo account').select_option(label='Wallet')
    page.get_by_role('combobox',name='Record as').select_option('expense')
    expect(page.get_by_role('button',name='Review receipt')).to_be_disabled()
    expect(page.locator('.receipts')).to_contain_text('Calculated debit 43.25')
    day.fill('2025-03-14')
    day.blur()
    assert 'SAMPLE CONTACT' not in page.locator('.receipts').inner_text()
    for w in [320,390]:
        page.set_viewport_size(dict(width=w,height=1000))
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.locator('.receipts').evaluate("el=>el.scrollIntoView({block:'start'})")
    if os.getenv('PREVIEW_DIR'):
        page.screenshot(path=os.path.join(os.environ['PREVIEW_DIR'],'mobilemoney.png'))
    click('Review receipt')
    assert len(posts)==before
    click('Confirm entry')
    expect(page.locator('.receipts')).to_contain_text('Already recorded')
    assert posts[-1]['minor']=='4325' and posts[-1]['booked']=='2025-03-14'
    assert all(x not in str(posts[-1]) for x in ['10000000002','146.75','CONTACT','https','GMT'])
    field('Workspace').select_option(workspaces[1]['id'])
    expect(page.locator('.receipts')).to_have_count(0)
    expect(page.locator('.financeTab')).to_have_count(0)
    expect(page.get_by_text('Bus fare')).to_have_count(0)
    browser.close()
    print('Finance browser and PostgreSQL passed')
db.stdin.close()
db.wait()
