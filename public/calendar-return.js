const params = new URLSearchParams(location.search);
history.replaceState(null, '', location.pathname);
if (window.opener) {
  window.opener.postMessage({ type:'life-calendar', code:params.get('code'), state:params.get('state') }, location.origin);
  window.close();
}
