/* Cullen Studios web-demo stack (game-agnostic: copy this file as it is to the next game's demo; recipe in web/STACK.md).
   Cloudflare Web Analytics (cookieless page views) + Umami Cloud (cookieless custom events) + our own Cloudflare counter (anonymous visit and game counts for the private stats dashboard) + Kit (launch-email form, one list, a tag per game).
   Everything is OFF until its setting is filled in, and everything fails silently: a blocked script or a failed request never touches the game.
   No cookies, no fingerprinting, no personal data. The only outside hosts are the two analytics scripts, our own counter and, if a visitor submits the form, Kit.
   The counter gets one small anonymous message per event (name, game, page, a few yes/no "first time" flags, the referring site's name): no ID is ever sent, and the only thing kept in the browser for it is a small map of event names and dates.
   The message format is analytics/CONTRACT.md in the vibe-coding hub.

   Settings object (the one block; an empty value keeps that piece off):
     GAME_SLUG               'jupiter-approach'   short name of the game; also the Kit tag's name
     ANALYTICS_ENABLED       true/false           the one analytics switch
     ANALYTICS_HOSTS         'example.com'        comma list of hosts that may count (the live site); elsewhere nothing loads. Empty: any host
     CF_WEB_ANALYTICS_TOKEN  ''                   Cloudflare Web Analytics token
     UMAMI_SCRIPT_URL        ''                   e.g. https://cloud.umami.is/script.js
     UMAMI_WEBSITE_ID        ''                   Umami's ID for this game's site
     COUNTER_URL             ''                   our own counter, e.g. https://pulse.thecullenstudios.com/e. Empty: off. Works with or without Umami
     KIT_FORM_ID / KIT_FORM_ACTION  ''            the Kit form (the action URL from Kit's HTML embed wins over the ID)
     KIT_TAG_ID              ''                   Kit's number for the GAME_SLUG tag (sent with the email). Empty: no tag sent

   Use:  DemoStack.config(settings);               // no side effects: just reads the settings
         DemoStack.start();                        // loads the scripts, notes the visit (start({visits:false}) on a page that is not the game)
         DemoStack.track('flight_started', {...})  // an Umami event
         DemoStack.playing(true|false)             // tell it when the player is actually playing: sends play_minutes (1, 3, 5, 10, 20, 30) and play_time
         DemoStack.kitOn()                         // is the email form switched on?
         DemoStack.kitSubmit(email).then(ok, fail) // post the address to Kit; no page change
         DemoStack.share(where, {title, text}, ui)  // the Share button (Steve, Dec 7): the phone's own share sheet, else copy the link, else show it. Resolves 'native' | 'copy' | 'manual' | 'cancel'.
                                                   // where = landing | title | end_card | daily | panel | thanks. ui(how, url) shows the page's own note for 'copy' and 'manual'. Sends share_clicked and share_done.
   start() itself sends page_view (to the counter only; also with {visits:false}), return_visit (first seen on an earlier calendar day) and session_10min.
   playing() counts whole seconds, one per second, only while it is true and the tab is visible. */
