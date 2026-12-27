# Security and compliance

| Risk | Protection |
| --- | --- |
| Writing without permission | A public number is never permission. Only FastQue's own enquiry form (current wording) or a permission recorded by a named person counts; it expires |
| Ignored stop request | Checked before everything else, also when the agent is stopped or a person has the talk; closes all leads with that number and joins the platform-wide list |
| Free text outside 24 hours | Refused by the gate, also for people |
| Marketing sent as utility | Only templates that Meta itself lists as MARKETING and APPROVED |
| Forged webhook | HMAC over the exact bytes, own phone number id, each message id once |
| Prompt injection | Messages are data. The model has no tools; its answer passes a schema, a quote check and a claims check |
| Runaway cost | Daily, monthly, channel and campaign limits, checked one message at a time; campaigns pause by themselves |
| Practice reaching a real person | Practice leads are marked for good, have no phone and are refused by the gate |
| Personal data | Employees see only their own leads; joining links are stored as a hash; retention and deletion daily; model gets no phone number |

There is no switch for permission, stop requests, limits, signatures or history.

Not covered, needs a person: legal advice on the DPDP Act and TRAI rules, DND registration before any call or SMS,
Meta's business verification, and whether the enquiry form's wording is enough for each campaign.
