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
    page.on('worker',lambda w:print('created',w.url[:22]))
    page.goto('http://127.0.0.1:4174/')
    def click(label):page.get_by_role('button',name=label,exact=True).click()
    page.set_default_timeout(12000)
    click('Talk to Gai')
    click('Memory')
    click('Qwen · offline chat')
    dialog=page.get_by_role('dialog')
    assert page.evaluate("performance.getEntriesByType('resource').every(e=>!e.name.includes('0289'))")
    click('Use cached Qwen')
    expect(dialog).to_contain_text('Hardware WebGPU')
    page.evaluate("""()=>{
      Object.defineProperty(navigator,'gpu',{value:{requestAdapter:async()=>({features:new Set(['shader-f16'])})}})
      navigator.storage.estimate=async()=>({quota:2e9,usage:1})
    }""")
    page.once('dialog',lambda d:d.dismiss())
    click('Download · allow 950 MB')
    assert page.evaluate("performance.getEntriesByType('resource').every(e=>!e.name.includes('0289'))")
    page.evaluate("""async()=>{
      await caches.open('unrelated')
      await (await caches.open('life-q05-runtime')).add('./qwen-0289.bin')
    }""")
    page.on('pageerror',lambda e: print(str(e)[:120]))
    page.on('console',lambda m:print(m.text[:120]) if m.type=='error' else None)
    click('Use cached Qwen')
    expect(dialog).to_contain_text('No cloud fallback.')
    assert 'life-q05-webllm/config' in page.evaluate('caches.keys()')
    # Substitute only the model logic inside the real CSP-bound worker.
    probes=[]
    page.on('request',lambda r:probes.append(r.url) if '/blocked-proof' in r.url else None)
    page.add_init_script("""if(parent!==window)addEventListener('message',e=>{
      if(!e.data?.code)return
      e.data.code=`
        async function test(){
          try{await fetch('http://127.0.0.1:4174/blocked-proof');postMessage({failed:true});return}catch{}
          onmessage=e=>postMessage({text:e.data.length===1?'Invented event 2030, spend GHS 50':'fixture follow-up'})
          postMessage({ready:true})
        }
        test()
      `
    },true)""")
    click('Use cached Qwen')
    expect(dialog).to_contain_text('Offline · ready')
    assert not probes
    page.get_by_label('Message Qwen').fill('What is your role?')
    click('Ask Qwen offline')
    expect(dialog).to_contain_text('Gai’s offline assistant')
    for msg in ['Pack on Monday and read on Friday. Suppose I spent GHS 7.', 'Which day?']:
        page.get_by_label('Message Qwen').fill(msg)
        click('Ask Qwen offline')
        expect(dialog).to_contain_text('Offline · ready')
    expect(dialog).to_contain_text('fixture follow-up')
    assert not page.locator('.proposal').count()
    assert not page.locator('.latest').filter(has_text='Invented event').count()
    page.once('dialog',lambda d:d.accept())
    click('Remove Qwen files')
    expect(dialog).to_contain_text('Verified')
    assert page.evaluate('caches.keys()')==['unrelated']
    assert not calls and not writes
    browser.close()
