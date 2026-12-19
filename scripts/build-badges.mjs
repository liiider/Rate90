// Optional asset maintenance. Only needed when a source crest or competition
// image changes. Production builds use the checked-in thumbnails without cwebp.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, parse } from 'node:path';

const ui = fileURLToPath(new URL('../public/ui/', import.meta.url));
const out = join(ui, 'small');
mkdirSync(out, { recursive: true });
const icons = [
  ...readdirSync(join(ui, 'crests')).filter(s => /^\d+\.(png|webp)$/.test(s)).sort().map(s => 'crests/' + s),
  'leagues/l1.png', 'leagues/ll.svg'
];
let oldBytes = 0, newBytes = 0, saved = 0;
for (const file of icons) {
  const source = readFileSync(join(ui, file));
  const stem = parse(file).name;
  const hash = createHash('sha256').update(source).digest('hex').slice(0, 12);
  // The existing La Liga asset is a single PNG covering the SVG viewport.
  // Keep using the original for any other SVG structure.
  let image = source;
  if (file === 'leagues/ll.svg') {
    const svg = source.toString();
    const data = svg.match(/href="data:image\/png;base64,([A-Za-z0-9+/=\s]+)"/);
    if (!data || !svg.includes('viewBox="0 0 241.28 241.28"') || svg.match(/<image\b/g)?.length !== 1 ||
        /<(?:path|rect|circle|use|text)\b|transform=/.test(svg)) continue;
    image = Buffer.from(data[1], 'base64');
  }
  const height = file.startsWith('crests/') ? '80' : '112';
  const options = stem === 'l1' ? ['-lossless'] : ['-sharp_yuv', '-q', '90'];
  const bytes = execFileSync('cwebp', ['-quiet', '-m', '6', ...options, '-resize', '0', height, '-o', '-', '--', '-'],
    { input: image });
  if (bytes.length >= source.length * .90) continue;
  writeFileSync(join(out, stem + '-' + hash + '.webp'), bytes);
  oldBytes += source.length;
  newBytes += bytes.length;
  saved++;
}
console.log(saved + ' thumbnails, ' + oldBytes + ' original bytes, ' + newBytes + ' thumbnail bytes.');
