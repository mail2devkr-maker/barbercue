/* eslint-disable @typescript-eslint/no-require-imports */
// FastQue web production server: Next.js + zstd/brotli/gzip response compression.
// `next start` only compresses with gzip; this server negotiates br -> zstd -> gzip per request
// (see server/compression.cjs). next.config.ts sets `compress: false` so Next does not gzip too.
"use strict";

if (!process.env.NODE_ENV) process.env.NODE_ENV = "production";

const { createServer } = require("node:http");
const next = require("next");
const { compressResponse, supportedEncodings } = require("./server/compression.cjs");

const port = Number.parseInt(process.env.WEB_PORT || "3001", 10);
const hostname = process.env.WEB_HOST || "0.0.0.0";
const app = next({ dev: false, dir: __dirname, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const server = createServer((req, res) => {
    compressResponse(req, res);
    handle(req, res);
  });
  // Match `next start` defaults for keep-alive behind a proxy.
  server.keepAliveTimeout = 65_000;
  server.listen(port, hostname, () => {
    console.log(`> FastQue web ready on http://${hostname}:${port} (compression: ${supportedEncodings().join(" -> ")} -> identity)`);
  });
});
