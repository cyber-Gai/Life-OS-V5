export function authorize(popup:Window, url:URL, signal:AbortSignal, kind: 'mail' | 'calendar') {
  return new Promise<string>((resolve,reject) => {
    const finish = (code?:string) => {
      window.removeEventListener('message',receive);
      signal.removeEventListener('abort',cancel);
      clearInterval(timer);
      popup.close();
      if (code) resolve(code);
      else reject(Error());
    };
    const cancel = () => finish();
    const receive = (e:MessageEvent) => {
      if (e.origin !== location.origin || e.source !== popup || e.data?.type !== 'life-' + kind) return;
      if (e.data.state !== url.searchParams.get('state')) return cancel();
      finish(e.data.code);
    };
    const deadline = Date.now()+300000;
    const timer = setInterval(() => { if (popup.closed || Date.now()>deadline) cancel(); },500);
    window.addEventListener('message',receive);
    signal.addEventListener('abort',cancel);
    popup.location.href = url.href;
  });
}
