// WhatsApp test on this computer: the only thing the public tunnel can reach.
// Passes Meta's webhook path to the local API and answers 404 to everything else.
const http = require('http');
const PATH = '/api/v1/sales-agent/whatsapp/webhook';
const target = Number(process.env.API_PORT || 4760);
const port = Number(process.env.RELAY_PORT || 4762);
http
  .createServer((req, res) => {
    const end = (code) => res.writeHead(code).end();
    const path = (req.url || '').split('?')[0];
    if (path !== PATH || !['GET', 'POST'].includes(req.method)) return end(404);
    const parts = [];
    let size = 0;
    req.on('data', (d) => {
      size += d.length;
      if (size > 1_000_000) req.destroy();
      else parts.push(d);
    });
    req.on('error', () => {});
    req.on('end', () => {
      const body = Buffer.concat(parts);
      const headers = { 'content-length': body.length };
      for (const h of ['content-type', 'x-hub-signature-256']) if (req.headers[h]) headers[h] = req.headers[h];
      const out = http.request({ host: '127.0.0.1', port: target, path: req.url, method: req.method, headers, timeout: 15000 }, (r) => {
        console.log(new Date().toISOString(), req.method, r.statusCode);
        res.writeHead(r.statusCode, { 'content-type': r.headers['content-type'] || 'text/plain' });
        r.pipe(res);
      });
      out.on('timeout', () => out.destroy());
      out.on('error', () => (res.headersSent ? res.destroy() : end(502)));
      out.end(body);
    });
  })
  .listen(port, '127.0.0.1', () => console.log(`Webhook relay on ${port}`));
