# Open source: looked at, used, rejected

Checked on 26 December 2026 on GitHub. No code was copied from any of these projects.

| Project             | Licence                                 | Decision                                                                                        |
| ------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **FFmpeg**          | LGPL or GPL, depends on the build       | **Used** as a separate program for encoding and measuring. Not shipped with FastQue             |
| **Kokoro-82M**      | Apache-2.0, code and voices             | **Used**, local voice for Hindi, Hinglish and English                                           |
| **sherpa-onnx**     | Apache-2.0                              | **Used**, runs the voice and Whisper inside Node                                                |
| **Whisper small**   | MIT                                     | **Used** to listen to the finished film                                                         |
| **sharp / librsvg** | Apache-2.0 / LGPL                       | Already in FastQue, **used** for drawing                                                        |
| MoneyPrinterTurbo   | MIT                                     | Rejected: joins stock clips, needs Python and outside services, looks like everyone else's      |
| OpenReels           | MIT                                     | Rejected: needs paid services for each step. The idea of reviewing in stages was taken, no code |
| Remotion            | Own licence, companies above a size pay | Rejected: cost, and a browser on the server                                                     |
| givemotion          | MIT                                     | Rejected: not needed next to our own drawing                                                    |
| ShortPulse          | Says MIT, but no licence file           | Rejected                                                                                        |
| postiz-app          | AGPL-3.0                                | Rejected: could oblige us to publish our code. The platforms' own APIs are used                 |
| langgraph           | MIT, Python                             | Rejected: a job table in our database is enough                                                 |
| faster-whisper      | MIT, Python                             | Rejected: sherpa-onnx does it in Node                                                           |
| ComfyUI             | GPL-3.0                                 | Not used. Possible later as a separate service                                                  |
| trendspyg           | MIT                                     | Rejected: reads Google Trends without an official API                                           |
| mauryasagar/signal  | No licence                              | Rejected: may not be used                                                                       |
| Piper Hindi voices  | CC BY-NC-SA                             | Rejected: not for business use                                                                  |

**One architecture:** our own NestJS code draws and mixes, FFmpeg encodes. Reasons: Hindi text is always right, the
characters stay the same, there is no provider cost, no foreign service sees anything, and it reuses AI Studio's code.

Fonts are the ones FastQue already ships. Music, effects and drawings are made by our code and belong to FastQue.
