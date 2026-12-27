# Voice worker contract (worker not built)

Exotel streams an approved call flow to a Pipecat worker (separate Python process). The worker turns speech into text and
sends each finished sentence:

`POST /api/v1/sales-agent/voice/turn`, header `X-FastQue-Signature: sha256=<HMAC-SHA256 of the body with SALES_VOICE_SECRET>`

```json
{ "callId": "<Exotel Call Sid>", "turn": 3, "text": "Kitne ka hai?", "at": 1798300000000 }
```

Answer: `{ "say": "...", "end": false }`. `at` may be at most two minutes old; each turn is answered once; only a call this
server started is known. The same rules, playbook and stop requests apply as on WhatsApp.

Before any call: DND check, a registered number series for promotional calls, an announcement that an AI speaks and
whether the call is recorded, call hours, and a live test. Nothing in the dashboard starts a call today.
