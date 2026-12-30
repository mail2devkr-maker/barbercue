// Creates the OAuth client ID and secret that ChatGPT uses to connect to FastQue (docs/chatgpt-connector/).
//   node apps/backend/scripts/create-chatgpt-credentials.mjs https://fastque.com
// Writes them to a new file in your home folder, never to the terminal or the repository.
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const input = process.argv[2] ?? 'https://fastque.com';
const url = new URL(input);
if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
  console.error('Use an https:// address.');
  process.exit(1);
}
const clientId = `fastque-chatgpt-${randomBytes(6).toString('hex')}`;
const secret = randomBytes(32).toString('base64url');
const dir = join(homedir(), '.fastque-chatgpt');
mkdirSync(dir, { recursive: true, mode: 0o700 });
const file = join(dir, `credentials-${url.host.replace(/[^a-z0-9.-]/gi, '_')}-${clientId.slice(-6)}.txt`);
writeFileSync(
  file,
  `FastQue ChatGPT connector for ${url.origin}
Keep this file private. Never put it in git, chat or email.

=== 1. Railway, backend service variables ===
CHATGPT_CONNECTOR_PUBLIC_ORIGIN=${url.origin}
CHATGPT_CONNECTOR_CLIENT_ID=${clientId}
CHATGPT_CONNECTOR_CLIENT_SECRET_SHA256=${createHash('sha256').update(secret).digest('hex')}

=== 2. ChatGPT, Plugins > + > Add custom MCP server ===
MCP server URL:      ${url.origin}/api/v1/chatgpt/mcp
Authentication:      OAuth
OAuth client ID:     ${clientId}
OAuth client secret: ${secret}
`,
  { mode: 0o600, flag: 'wx' },
);
console.log(`Credentials saved to ${file}`);
