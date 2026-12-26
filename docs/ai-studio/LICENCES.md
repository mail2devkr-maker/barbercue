# Tools looked at, and licences

The smallest set that does the job was chosen: FFmpeg, plus `sharp`, which the backend already had.

| Project | Decision | Why |
|---|---|---|
| [FFmpeg](https://github.com/FFmpeg/FFmpeg) | **Used** | Cutting, movement, transitions, sound and export. Run as a separate program on our server. LGPL; builds with x264 are GPL. We do not give the program to anyone, so our own code is not affected |
| [MoviePy](https://github.com/Zulko/moviepy) | Not used | A Python layer over FFmpeg: a second language and slower, with nothing extra we need |
| [OpenCV](https://github.com/opencv/opencv) | Not used | Sharpness, movement and cropping need a few lines on small pictures |
| [MediaPipe](https://github.com/google-ai-edge/mediapipe) | Not used | Face tracking would bring biometric questions. Worth another look if cropping is not good enough |
| [PySceneDetect](https://github.com/Breakthrough/PySceneDetect) | Not used | Scene cuts come from the same measurements |
| [Remotion](https://github.com/remotion-dev/remotion) | Not used | Needs a paid licence for many companies, and a browser on the server |
| [Whisper](https://github.com/openai/whisper) | Not used yet | Subtitles need a large model and much more memory. Most salon clips have no speech |

- **Fonts:** Poppins, Playfair Display and Bebas Neue, SIL Open Font Licence. Licence texts are beside the files.
- **Music:** composed by our own code (`engine/music.ts`). No recordings or samples, so no royalties.
- **Templates and drawings:** made for FastQue.
- **H.264 and AAC** are patented formats. Check with a lawyer if FastQue grows large or charges for videos.
- **`qrcode`** (MIT) moved from a development to a normal backend dependency.
