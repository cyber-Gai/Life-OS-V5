"""Run with Python Playwright and Chromium on a fixture.invalid build served on loopback port 4174."""
import os
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    page = browser.new_page(service_workers='block', viewport={'width':375, 'height':812})
    page.set_default_timeout(4000)
    writes = []
    prompts = []

    def handle(route):
        url = route.request.url
        if url.startswith('http://127.0.0.1:4174/'):
            return route.continue_()
        if url.endswith('/functions/v1/gai'):
            prompts.append(route.request.post_data_json)
            return route.fulfill(json={'text':'FAKE PROVIDER', 'draft':{'entity':'tasks','title':'Draft only'}})
        if url.endswith('/rpc/ensure_default_workspaces'):
            return route.fulfill(json=[dict(id='one', name='First'), dict(id='two', name='Second')])
        if route.request.method == 'GET':
            return route.fulfill(json=[])
        writes.append(route.request.post_data)
        route.abort()

    page.route('**/*', handle)
    page.add_init_script("""localStorage.setItem('sb-fixture-auth-token', JSON.stringify({
        access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,
        user:{id:'fixture',email:'test@example.invalid'}}))""")
    page.goto('http://127.0.0.1:4174/')
    def click(name):
        page.get_by_text(name, exact=True).click()
    def ask(message):
        page.get_by_label('Message Gai').fill(message)
        click('Ask')
    click('Gai')
    ask('summary')
    expect(page.get_by_text('Request history (0)')).to_be_visible()
    page.get_by_label('Save requests', exact=False).check()
    if os.getenv('TEST_AI'):
        page.get_by_label('Use AI', exact=False).check()
        page.get_by_label('Message Gai').fill('Draft only')
        click('Send to AI')
        expect(page.get_by_role('status')).to_contain_text('FAKE PROVIDER')
        assert len(prompts) == 1 and prompts[0]['message'] == 'Draft only'
        assert set(prompts[0]) == {'message','rid','workspace'}
        click('Cancel')
        click('Request history (1)')
        click('Forget')
        click('Request history (0)')
    ask('create goal Never save')
    click('Cancel')
    ask('add task Wrong workspace')
    page.locator('select').select_option('two')
    expect(page.get_by_text('Confirm creation')).to_have_count(0)
    expect(page.get_by_text('Request history (0)')).to_be_visible()
    assert not writes
    page.get_by_label('Save requests', exact=False).check()
    ask('add task Read book')
    click('Confirm creation')
    expect(page.get_by_text('Queued for sync.', exact=False)).to_be_visible()
    click('✅ Tasks')
    expect(page.get_by_text('Read book', exact=True)).to_be_visible()
    page.reload()
    click('Gai')
    click('Request history (2)')
    click('Clear history')
    expect(page.get_by_text('Request history (0)')).to_be_visible()
    page.locator('select').select_option('two')
    click('Request history (1)')
    expect(page.get_by_text('add task Read book', exact=True)).to_be_visible()
    click('Reuse')
    expect(page.get_by_label('Message Gai')).to_have_value('add task Read book')
    click('Forget')
    expect(page.get_by_text('Request history (0)')).to_be_visible()
    print('Fixture smoke passed')
    browser.close()
