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
            p.evaluate("document.body.style.minHeight='1700px'")
            for offset,h,scroll in [(0,500,0),(90,335,140),(210,318,240),(24,353,100),(0,810,0),(100,360,114),(0,365,0)]:
                p.evaluate("""([y,h,scroll])=>{
                  window.scrollTo({top:scroll,behavior:'instant'})
                  Object.defineProperty(visualViewport,'pageTop',{configurable:true,get:()=>window.scrollY+y})
                  Object.defineProperty(visualViewport,'height',{configurable:true,value:h})
                  Object.defineProperty(visualViewport,'offsetTop',{configurable:true,value:y})
                  visualViewport.dispatchEvent(new Event('scroll'))
                  visualViewport.dispatchEvent(new Event('resize'))
                }""",[offset,h,scroll])
                p.wait_for_timeout(120)
                expect(editor).to_be_focused()
                expect(editor).to_have_value('Hi Gai')
                if scroll:assert p.evaluate('window.scrollY')>0,(scroll,p.evaluate('[scrollY,document.documentElement.scrollHeight,innerHeight,document.body.scrollTop]'))
                if h==810:
                    expect(p.locator('.chatRoom.typing')).to_have_count(0)
                    continue
                for control in [editor,switch,p.locator('.chatRoom header')]:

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
        if width<500:
            thread=p.get_by_role('region',name='Conversation')
            thread.evaluate('(el)=>el.scrollTop=0')
            expect(editor).to_be_visible()
            assert editor.bounding_box()['y']+editor.bounding_box()['height']<=366
            thread.evaluate('(el)=>el.scrollTop=el.scrollHeight')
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
