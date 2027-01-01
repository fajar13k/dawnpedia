#!/usr/bin/env node
/**
 * generate-frontmatter.mjs
 *
 * Scans a local folder of exported images and prints a YAML `photos:`
 * array pointing at an R2 (or any) base URL. Copy the output straight
 * into the frontmatter of a Markdown file in src/content/galleries/.
 *
 * Each photo's real intrinsic width/height is read from the exported file and
 * emitted as `width:` / `height:`, so the showcase reserves the photo's exact
 * aspect ratio before it loads (portrait, square, 16:9 — anything works).
 * For galleries whose URLs are already written by hand, run
 * `npm run sync:dimensions` afterwards to fix or fill them from the live files.
 *
 * Usage:
 *   node scripts/generate-frontmatter.mjs <image-dir> <r2-base-url> [--captions]
 *
 * Example:
 *   node scripts/generate-frontmatter.mjs ~/Exports/kochi-harbor \
 *     https://media.fajar13k.dev/dawnpedia/galleries/kochi-harbor
 *
 * Options:
 *   --captions   Also emit an empty `caption:` line for every photo.
 *   -h, --help   Show this help text.
 */

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { imageSize } from 'image-size';

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.tif', '.tiff']);

const HELP = `Usage: node scripts/generate-frontmatter.mjs <image-dir> <r2-base-url> [--captions]

Scans <image-dir> for image files and prints a YAML \`photos:\` array whose
urls are <r2-base-url>/<filename> (filename URI-encoded). The real pixel
width/height of each local file is included automatically.

Arguments:
  image-dir      Local folder containing exported images (not scanned recursively)
  r2-base-url    Public base URL for the gallery on R2, e.g. https://media.example.com/galleries/kochi

Options:
  --captions     Emit an empty "caption:" key for each photo
  -h, --help     Show this help

Example:
  node scripts/generate-frontmatter.mjs ./exports/kochi https://media.example.com/galleries/kochi
`;

/** Quote a value as a safe YAML double-quoted scalar. */
function yamlString(value) {
  return JSON.stringify(value);
}

/** Turn "IMG_0421-edit.jpeg" into "IMG 0421 edit" for a starter alt text. */
function humanizeFilename(filename) {
  const withoutExt = filename.slice(0, filename.length - path.extname(filename).length);
  const words = withoutExt
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!words) return '';
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function parseArgs(argv) {
  const flags = new Set();
  const positional = [];

  for (const arg of argv) {
    if (arg === '-h' || arg === '--help') flags.add('help');
    else if (arg === '--captions') flags.add('captions');
    else if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    } else positional.push(arg);
  }

  return { flags, positional };
}

async function main() {
  let flags;
  let positional;
  try {
    ({ flags, positional } = parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(`Error: ${error.message}\n`);
    console.error(HELP);
    process.exitCode = 1;
    return;
  }

  if (flags.has('help')) {
    console.log(HELP);
    return;
  }

  if (positional.length !== 2) {
    console.error('Error: expected exactly two arguments: <image-dir> and <r2-base-url>.\n');
    console.error(HELP);
    process.exitCode = 1;
    return;
  }

  const [dirArg, baseArg] = positional;
  const dir = path.resolve(dirArg);

  let baseUrl;
  try {
    const parsed = new URL(baseArg);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('protocol must be http or https');
    }
    baseUrl = parsed.toString().replace(/\/+$/, '');
  } catch (error) {
    console.error(`Error: "${baseArg}" is not a valid http(s) base URL (${error.message}).`);
    process.exitCode = 1;
    return;
  }

  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    console.error(`Error: cannot read directory "${dir}" (${error.code ?? error.message}).`);
    process.exitCode = 1;
    return;
  }

  const files = entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .filter((name) => IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

  if (files.length === 0) {
    console.error(`No image files found in "${dir}".`);
    console.error(`Supported extensions: ${[...IMAGE_EXTENSIONS].join(', ')}`);
    process.exitCode = 1;
    return;
  }

  const includeCaptions = flags.has('captions');
  const lines = ['photos:'];

  for (const name of files) {
    const url = `${baseUrl}/${encodeURIComponent(name)}`;
    const alt = humanizeFilename(name);
    lines.push(`  - url: ${yamlString(url)}`);

    /* Read the true ratio from the exported file; never guess 16:9. */
    try {
      const { width, height } = imageSize(await readFile(path.join(dir, name)));
      if (Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0) {
        lines.push(`    width: ${width}`);
        lines.push(`    height: ${height}`);
      }
    } catch {
      console.error(`Warning: could not read dimensions of "${name}" — width/height omitted.`);
    }

    lines.push(`    alt: ${yamlString(alt)}`);
    if (includeCaptions) lines.push('    caption: ""');
  }

  console.log(lines.join('\n'));
  console.error(`\nGenerated ${files.length} photo${files.length === 1 ? '' : 's'} from ${dir}`);
}

await main();