(function (w) {
  'use strict';
  var C = {}, on = false, um = false, q = [], rec = null, kit = '', seen = {}, seenV = {}, pl = false, secs = 0, rep = 0, marks = {}, timer = null;
  function live() { if (!C.ANALYTICS_HOSTS) return true; var h = String(C.ANALYTICS_HOSTS).split(','); for (var i = 0; i < h.length; i++) if (h[i].replace(/\s/g, '') === location.hostname) return true; return false; }
  function add(src, attrs, onload, onerror) { var s = document.createElement('script'); s.defer = true; s.src = src; for (var k in attrs) if (attrs[k]) s.setAttribute(k, attrs[k]); if (onload) s.onload = onload; if (onerror) s.onerror = onerror; document.head.appendChild(s); }
  function key() { return (C.GAME_SLUG || 'game') + '-demo-visits'; }
  function load() { try { return JSON.parse(localStorage.getItem(key()) || 'null'); } catch (e) { return null; } }
  function save(v) { try { localStorage.setItem(key(), JSON.stringify(v)); } catch (e) {} }
  function day() { var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  function cstore(st, k, v) { try { if (v === undefined) return JSON.parse(st.getItem(k) || '{}') || {}; st.setItem(k, JSON.stringify(v)); } catch (e) { return v === undefined ? null : undefined; } }
  function count(name, props, ref) {   // one anonymous message to our own counter (analytics/CONTRACT.md section 1). Never throws, never retries.
    if (!on || !C.COUNTER_URL) return;
    try {
      var x = {}, n = 0, k, v, g = (props && props.game) || C.GAME_SLUG || '', today = day();
      for (k in (props || {})) { v = props[k]; if (n >= 8 || (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean')) continue; x[k] = typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'string' ? v.slice(0, 59) : v; n++; }
      var id = name + '|' + g + (name === 'play_minutes' ? '|' + x.m : '');
      var ls = cstore(localStorage, 'cs-seen'), ss = cstore(sessionStorage, 'cs-seen-visit');
      var s1 = ls || seen, s2 = ss || seenV;   // storage blocked: remember in memory for this page load instead
      var fv = (s2[id] || seenV[id]) ? 0 : 1, fe = (s1[id] || seen[id]) ? 0 : 1, fd = (s1[id] || seen[id]) === today ? 0 : 1;
      s1[id] = today; s2[id] = 1; seen[id] = today; seenV[id] = 1;
      if (ls) cstore(localStorage, 'cs-seen', s1); if (ss) cstore(sessionStorage, 'cs-seen-visit', s2);
      var body = JSON.stringify({ n: name, g: g, h: location.hostname, p: location.pathname, fv: fv, fd: fd, fe: fe, x: x, r: ref || '', u: (rec && rec.utm && rec.utm.utm_source) || '' }), sent = false;
      try { if (navigator.sendBeacon) sent = navigator.sendBeacon(C.COUNTER_URL, body); } catch (e) {}
      if (!sent && w.fetch) w.fetch(C.COUNTER_URL, { method: 'POST', body: body, keepalive: true, mode: 'no-cors' }).catch(function () {});
    } catch (e) {}
  }
  function track(name, props) {
    if (!on) return;
    count(name, props);
    if (!um) return;
    try { var p = {}, k; for (k in (props || {})) p[k] = props[k]; if (rec && rec.utm) for (k in rec.utm) p[k] = rec.utm[k];
      if (w.umami && typeof w.umami.track === 'function') w.umami.track(name, p); else if (q.length < 40) q.push([name, p]);   // events before the script arrives wait in a short queue
    } catch (e) {}
  }
  function report() { if (!on) return; while (secs - rep > 0) { var d = Math.min(secs - rep, 3600); rep += d; count('play_time', { s: d }); } }   // seconds played since the last report (our counter only, in chunks of at most an hour)
  function tick() {
    if (!pl || (document.hidden)) return;
    secs++;
    var ms = [1, 3, 5, 10, 20, 30];
    for (var i = 0; i < ms.length; i++) if (secs >= ms[i] * 60 && !marks[ms[i]]) { marks[ms[i]] = 1; if (on) count('play_minutes', { m: ms[i] }); }
  }
  function playing(b) {   // the game says the player is flying / playing right now (true) or is not (false: landed, crashed, paused, in a menu)
    try {
      pl = !!b;
      if (pl && !timer && on) timer = setInterval(tick, 1000);
      else if (!pl && timer) { clearInterval(timer); timer = null; }
    } catch (e) {}
    return api;
  }
  function config(settings) { C = settings || {}; kit = C.KIT_FORM_ACTION || (C.KIT_FORM_ID ? 'https://app.kit.com/forms/' + encodeURIComponent(C.KIT_FORM_ID) + '/subscriptions' : ''); return api; }
  function start(opt) {
    opt = opt || {};
    var ok = !!C.ANALYTICS_ENABLED && live();
    on = ok; um = false;
    try { if (ok && C.CF_WEB_ANALYTICS_TOKEN) add('https://static.cloudflareinsights.com/beacon.min.js', { 'data-cf-beacon': JSON.stringify({ token: C.CF_WEB_ANALYTICS_TOKEN }) }); } catch (e) {}
    if (!on) return api;
    try {
      if (C.UMAMI_SCRIPT_URL && C.UMAMI_WEBSITE_ID) { um = true; add(C.UMAMI_SCRIPT_URL, { 'data-website-id': C.UMAMI_WEBSITE_ID, 'data-domains': C.ANALYTICS_HOSTS || '' },
        function () { try { var a = q.splice(0); if (w.umami && typeof w.umami.track === 'function') for (var i = 0; i < a.length; i++) w.umami.track(a[i][0], a[i][1]); } catch (e) {} },
        function () { um = false; q.length = 0; }); }   // blocked: stop quietly
    } catch (e) { um = false; }
    if (pl && !timer) timer = setInterval(tick, 1000);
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
    var ref = ''; try { if (document.referrer) { var rh = new URL(document.referrer).hostname; if (rh && rh !== location.hostname) ref = rh; } } catch (e) {}
    count('page_view', {}, ref);
    try { document.addEventListener('visibilitychange', function () { if (document.hidden) report(); }); w.addEventListener('pagehide', report); } catch (e) {}
    if (opt.visits === false) return api;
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
  function shareUrl(where) { return 'https://' + (C.SHARE_HOST || ((C.GAME_SLUG || 'game') + '.thecullenstudios.com')) + '/?utm_source=share_' + encodeURIComponent(where) + '&utm_medium=share'; }
  function copyText(t) {   // true if the link went to the clipboard
    function old() { try { var a = document.createElement('textarea'); a.value = t; a.setAttribute('readonly', ''); a.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'; document.body.appendChild(a); a.select(); a.setSelectionRange(0, t.length); var ok = document.execCommand('copy'); document.body.removeChild(a); return ok; } catch (e) { return false; } }
    try { if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).then(function () { return true; }, function () { return old(); }); } catch (e) {}
    return Promise.resolve(old());
  }
  function share(where, words, ui) {
    var url = shareUrl(where), data = { title: (words && words.title) || '', text: (words && words.text) || '', url: url };
    track('share_clicked', { from: where });
    function done(how) { track('share_done', { from: where, how: how }); try { if (ui && how !== 'native') ui(how, url); } catch (e) {} return how; }
    function fallback() { return copyText(url).then(function (ok) { if (ok) return done('copy'); try { if (ui) ui('manual', url); } catch (e) {} return 'manual'; }); }
    try { if (navigator.share) return navigator.share(data).then(function () { return done('native'); }, function (e) { return e && e.name === 'AbortError' ? 'cancel' : fallback(); }); } catch (e) {}
    return fallback();
  }
  var api = w.DemoStack = { config: config, start: start, track: track, playing: playing, kitOn: function () { return !!kit; }, kitSubmit: kitSubmit, share: share, shareUrl: shareUrl, validEmail: validEmail };
})(window);
