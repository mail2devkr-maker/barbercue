/* eslint-disable @typescript-eslint/no-require-imports */
// Response compression for the FastQue web server: br -> zstd -> gzip -> identity.
//
// Next.js `next start` only does gzip. This wraps the raw Node response so every text response
// (HTML, RSC payloads, JS, CSS, JSON, SVG...) is compressed with the best encoding the browser
// accepts. Two modes:
//   - Immutable build assets (/_next/static/**): buffered, compressed ONCE at maximum strength and
//     cached in memory, so every later request is served pre-compressed at no CPU cost.
//   - Everything else (SSR HTML, RSC streams): streamed with fast levels and flushed after every
//     chunk, so streaming/Suspense still paints progressively.
// Responses that already carry a Content-Encoding (e.g. API responses the backend compressed
// itself and Next proxies through) are left untouched.
"use strict";

const zlib = require("node:zlib");

const THRESHOLD_BYTES = 1024;
const STATIC_PREFIX = "/_next/static/";
const STATIC_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const STATIC_BUFFER_MAX_BYTES = 8 * 1024 * 1024;

const hasZstd = typeof zlib.createZstdCompress === "function" && typeof zlib.zstdCompressSync === "function";

function supportedEncodings() {
  // Measured on the real build: br beat zstd for both static assets (q11 vs 19: 357 KB vs 381 KB of
  // JS/CSS on the home page; gzip 429 KB) and streamed HTML (q5 vs 3). zstd stays as the choice for
  // clients that do not accept br.
  return hasZstd ? ["br", "zstd", "gzip"] : ["br", "gzip"];
}

/** RFC 9110 negotiation; q-values respected, q=0 disables, server preference breaks ties. */
function negotiate(acceptEncoding, supported = supportedEncodings()) {
  if (!acceptEncoding || !String(acceptEncoding).trim()) return "identity";
  const q = new Map();
  for (const item of String(acceptEncoding).split(",")) {
    const [rawName, ...params] = item.trim().split(";");
    const name = (rawName || "").trim().toLowerCase();
    if (!name) continue;
    let quality = 1;
    for (const p of params) {
      const m = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(p);
      if (m) {
        const v = Number(m[1]);
        quality = Number.isFinite(v) && v >= 0 && v <= 1 ? v : 0;
      }
    }
    if (!q.has(name) || quality > q.get(name)) q.set(name, quality);
  }
  const wildcard = q.get("*");
  let best = "identity";
  let bestQ = 0;
  for (const enc of supported) {
    const v = q.has(enc) ? q.get(enc) : wildcard ?? 0;
    if (v > bestQ) {
      best = enc;
      bestQ = v;
    }
  }
  return best;
}

function isCompressibleType(contentType) {
  if (!contentType) return false;
  const t = String(contentType).split(";")[0].trim().toLowerCase();
  if (t === "text/event-stream") return false;
  return (
    t.startsWith("text/") ||
    t === "application/javascript" ||
    t === "application/json" ||
    t === "application/manifest+json" ||
    t === "application/ld+json" ||
    t === "application/xml" ||
    t === "application/rss+xml" ||
    t === "application/atom+xml" ||
    t === "image/svg+xml" ||
    t === "font/ttf" ||
    t === "font/otf" ||
    t === "application/vnd.ms-fontobject" ||
    t.endsWith("+json") ||
    t.endsWith("+xml")
  );
}

/** Max-strength one-shot compression for immutable assets. */
function compressBufferMax(buf, encoding) {
  if (encoding === "zstd") {
    return zlib.zstdCompressSync(buf, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 19 } });
  }
  if (encoding === "br") {
    return zlib.brotliCompressSync(buf, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length,
        [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
      },
    });
  }
  return zlib.gzipSync(buf, { level: 9 });
}

/** Fast streaming compressor for dynamic responses. */
function createStream(encoding) {
  if (encoding === "zstd") {
    return zlib.createZstdCompress({ params: { [zlib.constants.ZSTD_c_compressionLevel]: 3 } });
  }
  if (encoding === "br") {
    return zlib.createBrotliCompress({
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 5,
        [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
      },
    });
  }
  return zlib.createGzip({ level: 6 });
}

class StaticCache {
  constructor(maxBytes = STATIC_CACHE_MAX_BYTES) {
    this.maxBytes = maxBytes;
    this.bytes = 0;
    this.map = new Map();
  }
  get(key) {
    const v = this.map.get(key);
    if (!v) return undefined;
    this.map.delete(key);
    this.map.set(key, v); // LRU touch
    return v;
  }
  set(key, value) {
    if (value.length > this.maxBytes) return;
    if (this.map.has(key)) {
      this.bytes -= this.map.get(key).length;
      this.map.delete(key);
    }
    this.map.set(key, value);
    this.bytes += value.length;
    while (this.bytes > this.maxBytes) {
      const [oldest, buf] = this.map.entries().next().value;
      this.map.delete(oldest);
      this.bytes -= buf.length;
    }
  }
}

function appendVary(res) {
  const current = res.getHeader("Vary");
  const value = Array.isArray(current) ? current.join(", ") : current ? String(current) : "";
  if (value === "*" || /(^|,)\s*accept-encoding\s*(,|$)/i.test(value)) return;
  res.setHeader("Vary", value ? `${value}, Accept-Encoding` : "Accept-Encoding");
}

/**
 * Patches `res` so that whatever the handler writes is compressed when appropriate.
 * Must be called before the request handler writes anything.
 */
