#!/usr/bin/env python3
"""What is said in the first 75 and last 60 seconds of each LibriVox file, word by word, so make.js can cut the
spoken LibriVox announcements ("This is a LibriVox recording ...", "End of chapter 3 ...").

    python3 video/speech.py out.json file1.mp3 [file2.mp3 ...]

Writes {"<file name>": {"d": seconds, "head": [[start, end, word], ...], "tail": [...]}}. Needs faster-whisper
(pipeline/requirements.txt); English-only base.en model, on the CPU."""
import json, sys, os
from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio

HEAD, TAIL, SR = 75, 60, 16000

def words(model, audio, t0):
    segs, _ = model.transcribe(audio, word_timestamps=True, language='en', vad_filter=True)
    return [[round(t0 + w.start, 2), round(t0 + w.end, 2), w.word.strip()] for s in segs for w in s.words]

def main():
    out, files = sys.argv[1], sys.argv[2:]
    model = WhisperModel('base.en', device='cpu', compute_type='int8')
    res = json.load(open(out)) if os.path.exists(out) else {}
    for f in files:
        name = os.path.basename(f)
        if name in res:
            continue
        audio = decode_audio(f, sampling_rate=SR)
        d = len(audio) / SR
        t1 = max(0.0, d - TAIL)
        res[name] = {'d': round(d, 2), 'head': words(model, audio[:HEAD * SR], 0.0),
                     'tail': words(model, audio[int(t1 * SR):], t1)}
        print(f'[video] listened to the start and end of {name}', flush=True)
        json.dump(res, open(out, 'w'))

if __name__ == '__main__':
    main()
