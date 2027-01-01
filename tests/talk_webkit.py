"""Mobile WebKit. Synthetic sessions and viewport events, no physical keyboard."""
from playwright.sync_api import sync_playwright,expect
calls=[]
def handle(route):
    url=route.request.url
    if url.startswith('http://127.0.0.1:4176/'):return route.continue_()
    if not url.startswith('https://fixture.invalid/'):return route.abort()
    if url.endswith('/ensure_default_workspaces'):
        return route.fulfill(json=[dict(id='one',name='Personal',owner_id='fixture',kind='personal'),dict(id='two',name='Study',owner_id='fixture')])
    if url.endswith('/functions/v1/gai'):
        calls.append(route.request.post_data_json)
        return route.fulfill(json=dict(text='Fixture response'))
    if route.request.method=='GET':return route.fulfill(json=[])
    raise AssertionError('Unexpected request')
with sync_playwright() as pw:
    b=pw.webkit.launch()
    for width in [390,320,1280]:
        p=b.new_page(viewport=dict(width=width,height=810),is_mobile=width<500,has_touch=True,color_scheme='dark',service_workers='block')
        p.context.route('**/*',handle)
        p.set_default_timeout(5000)
        p.add_init_script("""localStorage.setItem('sb-fixture-auth-token',JSON.stringify({
        access_token:'fixture',refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,
        user:{id:'fixture',email:'test@example.invalid'}}))""")
        p.goto('http://127.0.0.1:4176/')
        def talk():p.get_by_role('button',name='Talk to Gai').click()
        talk()
        editor=p.get_by_label('Message Gai')
        switch=p.get_by_role('switch',name='AI mode')
        expect(switch).to_have_attribute('aria-checked','false')
        editor.tap()
        editor.fill('Hi Gai')
        p.wait_for_timeout(180)
        if width<500:
            for offset,h in [(0,500),(90,335),(210,318),(24,353),(0,365)]:
                p.evaluate("""([y,h])=>{
                  Object.defineProperty(visualViewport,'height',{configurable:true,value:h})
                  Object.defineProperty(visualViewport,'offsetTop',{configurable:true,value:y})
                  visualViewport.dispatchEvent(new Event('scroll'))
                  visualViewport.dispatchEvent(new Event('resize'))
                }""",[offset,h])
                p.wait_for_timeout(120)
                for control in [editor,switch]:
                    box=control.bounding_box()
                    assert box['y']>=offset and box['y']+box['height']<=h+offset+1,(width,offset,h,box)
                assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        before=len(calls)
        p.once('dialog',lambda d:d.accept())
        switch.tap()
        expect(switch).to_have_attribute('aria-checked','true')
        expect(editor).to_have_value('Hi Gai')
        expect(editor).to_be_focused()
        p.get_by_role('button',name='Ask',exact=True).tap()
        expect(p.locator('.mine')).to_have_text('Hi Gai')
        expect(p.get_by_role('status')).to_contain_text('How’s your day')
        assert len(calls)==before
        editor.fill('Explain the blue sky')
        p.get_by_role('button',name='Send to AI').tap()
        expect(p.get_by_role('status')).to_contain_text('Fixture response')
        expect(p.locator('.mine')).to_have_count(2)
        expect(p.locator('.theirs').first).to_contain_text('How’s your day')
        assert len(calls)==before+1 and set(calls[-1])=={'message','rid','workspace'}
        assert calls[-1]['message']=='Explain the blue sky'
        p.screenshot(path='../webkit-'+str(width)+'.png')
        editor.fill('My bank account')
        p.get_by_role('button',name='Ask',exact=True).tap()
        expect(p.get_by_role('status')).to_contain_text('kept that')
        assert len(calls)==before+1
        p.reload()
        talk()
        expect(switch).to_have_attribute('aria-checked','true')
        p.get_by_label('Workspace',exact=True).select_option('two')
        expect(switch).to_have_attribute('aria-checked','false')
        expect(p.locator('.mine')).to_have_count(0)
        p.get_by_label('Workspace',exact=True).select_option('one')
        expect(switch).to_have_attribute('aria-checked','true')
        switch.tap()
        expect(switch).to_have_attribute('aria-checked','false')
        p.close()
        print(width,'passed')
    b.close()