function compressResponse(req, res, cache = defaultCache) {
  const encoding = negotiate(req.headers["accept-encoding"]);
  const method = (req.method || "GET").toUpperCase();
  const url = (req.url || "").split("?")[0];
  const isStatic = url.startsWith(STATIC_PREFIX);

  // Even an identity response varies on Accept-Encoding when a compressed variant could exist.
  const origWriteHead = res.writeHead;
  const origWrite = res.write;
  const origEnd = res.end;
  const origFlushHeaders = res.flushHeaders;

  let decided = false;
  let mode = "pass"; // pass | stream | buffer
  let stream = null;
  let chunks = [];
  let bufferedBytes = 0;
  let headArgs = null;

  function restore() {
    res.writeHead = origWriteHead;
    res.write = origWrite;
    res.end = origEnd;
    res.flushHeaders = origFlushHeaders;
  }

  function decide(firstChunk, ending) {
    if (decided) return;
    decided = true;
    if (headArgs) {
      // Apply status/headers passed to writeHead without sending them yet.
      const [statusCode, reasonOrHeaders, maybeHeaders] = headArgs;
      res.statusCode = statusCode;
      const hdrs = typeof reasonOrHeaders === "object" ? reasonOrHeaders : maybeHeaders;
      if (typeof reasonOrHeaders === "string") res.statusMessage = reasonOrHeaders;
      if (hdrs && !Array.isArray(hdrs)) for (const [k, v] of Object.entries(hdrs)) if (v !== undefined) res.setHeader(k, v);
      headArgs = null;
    }
    const status = res.statusCode;
    const contentType = res.getHeader("Content-Type");
    const compressible = isCompressibleType(contentType);
    if (compressible) appendVary(res);
    const cacheControl = String(res.getHeader("Cache-Control") || "");
    const length = Number(res.getHeader("Content-Length"));
    const firstLen = firstChunk ? Buffer.byteLength(firstChunk) : 0;
    const tooSmall = Number.isFinite(length) ? length < THRESHOLD_BYTES : ending && firstLen < THRESHOLD_BYTES;
    if (
      encoding === "identity" ||
      method === "HEAD" ||
      status < 200 ||
      status === 204 ||
      status === 206 ||
      status === 304 ||
      res.getHeader("Content-Encoding") ||
      /\bno-transform\b/i.test(cacheControl) ||
      !compressible ||
      tooSmall
    ) {
      mode = "pass";
      return;
    }
    res.removeHeader("Content-Length");
    res.removeHeader("ETag"); // the representation changes; a stale strong ETag would be wrong
    res.setHeader("Content-Encoding", encoding);
    if (isStatic && status === 200) {
      mode = "buffer";
      return;
    }
    mode = "stream";
    stream = createStream(encoding);
    stream.on("data", (c) => origWrite.call(res, c));
    stream.on("end", () => origEnd.call(res));
    stream.on("error", () => res.destroy());
  }

  function finishBuffer() {
    const body = Buffer.concat(chunks);
    chunks = [];
    const key = `${encoding}:${url}`;
    let out = cache.get(key);
    if (!out) {
      out = compressBufferMax(body, encoding);
      cache.set(key, out);
    }
    res.setHeader("Content-Length", String(out.length));
    origEnd.call(res, out);
  }

  res.writeHead = function writeHead(...args) {
    if (!decided) {
      headArgs = args;
      return res;
    }
    return origWriteHead.apply(res, args);
  };

  // Next.js calls res.flush() (when present) after each streamed chunk.
  res.flush = function flush() {
    if (stream) stream.flush();
  };

  res.flushHeaders = function flushHeaders() {
    if (!decided) decide(null, false);
    return origFlushHeaders ? origFlushHeaders.call(res) : undefined;
  };

  res.write = function write(chunk, encodingArg, cb) {
    if (!decided) decide(chunk, false);
    if (mode === "pass") {
      restore();
      return origWrite.call(res, chunk, encodingArg, cb);
    }
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encodingArg === "string" ? encodingArg : "utf8");
    if (typeof encodingArg === "function") cb = encodingArg;
    if (mode === "buffer") {
      chunks.push(buf);
      bufferedBytes += buf.length;
      if (bufferedBytes > STATIC_BUFFER_MAX_BYTES) {
        // Unexpectedly large: fall back to streaming what we have and the rest.
        mode = "stream";
        stream = createStream(encoding);
        stream.on("data", (c) => origWrite.call(res, c));
        stream.on("end", () => origEnd.call(res));
        stream.on("error", () => res.destroy());
        for (const c of chunks) stream.write(c);
        chunks = [];
      }
      if (cb) process.nextTick(cb);
      return true;
    }
    const ok = stream.write(buf);
    stream.flush(); // keep SSR/RSC streaming progressive
    if (!ok) stream.once("drain", () => res.emit("drain"));
    if (cb) process.nextTick(cb);
    return ok;
  };

  res.end = function end(chunk, encodingArg, cb) {
    if (typeof chunk === "function") {
      cb = chunk;
      chunk = undefined;
    } else if (typeof encodingArg === "function") {
      cb = encodingArg;
      encodingArg = undefined;
    }
    if (!decided) decide(chunk, true);
    if (mode === "pass") {
      restore();
      if (headArgs) {
        origWriteHead.apply(res, headArgs);
        headArgs = null;
      }
      return origEnd.call(res, chunk, encodingArg, cb);
    }
    if (chunk !== undefined && chunk !== null && chunk !== "") {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encodingArg === "string" ? encodingArg : "utf8");
      if (mode === "buffer") chunks.push(buf);
      else stream.write(buf);
    }
    if (cb) res.once("finish", cb);
    if (mode === "buffer") finishBuffer();
    else stream.end();
    return res;
  };

  return encoding;
}

const defaultCache = new StaticCache();

module.exports = { compressResponse, negotiate, isCompressibleType, supportedEncodings, StaticCache, THRESHOLD_BYTES };
