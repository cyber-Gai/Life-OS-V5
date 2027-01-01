import {useLayoutEffect,type RefObject} from 'react';

// Safari pans the visual viewport separately from the layout viewport.
// Anchor to its measured bottom, including intermediate keyboard animation frames.
export function useTalkViewport(room:RefObject<HTMLElement>,stream:RefObject<HTMLElement>,dump:boolean){
  useLayoutEffect(()=>{
    const el=room.current!,view=window.visualViewport;
    let frame=0,timer=0;
    let settled=innerHeight;
    let width=innerWidth;
    function measure(){
      const h=view?.height??innerHeight;
      if(width!==innerWidth){width=innerWidth;settled=innerHeight}
      const focused=el.contains(document.activeElement)&&document.activeElement?.matches('textarea,input,select');
      if(!focused)settled=Math.max(settled,innerHeight);
      const mobile=innerWidth<=920;
      const keyboard=mobile&&!dump&&(view?.scale??1)<=1.05&&
        (innerHeight-h>85||!!focused&&settled-h>85);
      const thread=stream.current;
      const pinned=thread&&thread.scrollHeight-thread.scrollTop-thread.clientHeight<48;
      el.classList.toggle('typing',keyboard);
      if(keyboard){
        // Absolute document coordinates. pageTop already includes Safari's
        // visual pan and document scroll. Never correct it again using a
        // fixed element's bounding rect during the keyboard animation.
        const top=view?.pageTop ?? window.scrollY;
        el.style.height=Math.floor(h)+'px';
        el.style.top=Math.max(0,top)+'px';
      }else{
        el.style.removeProperty('top');
        const dock=document.querySelector('.dock');
        const clearance=dock?Math.max(122,(parseFloat(getComputedStyle(dock).bottom)||0)+108):12;
        const y=el.getBoundingClientRect().top+window.scrollY;
        el.style.height=Math.max(244,h-clearance-y)+'px';
      }
      if(pinned&&thread&&!dump)thread.scrollTop=thread.scrollHeight;
    }
    function queue(){
      if(!frame)frame=requestAnimationFrame(()=>{frame=0;measure()});
      clearTimeout(timer);timer=window.setTimeout(measure,320);
    }
    const observer=new ResizeObserver(queue);
    if(el.previousElementSibling)observer.observe(el.previousElementSibling);
    measure();
    const events=['resize','scroll','focusin','focusout','orientationchange','pageshow'];
    events.forEach(n=>window.addEventListener(n,queue));
    view?.addEventListener('resize',queue);view?.addEventListener('scroll',queue);
    return ()=>{
      observer.disconnect();cancelAnimationFrame(frame);clearTimeout(timer);
      events.forEach(n=>window.removeEventListener(n,queue));
      view?.removeEventListener('resize',queue);view?.removeEventListener('scroll',queue);
    };
  },[dump,room,stream]);
}
