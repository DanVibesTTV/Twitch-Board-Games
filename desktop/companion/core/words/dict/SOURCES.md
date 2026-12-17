# Dictionary sources

All word lists used here are in the **public domain**, so they can ship in any version of
Stream Board Games (including a paid one) without licence conditions. Credit is given anyway.

| List | Used for | Source | Status |
|---|---|---|---|
| **ENABLE2K** `WORD.LST` (Mendel Leo Cooper, with Alan Beale) | valid words (guesses) | `other/enable2k.zip` in SCOWL release `rel-2020.12.07`, github.com/en-wl/wordlist | Public domain — "placed in the Public Domain for anyone to use"; game designers may incorporate it into their games |
| **12dicts** `2of12full.txt`, `3esl.txt` (Alan Beale) | everyday words (answers, secret words): listed in ≥ 10 of 12 dictionaries and in 3esl, or in all 12 | `alt12dicts/` in the same SCOWL release | Public domain — explicitly placed in the public domain by Alan Beale |

Explicit words (`core/words/explicit.js`) are removed from both lists.

Rebuild (e.g. for another word length):

```
node tools/build-dictionary.mjs WORD.LST 2of12full.txt 3esl.txt 6
```
