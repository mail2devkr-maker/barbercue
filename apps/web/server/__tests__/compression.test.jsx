/** @jest-environment node */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const http = require("node:http");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const zlib = require("node:zlib");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { compressResponse, negotiate, StaticCache } = require("../compression.cjs");

const BIG = "<p>FastQue salon queue booking</p>".repeat(400);

function decode(enc, buf) {
  if (enc === "zstd") return zlib.zstdDecompressSync(buf).toString();
  if (enc === "br") return zlib.brotliDecompressSync(buf).toString();
  if (enc === "gzip") return zlib.gunzipSync(buf).toString();
  return buf.toString();
}

async function serve(handler, cache) {
  const server = http.createServer((req, res) => {
    compressResponse(req, res, cache);
    handler(req, res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  const get = (path, acceptEncoding, method = "GET") =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, path, method, headers: acceptEncoding ? { "accept-encoding": acceptEncoding } : {} }, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on("error", reject);
      req.end();
    });
  return { get, close: () => new Promise((r) => server.close(r)) };
}

describe("negotiate", () => {
  const all = ["br", "zstd", "gzip"];
  it("prefers br, then zstd, then gzip", () => {
    expect(negotiate("gzip, deflate, br, zstd", all)).toBe("br");
    expect(negotiate("gzip, zstd", all)).toBe("zstd");
    expect(negotiate("gzip, br", all)).toBe("br");
    expect(negotiate("gzip", all)).toBe("gzip");
  });
  it("respects q-values and q=0", () => {
    expect(negotiate("zstd;q=0, br;q=0.5, gzip;q=1", all)).toBe("gzip");
    expect(negotiate("br;q=0, zstd, gzip", all)).toBe("zstd");
    expect(negotiate("br;q=0", ["br", "gzip"])).toBe("identity");
  });
  it("falls back to identity", () => {
    expect(negotiate(undefined, all)).toBe("identity");
    expect(negotiate("deflate", all)).toBe("identity");
  });
});

describe("compressResponse", () => {
  let srv;
  afterEach(async () => srv && srv.close());

  it.each(["zstd", "br", "gzip"])("streams HTML as %s and round-trips", async (enc) => {
    srv = await serve((req, res) => {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.write(BIG.slice(0, 5000));
      res.write(BIG.slice(5000));
      res.end();
    });
    const r = await srv.get("/", enc);
    expect(r.headers["content-encoding"]).toBe(enc);
    expect(r.headers.vary).toMatch(/Accept-Encoding/);
    expect(r.body.length).toBeLessThan(BIG.length / 5);
    expect(decode(enc, r.body)).toBe(BIG);
  });

  it("serves immutable static assets compressed once at max strength from cache", async () => {
    const cache = new StaticCache();
    let calls = 0;
    srv = await serve((req, res) => {
      calls += 1;
      res.setHeader("Content-Type", "application/javascript; charset=UTF-8");
      res.setHeader("Content-Length", String(Buffer.byteLength(BIG)));
      res.setHeader("ETag", '"abc"');
      res.end(BIG);
    }, cache);
    const a = await srv.get("/_next/static/chunks/app.js", "br, gzip");
    const b = await srv.get("/_next/static/chunks/app.js", "br, gzip");
    expect(calls).toBe(2);
    expect(a.headers["content-encoding"]).toBe("br");
    expect(a.headers.etag).toBeUndefined();
    expect(Number(a.headers["content-length"])).toBe(a.body.length);
    expect(a.body.equals(b.body)).toBe(true);
    expect(decode("br", a.body)).toBe(BIG);
    expect(cache.map.size).toBe(1);
  });

  it("leaves already-encoded responses (proxied API) untouched", async () => {
    const pre = zlib.gzipSync(BIG);
    srv = await serve((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Content-Encoding", "gzip");
      res.end(pre);
    });
    const r = await srv.get("/api/v1/x", "zstd, br, gzip");
    expect(r.headers["content-encoding"]).toBe("gzip");
    expect(r.body.equals(pre)).toBe(true);
  });

  it("does not compress small, binary, HEAD, 304 or identity responses", async () => {
    srv = await serve((req, res) => {
      if (req.url === "/small") {
        res.setHeader("Content-Type", "text/html");
        return res.end("<p>hi</p>");
      }
      if (req.url === "/png") {
        res.setHeader("Content-Type", "image/png");
        return res.end(Buffer.alloc(5000, 1));
      }
      if (req.url === "/304") {
        res.statusCode = 304;
        return res.end();
      }
      res.setHeader("Content-Type", "text/html");
      res.end(BIG);
    });
    expect((await srv.get("/small", "br")).headers["content-encoding"]).toBeUndefined();
    expect((await srv.get("/png", "br")).headers["content-encoding"]).toBeUndefined();
    expect((await srv.get("/304", "br")).status).toBe(304);
    expect((await srv.get("/", "br", "HEAD")).headers["content-encoding"]).toBeUndefined();
    const id = await srv.get("/", undefined);
    expect(id.headers["content-encoding"]).toBeUndefined();
    expect(id.body.toString()).toBe(BIG);
  });

  it("honours writeHead headers and status", async () => {
    srv = await serve((req, res) => {
      res.writeHead(404, { "Content-Type": "text/html" });
      res.end(BIG);
    });
    const r = await srv.get("/missing", "gzip");
    expect(r.status).toBe(404);
    expect(r.headers["content-encoding"]).toBe("gzip");
    expect(decode("gzip", r.body)).toBe(BIG);
  });
});
