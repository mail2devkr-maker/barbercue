/* Speaks or transcribes for the marketing agent in a process of its own, so the model's memory is
 * given back when the job ends and a crash cannot touch the API. Reads one JSON job on stdin:
 *   { mode: 'speak', model, threads, lines: [{ out, text? , sounds?, sid, speed }] }
 *   { mode: 'hear', model, threads, language, files: [path] }
 * Writes one JSON answer on stdout. */
const { existsSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
let raw = '';
process.stdin.on('data', (d) => (raw += d)).on('end', () => {
  const job = JSON.parse(raw);
  const s = require('sherpa-onnx-node');
  const f = (n) => join(job.model, n);
  if (job.mode === 'speak') {
    const tts = new s.OfflineTts({
      model: { kokoro: { model: f('model.onnx'), voices: f('voices.bin'), tokens: f('tokens.txt'), lexicon: f('lexicon-us-en.txt') }, numThreads: job.threads, provider: 'cpu' },
      maxNumSentences: 1,
    });
    const done = job.lines.map((l) => {
      const generationConfig = { sid: l.sid, speed: l.speed, silenceScale: 0.35, ...(l.sounds ? { phonemeCodepoints: l.sounds.map((x) => [...x].map((c) => c.codePointAt(0))) } : {}) };
      const r = tts.generate({ text: l.sounds ? '' : l.text, sid: l.sid, speed: l.speed, enableExternalBuffer: false, generationConfig });
      if (!r.samples.length) throw new Error('The voice returned no sound.');
      s.writeWave(l.out, { samples: r.samples, sampleRate: r.sampleRate });
      return { out: l.out, seconds: r.samples.length / r.sampleRate };
    });
    process.stdout.write(JSON.stringify({ done }));
    return;
  }
  const names = existsSync(job.model) ? readdirSync(job.model) : [];
  const pick = (part) => names.find((n) => n.includes(part) && n.includes('int8') && n.endsWith('.onnx')) ?? names.find((n) => n.includes(part) && n.endsWith('.onnx'));
  const asr = new s.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { whisper: { encoder: f(pick('encoder')), decoder: f(pick('decoder')), language: job.language, task: 'transcribe', tailPaddings: -1 }, tokens: f(names.find((n) => n.endsWith('tokens.txt'))), numThreads: job.threads, provider: 'cpu' },
  });
  const heard = job.files.map((file) => {
    const wave = s.readWave(file, false);
    const st = asr.createStream();
    // The runtime allows a number of letters that grows with the length; Hindi needs more than English.
    const room = new Float32Array(Math.min(wave.sampleRate * 28, wave.samples.length * 4));
    room.set(wave.samples.subarray(0, room.length));
    st.acceptWaveform({ samples: room, sampleRate: wave.sampleRate });
    asr.decode(st);
    return asr.getResult(st).text.trim();
  });
  process.stdout.write(JSON.stringify({ heard }));
});
