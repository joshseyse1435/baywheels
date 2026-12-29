// Counts visits with Vercel Web Analytics: one per page load, no cookies. Only on the live site.
// What comes after # (stations, routes) is cut off first, so nobody's station is ever sent.
if (location.hostname === 'lastbikestanding.vercel.app') {
  let sent = false;
  window.va = (...a) => { (window.vaq = window.vaq || []).push(a); };
  window.va('beforeSend', e => { if (e.type === 'pageview') { if (sent) return null; sent = true; } return {...e, url: e.url.split('#')[0]}; });
  const s = document.createElement('script');
  s.defer = true; s.src = '/_vercel/insights/script.js'; document.head.append(s);
}
