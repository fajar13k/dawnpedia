#!/usr/bin/env node
/**
 * sync-dimensions.mjs
 *
 * Reads the real intrinsic dimensions of every photo referenced in gallery
 * frontmatter (`photos[].url`) and writes the correct `width` / `height`
 * values back into the Markdown file. Works for any aspect ratio — landscape,
 * portrait, square, panorama — because the numbers come from the image bytes
 * themselves, never from a guess.
 *
 * Usage:
 *   node scripts/sync-dimensions.mjs [--check] [file ...]
 *
 * Arguments:
 *   file ...     Gallery Markdown files to process. Defaults to every
 *                `src/content/galleries/*.md`.
 *
 * Options:
 *   --check      Report mismatches without changing files (exit code 1 if any)
 *   -h, --help   Show this help
 */

import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { imageSize } from 'image-size';

const GALLERIES_DIR = path.resolve('src/content/galleries');
const HEADER_BYTES = 256 * 1024;
const CONCURRENCY = 6;
const FETCH_TIMEOUT_MS = 20_000;

const HELP = `Usage: node scripts/sync-dimensions.mjs [--check] [file ...]

Reads each gallery's photos[].url, fetches just enough of the image to read
its real pixel dimensions, and writes matching width/height into the frontmatter.

  file ...     Gallery .md files (default: all src/content/galleries/*.md)
  --check      Do not write; exit 1 if any photo is missing/mismatched
  -h, --help   Show this help
`;

/** Parse a YAML string scalar (quoted or bare) into a plain string. */
function parseYamlString(raw) {
  const value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value.replace(/\s+#.*$/, '').trim();
}

/** Run an async worker over items with bounded concurrency, preserving order. */
async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

/** Fetch the first bytes of an image and read its intrinsic dimensions. */
async function fetchDimensions(url) {
  const response = await fetch(url, {
    headers: { Range: `bytes=0-${HEADER_BYTES - 1}` },
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length === 0) {
    throw new Error('empty response');
  }
  const { width, height } = imageSize(bytes);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('could not read dimensions');
  }
  return { width, height };
}

/**
 * Parse the `photos:` block of a Markdown file into photo entries with their
 * line indices, so width/height can be updated without touching other lines.
 */
function parseGallery(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);

  if (lines[0]?.trim() !== '---') return null;
  const frontmatterEnd = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  if (frontmatterEnd === -1) return null;

  let photosIndex = -1;
  for (let i = 1; i < frontmatterEnd; i += 1) {
    if (/^photos:\s*$/.test(lines[i])) {
      photosIndex = i;
      break;
    }
  }
  if (photosIndex === -1) return null;

  const entries = [];
  let current = null;

  for (let i = photosIndex + 1; i < frontmatterEnd; i += 1) {
    const line = lines[i];

    const urlMatch = /^(\s+)-\s+url:\s*(.+?)\s*$/.exec(line);
    if (urlMatch) {
      if (current) current.endLine = i - 1;
      current = {
        url: parseYamlString(urlMatch[2]),
        startLine: i,
        endLine: frontmatterEnd - 1,
        indent: `${urlMatch[1]}  `,
        widthLine: -1,
        heightLine: -1,
      };
      entries.push(current);
      continue;
    }

    /* A top-level key after photos: ends the block. */
    if (/^\S/.test(line)) {
      if (current) current.endLine = i - 1;
      current = null;
      break;
    }

    if (!current) continue;

    if (/^\s+width:\s*-?\d+\s*$/.test(line)) current.widthLine = i;
    else if (/^\s+height:\s*-?\d+\s*$/.test(line)) current.heightLine = i;
  }

  return { eol, lines, entries };
}

/** Read an entry's current width/height integers (or null when missing). */
function currentDims(lines, entry) {
  const read = (index) => {
    if (index === -1) return null;
    const match = /:\s*(-?\d+)\s*$/.exec(lines[index]);
    return match ? Number(match[1]) : null;
  };
  return { width: read(entry.widthLine), height: read(entry.heightLine) };
}

