/* text-us.js — the floating "Text us" button, the desktop QR panel, and the
   wiring for the /text-us page.

   WHAT IT IS FOR. Texts go to the BVO Grasshopper line (877) 777-1948 and land
   in the shared team inbox. Every pre-filled message carries a ref tag so the
   inbox itself tells us where the text came from — BVO-M from a phone tap,
   BVO-QR from a scanned QR, BVO-P from someone who reached /text-us by link.
   Staff must leave the "(ref: …)" in place; it is the only volume measurement
   that counts real texts rather than attempts. The spec is
   BVO_TEXT_US_WRITEUP.md in the project root; GVS runs the same thing.

   ⚠️ IT MUST BE LOADED WITH A NONCE, not by host. The write-up says
   script-src 'self' is enough. It is not, for this site: CSP_DIRECTIVES in
   src/server.js puts 'strict-dynamic' in script-src, and in a CSP3 browser
   'strict-dynamic' VOIDS every host-source and 'unsafe-inline' in that
   directive. A plain <script src="/js/text-us.js"> would be blocked outright
   and the button would simply never appear — on the live site only, since the
   policy is what differs. See the tag in views/layouts/main.ejs, which carries
   cspNonce the same way site.js and carousels.js do.

   ⚠️ IT IS NOT AT bottom:16px. The write-up's position collides with
   #scrollTopBtn, which site-bundle.css fixes at right:16px/bottom:16px below
   640px and right:24px/bottom:24px above it. Verified on the live homepage
   2026-11-29: scrollTopBtn is the ONLY fixed element in that corner (Tidio is
   not configured — TIDIO_PUBLIC_KEY is unset, so the chat widget that would
   also dock there never renders). So this sits 80px up, clear of both bands,
   rather than moving to the left edge. If a chat widget is ever switched on,
   this is the line to revisit.

   No CSS file, no new class. Everything is set through element.style, which
   style-src does not govern, so nothing here depends on a site-bundle.css
   rebuild or a ?v= bump to be correct. */
(function () {
  try {
    var N = '+18777771948', D = '(877) 777-1948',
        RM = 'BVO-M', RQ = 'BVO-QR', RP = 'BVO-P',
        Q = '/images/bvo_qr.svg',   // QR image path
        P = '/text-us',             // page route — the QR encodes this exact path
        B = 'Hi! I have a question about a vanity. (ref: ',
        mob = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

    /* sms:+1…?&body=… — the odd-looking "?&" is deliberate. It is the one
       form both iOS and Android honour; "?body=" works on Android and is
       ignored by older iOS. */
    function sms(r) { return 'sms:' + N + '?&body=' + encodeURIComponent(B + r + ')'); }

    /* Both tags are optional by design. GA4 and the Meta pixel are already on
       every BVO page (verified live 2026-11-29: window.gtag and window.fbq
       both present), but a visitor who opted out at /privacy-choices, or who
       sends Global Privacy Control, never receives the pixel — see
       src/services/adPrivacy.js. The button must still work for them, so
       every call is guarded and nothing here loads a tag of its own. */
    function ev(n) {
      try { window.gtag && gtag('event', n); } catch (e) {}
      try { window.fbq && fbq('trackCustom', n); } catch (e) {}
    }
    var IC = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:middle"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

    function panel() {
      var o = document.getElementById('rfl-tx');
      if (o) { o.style.display = 'flex'; return; }
      o = document.createElement('div');
      o.id = 'rfl-tx';
      o.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:2147483000;display:flex;align-items:center;justify-content:center';
      o.innerHTML = '<div role="dialog" aria-label="Text us" style="background:#fff;color:#222;border-radius:12px;padding:24px 28px;max-width:340px;text-align:center;position:relative;font-size:15px;line-height:1.4">' +
        '<button type="button" aria-label="Close" data-x="1" style="position:absolute;top:6px;right:10px;border:0;background:none;font-size:26px;line-height:1;cursor:pointer;color:#333">&times;</button>' +
        '<div style="font-size:20px;font-weight:700;color:#053170;margin:0 0 6px">Text us from your phone</div>' +
        '<div style="margin:0 0 12px">Scan with your phone camera to start a text to our team.</div>' +
        '<img src="' + Q + '" width="200" height="200" alt="QR code to text us" style="display:block;margin:0 auto">' +
        '<div style="margin:12px 0 6px">Or text <b>' + D + '</b></div>' +
        '<button type="button" data-c="1" style="border:1px solid #053170;background:#fff;color:#053170;border-radius:6px;padding:6px 14px;cursor:pointer">Copy number</button></div>';
      document.body.appendChild(o);
      /* One delegated listener on the overlay rather than three handlers:
         the close button, the backdrop and Copy number are all inside it. */
      o.addEventListener('click', function (e) {
        var t = e.target;
        if (t === o || t.getAttribute('data-x')) o.style.display = 'none';
        if (t.getAttribute('data-c')) {
          try { navigator.clipboard.writeText(D); t.textContent = 'Copied'; } catch (x) {}
          ev('rfl_text_copy');
        }
      });
    }

    /* wire() is run over the floating button AND over any hand-placed link to
       /text-us (footer, a CMS page, a Facebook "Contact us" button pointed at
       the page). data-rfltx makes it idempotent; #rfl-tx-start is skipped
       because that one is the /text-us page's own button, handled in init(). */
    function wire(a) {
      if (a.getAttribute('data-rfltx') || a.id === 'rfl-tx-start') return;
      a.setAttribute('data-rfltx', '1');
      a.setAttribute('aria-label', 'Text us');
      a.href = mob ? sms(RM) : P;
      a.addEventListener('click', function (e) {
        if (mob) { ev('rfl_text_tap'); }
        else { e.preventDefault(); ev('rfl_text_panel_open'); panel(); }
      });
    }

    function init() {
      /* Floating button. Skipped on /text-us itself, where the page already
         has a full-width "Start text" button and a second floating one would
         just cover it. */
      if (location.pathname !== P && !document.getElementById('rfl-tx-btn')) {
        var a = document.createElement('a');
        a.id = 'rfl-tx-btn';
        a.innerHTML = IC + ' Text us';
        /* bottom:80px — see the header. z-index sits below the panel's
           2147483000 and above everything the storefront uses (#scrollTopBtn
           is 900, the cart drawer and header are lower still). */
        a.style.cssText = 'position:fixed;right:16px;bottom:80px;z-index:2147482000;background:#053170;color:#fff;border:2px solid #f2d51b;border-radius:28px;padding:12px 18px;font:600 16px/1 system-ui,sans-serif;text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.25);display:flex;gap:8px;align-items:center';
        document.body.appendChild(a);
        wire(a);
      }
      document.querySelectorAll('a[href$="' + P + '"]').forEach(wire);

      /* /text-us page: tag the Start text button. The href in the template is
         a plain untagged fallback for a no-JS visitor; this replaces it with
         the tagged version, BVO-QR when the visitor arrived by scanning and
         BVO-P otherwise. __rflTxP guards against a double bind. */
      if (location.pathname === P && !window.__rflTxP) {
        var s = document.getElementById('rfl-tx-start');
        if (s) {
          window.__rflTxP = 1;
          var qr = /src=qr/.test(location.search);
          if (qr) ev('rfl_text_qr_scan');
          s.href = sms(qr ? RQ : RP);
          s.addEventListener('click', function () { ev('rfl_text_start'); });
        }
      }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  } catch (e) {}
})();
