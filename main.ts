// Verge Survey — the handoff program for the make.fun bounty
// "Make the best space exploration game" (best-space-exploration-game-20261204-1200).
//
// The game itself is the static site under game/ (open game/index.html in a
// browser and play; `node serve.ts` serves it on http://localhost:8080).
// This program hands the entry in: it copies game/ and screenshots/ beside
// itself into the output directory and writes dossier.json there with the
// kit's vendored builder. Outside the grader, MAKEFUN_OUTPUT_DIR stands in
// for /output:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The caps the scorer enforces for this bounty: at most 4 screenshots of
// 256 KiB each, at most 993 files and 48 MiB under game/, no game/ path
// longer than 1000 bytes, and the dossier's text capped at 160 KiB.
const caps: DossierCaps = {
  text_max_bytes: 163_840,
  screenshots: { max: 4, max_bytes: 262_144 },
  game_max_files: 993,
  game_max_bytes: 50_331_648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`verge-survey: game/, screenshots/ and a ${dossier.length}-byte dossier.json handed in at ${out}`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error('verge-survey: the dossier builder refused this entry: ' + err.message);
  process.exitCode = 1;
}
