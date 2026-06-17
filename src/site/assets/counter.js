/**
 * Hit-counter hydration (LOOP.md / AD-1).
 *
 * On page load: compute a browser fingerprint LOCALLY (a stable hash of
 * non-invasive browser/device signals — nothing is collected beyond what the
 * browser already exposes, and only the hash ever leaves the machine), POST
 * it to the counter API, and render the returned unique-visitor count into
 * the #hit-counter element. Every failure path is silent: the counter is
 * decorative and must never break the page (graceful degradation).
 */
(function () {
  "use strict";

  function signals() {
    var n = navigator;
    var s = window.screen || {};
    return [
      n.userAgent || "",
      n.language || "",
      (n.languages || []).join(","),
      n.platform || "",
      String(n.hardwareConcurrency || ""),
      String(n.maxTouchPoints || ""),
      String(s.width || "") + "x" + String(s.height || "") + "x" + String(s.colorDepth || ""),
      String(new Date().getTimezoneOffset()),
      (Intl.DateTimeFormat().resolvedOptions() || {}).timeZone || "",
    ].join("|");
  }

  /** FNV-1a — fallback when SubtleCrypto is unavailable (e.g. plain http). */
  function fnv1a(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 0x01000193) >>> 0;
    }
    return ("0000000" + h.toString(16)).slice(-8);
  }

  function fingerprint() {
    var input = signals();
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      return window.crypto.subtle
        .digest("SHA-256", new TextEncoder().encode(input))
        .then(function (buf) {
          var bytes = new Uint8Array(buf);
          var hex = "";
          for (var i = 0; i < bytes.length; i++) {
            hex += ("0" + bytes[i].toString(16)).slice(-2);
          }
          return hex;
        })
        .catch(function () {
          return fnv1a(input);
        });
    }
    return Promise.resolve(fnv1a(input));
  }

  function hydrate() {
    var el = document.getElementById("hit-counter");
    if (!el) return;
    var endpoint = el.getAttribute("data-endpoint") || "/api/hits";
    fingerprint()
      .then(function (fp) {
        return fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ fingerprint: fp }),
        });
      })
      .then(function (res) {
        if (!res.ok) return null;
        return res.json();
      })
      .then(function (data) {
        if (data && typeof data.count === "number") {
          el.textContent = String(data.count);
        }
      })
      .catch(function () {
        /* counter unavailable — page is unaffected by design */
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", hydrate);
  } else {
    hydrate();
  }
})();
