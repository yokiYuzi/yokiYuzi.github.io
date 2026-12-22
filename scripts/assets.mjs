import { build } from 'esbuild';
import { cp, mkdir, writeFile } from 'node:fs/promises';

await mkdir('vendor', {recursive:true});
for (const path of ['vditor/dist', 'vditor/LICENSE', 'katex/dist', 'katex/LICENSE']) {
  const dest = path === 'katex/dist' ? 'katex' : path;
  await cp('node_modules/' + path, 'vendor/' + dest, {recursive:true});
}
await build({
  entryPoints: ['scripts/legacy.mjs', 'scripts/markdown.mjs', 'scripts/firebase-client.mjs'],
  outdir: 'vendor', bundle:true, minify:true, format:'esm', target:'es2020', legalComments:'linked'
});
// Only allow public Firebase Web SDK settings through to the static build.
const {FIREBASE_WEB_CONFIG, BLOG_API_URL} = process.env;
const settings = {};
if (BLOG_API_URL) {
  if (!/^https:\/\/[\w.-]+(\/[\w-]+)*\/?$/.test(BLOG_API_URL)) throw Error('Invalid HTTPS blog API URL.');
  settings.api = BLOG_API_URL.replace(/\/$/, '');
}
if (FIREBASE_WEB_CONFIG) {
  if (!settings.api) throw Error('Firebase sign-in requires BLOG_API_URL.');
  const {apiKey, authDomain, projectId, appId} = JSON.parse(FIREBASE_WEB_CONFIG);
  if (![apiKey, authDomain, projectId, appId].every(x => typeof x === 'string' && x)) throw Error('Invalid Firebase public settings');
  settings.firebase = {apiKey, authDomain, projectId, appId};
}
await writeFile('vendor/config.js', 'export default ' + JSON.stringify(settings) + ';\n');
