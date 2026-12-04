/* Cullen Studios web-demo stack (game-agnostic: copy this file as it is to the next game's demo; recipe in web/STACK.md).
   Cloudflare Web Analytics (cookieless page views) + Umami Cloud (cookieless custom events) + Kit (launch-email form, one list, a tag per game).
   Everything is OFF until its setting is filled in, and everything fails silently: a blocked script or a failed request never touches the game.
   No cookies, no fingerprinting, no personal data. The only outside hosts are the two analytics scripts and, if a visitor submits the form, Kit.

   Settings object (the one block; an empty value keeps that piece off):
     GAME_SLUG               'jupiter-approach'   short name of the game; also the Kit tag's name
     ANALYTICS_ENABLED       true/false           the one analytics switch
     ANALYTICS_HOSTS         'example.com'        comma list of hosts that may count (the live site); elsewhere nothing loads. Empty: any host
     CF_WEB_ANALYTICS_TOKEN  ''                   Cloudflare Web Analytics token
     UMAMI_SCRIPT_URL        ''                   e.g. https://cloud.umami.is/script.js
     UMAMI_WEBSITE_ID        ''                   Umami's ID for this game's site
     KIT_FORM_ID / KIT_FORM_ACTION  ''            the Kit form (the action URL from Kit's HTML embed wins over the ID)
     KIT_TAG_ID              ''                   Kit's number for the GAME_SLUG tag (sent with the email). Empty: no tag sent

   Use:  DemoStack.config(settings);               // no side effects: just reads the settings
         DemoStack.start();                        // loads the scripts, notes the visit (start({visits:false}) on a page that is not the game)
         DemoStack.track('flight_started', {...})  // an Umami event
         DemoStack.kitOn()                         // is the email form switched on?
         DemoStack.kitSubmit(email).then(ok, fail) // post the address to Kit; no page change
   start() itself sends return_visit (first seen on an earlier calendar day) and session_10min. */
(function (w) {
  'use strict';
  var C = {}, on = false, q = [], rec = null, kit = '';
  function live() { if (!C.ANALYTICS_HOSTS) return true; var h = String(C.ANALYTICS_HOSTS).split(','); for (var i = 0; i < h.length; i++) if (h[i].replace(/\s/g, '') === location.hostname) return true; return false; }
  function add(src, attrs, onload, onerror) { var s = document.createElement('script'); s.defer = true; s.src = src; for (var k in attrs) if (attrs[k]) s.setAttribute(k, attrs[k]); if (onload) s.onload = onload; if (onerror) s.onerror = onerror; document.head.appendChild(s); }
  function key() { return (C.GAME_SLUG || 'game') + '-demo-visits'; }
  function load() { try { return JSON.parse(localStorage.getItem(key()) || 'null'); } catch (e) { return null; } }
  function save(v) { try { localStorage.setItem(key(), JSON.stringify(v)); } catch (e) {} }
  function day() { var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  function track(name, props) {
    if (!on) return;
    try { var p = {}, k; for (k in (props || {})) p[k] = props[k]; if (rec && rec.utm) for (k in rec.utm) p[k] = rec.utm[k];
      if (w.umami && typeof w.umami.track === 'function') w.umami.track(name, p); else if (q.length < 40) q.push([name, p]);   // events before the script arrives wait in a short queue
    } catch (e) {}
  }
  function config(settings) { C = settings || {}; kit = C.KIT_FORM_ACTION || (C.KIT_FORM_ID ? 'https://app.kit.com/forms/' + encodeURIComponent(C.KIT_FORM_ID) + '/subscriptions' : ''); return api; }
  function start(opt) {
    opt = opt || {};
    var ok = !!C.ANALYTICS_ENABLED && live();
    try { if (ok && C.CF_WEB_ANALYTICS_TOKEN) add('https://static.cloudflareinsights.com/beacon.min.js', { 'data-cf-beacon': JSON.stringify({ token: C.CF_WEB_ANALYTICS_TOKEN }) }); } catch (e) {}
    on = ok && !!(C.UMAMI_SCRIPT_URL && C.UMAMI_WEBSITE_ID);
    if (!on) return api;
    try {
      add(C.UMAMI_SCRIPT_URL, { 'data-website-id': C.UMAMI_WEBSITE_ID, 'data-domains': C.ANALYTICS_HOSTS || '' },
        function () { try { var a = q.splice(0); if (w.umami && typeof w.umami.track === 'function') for (var i = 0; i < a.length; i++) w.umami.track(a[i][0], a[i][1]); } catch (e) {} },
        function () { on = false; q.length = 0; });   // blocked: stop quietly
    } catch (e) { on = false; return api; }
    if (opt.visits === false) return api;
    var ret = false, today = day();
    try {
      rec = load();
      if (!rec || !rec.id) {   // first visit from this browser: a random number (it identifies nothing and is never sent), today's date, and the UTM tags that brought them
        var utm = null, m, re = /[?&](utm_source|utm_medium|utm_campaign)=([^&#]*)/g;
        while ((m = re.exec(location.search))) { var v = ''; try { v = decodeURIComponent(m[2].replace(/\+/g, ' ')); } catch (e) {} v = v.replace(/[^\w.\-+ ]/g, '').slice(0, 60); if (v) { utm = utm || {}; utm[m[1]] = v; } }
        var id = (w.crypto && w.crypto.randomUUID) ? w.crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);
        rec = { id: id, first: today, last: today, utm: utm }; save(rec);
      } else if (rec.last !== today) { ret = true; rec.last = today; save(rec); }
    } catch (e) { rec = null; }
    if (ret) track('return_visit', { first_day: rec.first });
    setTimeout(function () { track('session_10min'); }, 600000);
    return api;
  }
  function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v || ''); }
  function kitSubmit(email) {   // Kit's own form fields; the response cannot be read from another site, so a request that went out counts as sent
    if (!kit) return Promise.reject(new Error('no form'));
    var fd = new FormData(); fd.append('email_address', email); if (C.KIT_TAG_ID) fd.append('tags[]', C.KIT_TAG_ID);
    return fetch(kit, { method: 'POST', body: fd, mode: 'no-cors' }).then(function () { track('notify_me_submitted', { game: C.GAME_SLUG || '' }); });
  }
  var api = w.DemoStack = { config: config, start: start, track: track, kitOn: function () { return !!kit; }, kitSubmit: kitSubmit, validEmail: validEmail };
})(window);
