// Counts visits and saved videos with GoatCounter, which sets no cookies. Only
// the public site counts, and nothing about a photo is sent. Opening the page
// with #nocount stops counting in that browser, and #count starts it again.
const CODE = 'jaxofalltrades';   // the name before .goatcounter.com; empty counts nothing
const SITE = 'memeexpert.github.io';

function off() {
  try {
    if (location.hash === '#nocount') localStorage.setItem('nocount', '1');
    if (location.hash === '#count') localStorage.removeItem('nocount');
    return localStorage.getItem('nocount') === '1';
  } catch { return false; }   // storage can be blocked
}
const counting = CODE && location.hostname === SITE && !navigator.webdriver && !off();

function send(about) {
  if (!counting) return;
  try {
    const url = `https://${CODE}.goatcounter.com/count?${new URLSearchParams({ ...about, s: screen.width, rnd: Math.random().toString(36).slice(2, 7) })}`;
    if (!navigator.sendBeacon?.(url)) new Image().src = url;
  } catch { /* counting must never get in the way */ }
}

// someone who reloads or comes back within a few hours is one visit
export function countVisit() {
  const visit = () => send({ p: '/', t: 'Visits', r: document.referrer });
  if (document.visibilityState === 'visible') visit();
  else document.addEventListener('visibilitychange', visit, { once: true });
}
// every video counts (ns), even several from one person
export const countVideo = () => send({ p: 'video-export', t: 'Video exports', e: 'true', ns: 'true' });
