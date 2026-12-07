# Dual-language mode (future, not ready yet)

**Goal:** learn a language by listening to a book in it while reading along, with a translation of every
sentence one tap away (or always beside it). Example: a German LibriVox recording of *Die Verwandlung*,
highlighted word by word in German, with the matching English sentence under each German one.

This document is the rough plan. Nothing here is built yet.

## What a reader would see

- **Interlinear:** each sentence in the book's language, its translation underneath in a smaller, dimmer line.
- **Tap to translate:** the original only; tapping a sentence shows its translation (less help, more learning).
- **Side by side** on tablets and desktops: two columns, both highlighted as the voice reads.
- **Switch languages** if LibriVox has recordings in both: same position, other voice.
- Settings per book: which language is the "learning" one, how much of the translation to show.
- Later: tap a word for its translation in context (Wiktionary already has most European languages).

## What a book needs

1. A LibriVox recording in the learning language (the existing sync handles this: 20 languages).
2. The same book's text in that language (Gutenberg, matched as now).
3. A translation of that text into the reader's language (Gutenberg often has both, e.g. #5200 English and
   #22367 German for *The Metamorphosis*).
4. **A sentence-to-sentence alignment between the two texts.** This is the hard part.

## Why syncing will be difficult

The voice-to-text sync we have matches *the same words* (what Whisper hears against what is printed).
A translation shares no words with the original, so that approach can't line the two texts up.

- Translations don't keep sentences one-to-one: a long German sentence often becomes two English ones,
  and translators merge, split, reorder and sometimes drop or add passages.
- Paragraph and chapter breaks usually survive, but not always (prefaces, notes, different editions).
- Public-domain translations are old and free; some are abridged or follow a different source edition.
- Names, numbers and punctuation give a few anchors but not enough on their own.

### Likely approach

1. **Chapters first:** pair chapters by heading/number and length.
2. **Paragraphs next:** pair paragraphs inside each chapter by length ratio and position (Gale-Church style).
3. **Sentences last:** align sentences within paired paragraphs with multilingual sentence embeddings
   (e.g. LaBSE or a small multilingual MiniLM) plus a dynamic-programming aligner that allows 1-1, 1-2,
   2-1 and 1-0 matches (the Vecalign / Bleualign idea).
4. Anchors from names and numbers to keep it from drifting.
5. A confidence score per pair; low-confidence pairs show the translation as "approximate" or not at all,
   and the book gets an overall alignment score like today's match percentage (with its own minimum).

The embedding model has to run in the GitHub Action on CPU, like Whisper does now. LaBSE is about 470 MB;
a distilled model may be enough and much faster. Needs measuring.

### Fallback if alignment is too poor

Machine translation of each sentence (offline, e.g. an open MT model run in the Action) gives a perfect
1-to-1 pairing but a modern, unofficial translation. Possibly as an option, clearly labelled.

## Data format (sketch)

Add to `book.json`:

```
"translations": {
  "en": { "gutenberg": 5200, "score": 0.91,
          "pairs": [[cue_index, "translated sentence", confidence], ...] }
}
```

One cue (sentence in the learning language) maps to zero, one or a merged run of translated sentences.

## Open questions

- Which language pairs first? (German/French/Spanish ↔ English have the most matching Gutenberg texts.)
- How to find the translation automatically: Gutenberg metadata links few translations to originals, so
  probably title/author search plus a check of chapter count and length.
- Requests: one issue for book + translation, or add a translation to an existing catalog book?
- Kids mode: early bilingual picture books would need very short, reliable pairs; maybe hand-checked only.
- Does the reader want the translation timed too (highlighted while the original is read)? It can follow
  the original's timing through the pairs.

## Rough phases

1. Prototype the aligner offline on 2–3 known pairs (*Die Verwandlung* / *The Metamorphosis*,
   *Le Petit Prince* is not public domain in the US, so pick others) and measure accuracy by hand.
2. Add `translations` to the pipeline behind an option; owner-only requests.
3. Reader UI: interlinear + tap-to-translate.
4. Side by side, language switching, word lookups; open to everyone with a minimum alignment score.
