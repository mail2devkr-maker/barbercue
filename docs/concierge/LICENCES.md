# Open-source projects: chosen and refused

Checked on 26 December 2026.

| Project | Decision | Why |
| --- | --- | --- |
| [Vercel AI SDK](https://github.com/vercel/ai) (Apache-2.0) | **Used**, exact versions `ai` 6.0.353, `@ai-sdk/anthropic` 3.0.150, `@ai-sdk/google` 3.0.156, `@ai-sdk/openai-compatible` 2.0.96 | One interface for several AI companies and for a private model; checked tool inputs; works with this server. Version 7 needs a different module system than this server uses |
| [OpenAI Agents JS](https://github.com/openai/openai-agents-js) (MIT) | Refused | Needs zod 4; FastQue uses zod 3. Its several-agents design is not needed for one assistant |
| [OpenAI Agents Python](https://github.com/openai/openai-agents-python) (MIT) | Refused | Would add a second server in another language |
| [Chatwoot](https://github.com/chatwoot/chatwoot) (MIT, with a separate enterprise folder) | Refused | A complete Ruby application with its own database and sign-in. FastQue's inbox needs one page |
| [fbsamples/whatsapp-api-examples](https://github.com/fbsamples/whatsapp-api-examples) | Read only | Shows the shape of messages. No clear standard licence, so no code was copied |
| `whatsapp` on npm | Refused | Old test version, no longer cared for. Meta's API is called directly over https |

No code was copied from any of these. The packages keep their licence files in `node_modules`.
