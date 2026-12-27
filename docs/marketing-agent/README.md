# FastQue AI Marketing Agent

Makes FastQue's own films and pictures for salon owners in Hindi, Hinglish and English, plans and publishes
them after a person approved them, and hands owners who write to us to the AI Sales Agent. Off by default.

The agent creates demand, the [AI Sales Agent](../sales-agent/README.md) converts it. There is one list of
contacts: this agent only adds "came from this video" to it. "AI Marketing Studio" and "AI Video Studio" under
Settings are other tools (for salon owners, and for single paid clips).

| Read                               | For                                                         |
| ---------------------------------- | ----------------------------------------------------------- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How it works, data, video pipeline                          |
| [API.md](API.md)                   | Routes and roles                                            |
| [DEPLOY.md](DEPLOY.md)             | Settings, accounts, staged start, rollback, troubleshooting |
| [SECURITY.md](SECURITY.md)         | Protections and what they do not cover                      |
| [TESTING.md](TESTING.md)           | How it is tested, results                                   |
| [LICENCES.md](LICENCES.md)         | Open source that was looked at, used and rejected           |
| [REPORT.md](REPORT.md)             | What was built, what is proven, what is not                 |

Modes: **Draft** (default: everything is made and planned, publishing is only simulated) and **Live** (approved
posts in the calendar are published). A person approves every video until an admin decides otherwise.
