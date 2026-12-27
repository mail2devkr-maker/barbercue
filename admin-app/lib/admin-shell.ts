/** Pure helpers for the FastQue Admin shell (kept free of React Native imports so tests run in node). */

export const ADMIN_HOME = "https://fastque.com/dashboard/admin";
const ALLOWED_HOSTS = new Set(["fastque.com", "www.fastque.com"]);

/** Only the live portal (https) loads inside the app; everything else opens outside it. */
export function isAllowedUrl(url: string): boolean {
  if (url.startsWith("about:") || url.startsWith("blob:") || url.startsWith("data:")) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && ALLOWED_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

export function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^\.+/, "").trim();
  return cleaned.length > 0 ? cleaned.slice(0, 120) : "fastque-export";
}

export type BridgeMessage =
  | { type: "download"; name: string; mime: string; base64: string }
  | { type: "download-error" }
  | { type: "open"; url: string };

/**
 * The portal exports Excel/CSV/PDF by clicking a temporary <a download href="blob:..."> link,
 * which an Android WebView cannot save on its own. Catch those clicks, read the blob, and hand
 * it to the app as base64. window.open (new tabs) is routed through the app as well.
 */
export const DOWNLOAD_BRIDGE = `
(function () {
  if (window.__fqAdminBridge) return;
  window.__fqAdminBridge = true;
  function send(msg) { window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }
  function isFileHref(href) { return href.indexOf("blob:") === 0 || href.indexOf("data:") === 0; }
  function grab(href, name) {
    fetch(href).then(function (r) { return r.blob(); }).then(function (blob) {
      var reader = new FileReader();
      reader.onloadend = function () {
        var data = String(reader.result || "");
        send({ type: "download", name: name || "fastque-export", mime: blob.type || "application/octet-stream", base64: data.slice(data.indexOf(",") + 1) });
      };
      reader.readAsDataURL(blob);
    }).catch(function () { send({ type: "download-error" }); });
  }
  var originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    var href = this.href || "";
    if (this.hasAttribute("download") && isFileHref(href)) { grab(href, this.getAttribute("download")); return; }
    return originalClick.apply(this, arguments);
  };
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[download]") : null;
    if (a && isFileHref(a.href || "")) { e.preventDefault(); grab(a.href, a.getAttribute("download")); }
  }, true);
  window.open = function (url) { if (url) send({ type: "open", url: String(url) }); return null; };
})();
true;
`;
