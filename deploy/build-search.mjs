import {cp, mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadSite, origin, renderHome, renderMatch, sitemap, sitemapIndex, source} from './match-search.mjs';

const site = await loadSite();
const out = fileURLToPath(new URL('../dist/site/', import.meta.url));

// Vercel resolves existing files before conditional rewrites. Leave both / and
// /index.html free for the share URL, with the original shell as the fallback.
await cp(source, out, {
  recursive:true,
  filter: path => path !== join(source, 'index.html')
});
await writeFile(join(out,'app.html'), renderHome(site));
for (const lang of ['zh','en']) {
  const folder = join(out, '_match', lang);
  await mkdir(folder, {recursive:true});
  for (const game of site.games) {
    await writeFile(join(folder, game.id+'.html'), renderMatch(site, game, lang));
  }
  // A missing target in Vercel's conditional rewrites can return a 404. Let
  // the app resolve aliases and upcoming games without indexing a rating.
  for (const id of site.shellIds) {
    await writeFile(join(folder,id+'.html'),site.template);
  }
  await writeFile(join(out,'sitemap-matches-'+lang+'.xml'), sitemap(site.games,lang));
}

// The Linux collector checks the exact bytes of sitemap.xml and the English pages.
const robots = await readFile(join(source,'robots.txt'),'utf8');
if (!robots.includes(origin+'/sitemap.xml')) throw Error('Unexpected base sitemap');
await writeFile(join(out,'sitemap-index.xml'),sitemapIndex());
await writeFile(join(out,'robots.txt'),robots.replace(origin+'/sitemap.xml',origin+'/sitemap-index.xml'));
console.log('Published bilingual HTML for '+site.games.length+' existing match links.');
