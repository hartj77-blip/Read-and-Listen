// Visitor counts, through GoatCounter (https://www.goatcounter.com): no cookies, no ids, no outside script.
// Off until config.js names the GoatCounter account. Nothing in Kids mode is ever counted.
(() => {
  const code = window.READALONG_COUNTER || '', KEY = 'ra:nocount';
  const off = () => { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } };
  const owner = (window.READALONG_REPO || '').split('/')[0].toLowerCase(), host = location.hostname;
  const ours = !/^(localhost|127\.|10\.|192\.168\.|\[?::1)/.test(host) && location.protocol === 'https:'
    && (!host.endsWith('.github.io') || host === owner + '.github.io');   // a fork's visitors aren't ours to count
  let first = true;
  window.counter = {
    get on() { return !!code && !off(); },
    set(on) { try { on ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, '1'); } catch (e) {} },
    // path: "/catalog", "/read/giftofmagi"; an event: "play/giftofmagi"
    count(path, title, event) {
      if (!code || !ours || off() || navigator.webdriver) return;
      const q = new URLSearchParams({ p: path, t: title || '', s: screen.width, rnd: Math.random().toString(36).slice(2, 7) });
      if (event) q.set('e', 'true');
      else if (first) {   // where they came from: another site's address, or ?utm_source=… / ?ref=… on the link
        first = false;
        try { if (document.referrer && new URL(document.referrer).host !== location.host) q.set('r', document.referrer); } catch (e) {}
        if (location.search) q.set('q', location.search);
      }
      const url = `https://${code}.goatcounter.com/count?${q}`;
      try { if (navigator.sendBeacon?.(url)) return; } catch (e) {}
      new Image().src = url;
    },
  };
})();