async function main() {
  const flags = new Set();
  const positional = [];
  for (const arg of process.argv.slice(2)) {
    if (arg === '-h' || arg === '--help') flags.add('help');
    else if (arg === '--check') flags.add('check');
    else if (arg.startsWith('--')) {
      console.error(`Unknown option: ${arg}\n`);
      console.error(HELP);
      process.exitCode = 1;
      return;
    } else {
      positional.push(arg);
    }
  }

  if (flags.has('help')) {
    console.log(HELP);
    return;
  }

  let files;
  if (positional.length > 0) {
    files = positional.map((file) => path.resolve(file));
  } else {
    let names;
    try {
      names = await readdir(GALLERIES_DIR);
    } catch (error) {
      console.error(`Cannot read ${GALLERIES_DIR} (${error.code ?? error.message}).`);
      process.exitCode = 1;
      return;
    }
    files = names
      .filter((name) => name.endsWith('.md'))
      .sort((a, b) => a.localeCompare(b))
      .map((name) => path.join(GALLERIES_DIR, name));
  }

  const checkOnly = flags.has('check');

  /* Parse every file up front so all URLs can be fetched concurrently. */
  const galleries = [];
  for (const file of files) {
    let text;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      console.error(`Cannot read ${path.relative(process.cwd(), file)} (${error.code ?? error.message}).`);
      process.exitCode = 1;
      continue;
    }
    const parsed = parseGallery(text);
    if (!parsed) {
      console.error(`Skip ${path.relative(process.cwd(), file)}: no photos: block found in frontmatter.`);
      continue;
    }
    galleries.push({ file, text, ...parsed });
  }

  const allEntries = galleries.flatMap((gallery) => gallery.entries);
  const dimensionCache = new Map();

  const uniqueUrls = [...new Set(allEntries.map((entry) => entry.url))];
  const fetched = await mapLimit(uniqueUrls, CONCURRENCY, async (url) => {
    try {
      dimensionCache.set(url, { ok: true, ...(await fetchDimensions(url)) });
    } catch (error) {
      dimensionCache.set(url, { ok: false, error: error.message });
    }
  });
  void fetched;

  let totalPhotos = 0;
  let updatedPhotos = 0;
  let mismatchedPhotos = 0;
  let failedPhotos = 0;
  let changedFiles = 0;

  for (const gallery of galleries) {
    const { eol, lines, entries, file } = gallery;
    const relative = path.relative(process.cwd(), file);
    let fileUpdated = 0;
    let fileFailed = 0;

    /* Walk bottom-up so inserting lines never invalidates later indices. */
    for (const entry of [...entries].sort((a, b) => b.startLine - a.startLine)) {
      totalPhotos += 1;
      const dims = dimensionCache.get(entry.url);
      const existing = currentDims(lines, entry);

      if (!dims?.ok) {
        failedPhotos += 1;
        fileFailed += 1;
        console.error(`  ✗ ${relative}: ${entry.url} — ${dims?.error ?? 'fetch failed'}`);
        continue;
      }

      const matches = existing.width === dims.width && existing.height === dims.height;
      if (matches) continue;

      mismatchedPhotos += 1;
      if (checkOnly) {
        const have = existing.width && existing.height ? `${existing.width}x${existing.height}` : 'missing';
        console.error(`  ✗ ${relative}: ${entry.url} — declared ${have}, actual ${dims.width}x${dims.height}`);
        continue;
      }

      const widthText = `${entry.indent}width: ${dims.width}`;
      const heightText = `${entry.indent}height: ${dims.height}`;

      if (entry.widthLine !== -1 && entry.heightLine !== -1) {
        lines[entry.widthLine] = widthText;
        lines[entry.heightLine] = heightText;
      } else if (entry.widthLine !== -1 || entry.heightLine !== -1) {
        if (entry.widthLine !== -1) {
          lines[entry.widthLine] = widthText;
          lines.splice(entry.widthLine + 1, 0, heightText);
        } else {
          lines[entry.heightLine] = heightText;
          lines.splice(entry.heightLine, 0, widthText);
        }
      } else {
        lines.splice(entry.startLine + 1, 0, widthText, heightText);
      }

      fileUpdated += 1;
      updatedPhotos += 1;
    }

    if (fileUpdated > 0) {
      changedFiles += 1;
      await writeFile(file, lines.join(eol), 'utf8');
    }

    const status = fileUpdated > 0 ? `updated ${fileUpdated}/${entries.length}` : `${entries.length} frames OK`;
    console.log(`  ${relative}: ${status}${fileFailed > 0 ? `, ${fileFailed} failed` : ''}`);
  }

  if (checkOnly) {
    console.log(
      `\nChecked ${totalPhotos} photo${totalPhotos === 1 ? '' : 's'} across ${galleries.length} galleries: ` +
        `${mismatchedPhotos} mismatch${mismatchedPhotos === 1 ? '' : 'es'}, ${failedPhotos} failed.`,
    );
    if (mismatchedPhotos > 0 || failedPhotos > 0) process.exitCode = 1;
    return;
  }

  console.log(
    `\nSynced ${totalPhotos} photo${totalPhotos === 1 ? '' : 's'} across ${galleries.length} galleries: ` +
      `${updatedPhotos} updated in ${changedFiles} file${changedFiles === 1 ? '' : 's'}, ${failedPhotos} failed.`,
  );
  if (failedPhotos > 0) process.exitCode = 1;
}

await main();
