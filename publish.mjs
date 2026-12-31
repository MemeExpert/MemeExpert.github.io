// Fills a folder with the site as committed, ready to push to GitHub Pages:
//   node publish.mjs ../path/to/site-repo
// Browsers keep a site's files for a while. So that a returning visitor never
// gets a mix of old and new, every script and style is asked for by version.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const here = import.meta.dirname, to = resolve(process.argv[2] || '');
const git = (...args) => execFileSync('git', args, { cwd: here, maxBuffer: 1e9 });
if (!process.argv[2] || to === here || !readdirSync(to).includes('.git')) throw new Error('Give the folder of the site\'s own git repo.');

const version = git('rev-parse', '--short', 'HEAD').toString().trim(), files = git('ls-files', '-z').toString().split('\0').filter(Boolean);
for (const name of readdirSync(to)) if (name !== '.git') rmSync(join(to, name), { recursive: true });
for (const f of files) { mkdirSync(dirname(join(to, f)), { recursive: true }); writeFileSync(join(to, f), git('show', `HEAD:${f}`)); }

const scripts = files.filter((f) => /^src\/.*\.js$/.test(f));
const map = JSON.stringify({ imports: Object.fromEntries(scripts.map((f) => [`./${f}`, `./${f}?v=${version}`])) });
let page = readFileSync(join(to, 'index.html'), 'utf8');
for (const [from, put] of [['href="style.css"', `href="style.css?v=${version}"`], ['<script type="module" src="src/app.js">', `<script type="importmap">${map}</script>\n<script type="module" src="src/app.js?v=${version}">`]]) {
  if (page.split(from).length !== 2) throw new Error(`index.html should have one ${from}`);
  page = page.replace(from, () => put);
}
writeFileSync(join(to, 'index.html'), page);
console.log(`${files.length} files at version ${version}`);
