#!/usr/bin/env node
/**
 * Spacing/type scale guard.
 * Every rem value in CSS/Astro <style> blocks must come from the
 * --space-* / --text-* tokens defined in src/styles/global.css
 * (4px grid: 2,4,6,8,10,12,14,16,20,24,28,32,36,40, then multiples of 4).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const src = join(root, 'src');
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (/\.(css|astro)$/.test(name)) files.push(full);
  }
};
walk(src);

const ALLOWED = new Set([2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 68, 72, 76, 80, 84, 88, 92, 96, 100, 104, 108, 112, 116, 120, 128, 136, 144, 160, 176, 192, 200, 208, 224, 240, 256, 272, 288, 320, 352, 384, 416, 448, 480, 512, 528, 560, 576, 640, 672, 704, 768, 832, 896, 960, 1000, 1024, 1088, 1120, 1280]);
const problems = [];

for (const file of files) {
  const raw = readFileSync(file, 'utf8');
  // Only inspect CSS: whole .css files, or <style> blocks inside .astro.
  const chunks = file.endsWith('.css')
    ? [raw]
    : [...raw.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
  for (const chunk of chunks) {
    const css = chunk.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const line of css.split('\n')) {
      if (/^\s*--(space|text)-\d+\s*:/.test(line)) continue; // token definition
      const m = line.match(/-?\d*\.?\d+rem\b/g);
      if (m) problems.push(`${relative(root, file)}: literal rem "${m.join(', ')}" → ${line.trim().slice(0, 80)}`);
      for (const t of line.matchAll(/var\(--(space|text)-(\d+)\)/g)) {
        if (!ALLOWED.has(Number(t[2]))) problems.push(`${relative(root, file)}: off-scale token ${t[0]}`);
      }
    }
  }
}

if (problems.length) {
  console.error(`Spacing check failed (${problems.length}):`);
  for (const p of problems) console.error('  ' + p);
  process.exit(1);
}
console.log(`Spacing check passed: ${files.length} files use only --space-* / --text-* tokens.`);
