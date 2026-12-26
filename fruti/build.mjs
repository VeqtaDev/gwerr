// node build.mjs : assemble la bibliothèque dans project/ et une galerie de contrôle dans local/.
import { readFileSync as R, writeFileSync as W, mkdirSync, readdirSync, rmSync } from 'node:fs';
import vm from 'node:vm';
import tokens, { MATTER } from './src/tokens.mjs';
import catalog from './src/catalog.mjs';

const here = p => new URL(p, import.meta.url), P = 'project/';
rmSync(here(P), { recursive: true, force: true });
const out = (p, s) => { const u = here(p); mkdirSync(new URL('.', u), { recursive: true }); W(u, s); };
const all = catalog.flatMap(g => g.items.map(i => ({ ...i, group: g.name })));

// Lot JavaScript
const src = readdirSync(here('src/js/')).sort().map(f => R(here('src/js/' + f), 'utf8').replace(/\r/g, '')).join('\n');
const head = `/* @ds-bundle: ${JSON.stringify({ format: 4, namespace: 'Fruti', components: all.filter(c => c.comp !== 'Toast').map(c => ({ name: c.comp })) })} */\n`;
const js = `${head}(() => {\n'use strict';\nif (window.Fruti) return;\n${src}\n})();\n`;
if (/<\/script|<!--/.test(js)) throw new Error('bundle.js contient une balise interdite');
out(P + 'components/bundle.js', js);
// Décors calculés par scenes.mjs, embarqués pour que la feuille reste autonome
const SCENE = { aero: 'prairie', aurora: 'aurora', noir: 'studio', eco: 'foret', aqua: 'lagon', zen: 'galets' };
const theme = id => id === 'aero' ? ':root' : `[data-theme=${id}]`;
const matter = Object.entries(MATTER).map(([id, m]) => `${theme(id)}{--rw:${m.rw};--fa:${m.fa}%;--gl:${m.gl};--lum:${m.lum};--wm:${m.wm};--cm:${m.cm};--dl:${m.dl};--dw:${m.dw};--dh:${m.dh};--hot:${m.hot}%;--rim:${m.rim}%;--on-shadow:${m.dl === 'l' ? 'none' : '0 1px 2px rgba(0,0,0,.62),0 0 5px rgba(0,0,0,.28)'}}`).join('\n');
const scenes = Object.entries(SCENE).map(([id, n]) => `${id === 'aero' ? '' : `[data-theme=${id}] `}.fru-stage,.wp-i.${n}{background-image:url(data:image/webp;base64,${R(here(`src/scenes/${id}.webp`)).toString('base64')})}`).join('\n') + '\n[data-theme=metro] .fru-stage{background-image:linear-gradient(var(--sky-top),var(--sky-low))}';
const css = R(here('src/fruti.css'), 'utf8').replace(/\r/g, '').replace('/*@matière*/', () => matter).replace('/*@décors*/', () => scenes); out(P + 'components/bundle.css', css);

// Lecture des propriétés et des événements, sans navigateur
const no = () => {}, Obs = class { observe() {} };
const box = { addEventListener: no, navigator: { userAgent: '' }, matchMedia: () => ({ matches: false }), HTMLElement: class {}, customElements: { define: no }, IntersectionObserver: Obs, MutationObserver: Obs, ResizeObserver: Obs, document: { documentElement: {}, readyState: 'loading', addEventListener: no }, console, structuredClone }; box.window = box;
vm.runInNewContext(js, box); const F = box.Fruti;
const have = Object.keys(F).filter(k => F[k]?.p), want = all.map(c => c.comp).filter(n => n !== 'Toast');
const miss = [...have.filter(n => !want.includes(n)), ...want.filter(n => !have.includes(n))]; if (miss.length) throw new Error('Catalogue et code en désaccord : ' + miss);
const kebab = s => s.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase(), tag = n => 'fru-' + kebab(n);
const ty = v => Array.isArray(v) ? (v.length ? (typeof v[0] === 'object' ? 'any[]' : typeof v[0] + '[]') : 'any[]') : v && typeof v === 'object' ? 'object' : typeof v;
const events = n => { const s = F[n].toString(), e = new Set([...s.matchAll(/this\.emit\('(\w+)'/g)].map(m => m[1])); for (const m of s.matchAll(/this\.put\([^;]*?\)/g)) e.add(/'change'/.test(m[0]) ? 'change' : 'input'); return [...e]; };

for (const c of all) {
  const dir = `${P}components/${c.comp}/`, cls = F[c.comp];
  out(dir + 'preview.html', `<!-- @dsCard group="${c.group}" height=${c.height} -->
<style>html,body{margin:0;height:100%}</style>
<div class="fru-stage" style="position:relative">${c.html}</div>
<script>${c.js ? `Fruti.ready(()=>{${c.js}})` : ''}</script>
`);
  let md = c.doc + '\n';
  if (cls?.p) {
    const ex = c.html.match(new RegExp(`<${tag(c.comp)}[^>]*>`))?.[0] ?? `<${tag(c.comp)}>`;
    md += `\n\`\`\`html\n${ex}</${tag(c.comp)}>\n\`\`\`\n`;
    const p = Object.entries(cls.p);
    if (p.length) md += `\n| Attribut | Type | Par défaut |\n|---|---|---|\n${p.map(([k, v]) => { const s = JSON.stringify(v) ?? ''; return `| \`${k.replace(/[A-Z]/g, x => '-' + x.toLowerCase())}\` | ${ty(v)} | ${s.length > 60 ? 'exemple intégré' : '`' + s.replace(/\|/g, '\\|') + '`'} |`; }).join('\n')}\n`;
    const e = events(c.comp); if (e.length) md += `\nÉvénements : ${e.map(x => '`' + x + '`').join(', ')}. Les valeurs sont dans \`event.detail\`.\n`;
  }
  out(dir + 'README.md', md);
}
out(P + 'components/index.d.ts', `// Types de la bibliothèque Fruti. Chaque composant est un élément HTML.\n${have.map(n => `interface ${n}Props {\n${Object.entries(F[n].p).map(([k, v]) => `  ${k}?: ${ty(v)};`).join('\n')}\n}`).join('\n')}\ndeclare namespace Fruti {\n${have.map(n => `  type ${n} = HTMLElement & Required<${n}Props>;`).join('\n')}\n  function toast(text: string, options?: { tone?: 'accent' | 'go' | 'warn' | 'stop'; icon?: string; action?: string; run?: () => void; time?: number }): () => void;\n  function menu(items: any[], at: Element | { x: number; y: number }, focus?: boolean): Promise<void>;\n}\ninterface HTMLElementTagNameMap {\n${have.map(n => `  '${tag(n)}': Fruti.${n};`).join('\n')}\n}\n`);
out(P + 'components/Cover/preview.html', R(here('src/cover.html'), 'utf8').replace(/\r/g, ''));
out(P + 'README.md', R(here('src/book.md'), 'utf8').replace(/\r/g, ''));
out(P + 'tokens.json', JSON.stringify(tokens, null, 1));
const now = new Date().toISOString();
out(P + 'design-system.json', JSON.stringify({ v: 3, layout: 'files', createdOnFiles: { v: 1, at: now }, title: 'Fruti', namespace: 'Fruti', libraries: [], sections: {}, groups: [], assetGroups: {}, blobs: {}, docs: { readme: 'project/README.md', sections: [] }, lastChange: { by: 'Claude', at: now, via: 'publish', note: 'Première version' } }, null, 1));

// Contrôle local
const ids = tokens.color.themes.map(t => t.id), fams = tokens.type.families;
const val = (t, id) => typeof t.value === 'string' ? t.value : t.value[id];
const flat = [...tokens.spacing.tokens, ...tokens.radius.tokens].map(t => `--${t.name}:${t.value}`).join(';');
const tcss = `:root{--font-sans:${fams.sans};${flat}}\n` + ids.map((id, i) => `${i ? '' : ':root,'}[data-theme="${id}"]{${[...tokens.color.tokens, ...tokens.shadow.tokens].map(t => `--${t.name}:${val(t, id)}`).join(';')}}`).join('\n');
out('local/tokens.css', tcss);
const shell = (body, extra = '') => `<!DOCTYPE html><html lang="fr" data-theme="aero"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="tokens.css"><link rel="stylesheet" href="../project/components/bundle.css"><script>if(location.search.includes('rm')){const m=matchMedia;window.matchMedia=q=>q.includes('reduced-motion')?{matches:true,addEventListener(){}}:m(q)}window.__e=[];addEventListener('error',e=>__e.push(e.message+' @'+e.lineno));addEventListener('unhandledrejection',e=>__e.push('rejet '+e.reason));document.documentElement.dataset.theme=new URLSearchParams(location.search).get('t')||'aero'</script><script src="../project/components/bundle.js"></script>${extra}</head><body>${body}</body></html>`;
for (const c of [...all.map(c => c.comp), 'Cover']) out(`local/${c}.html`, shell(R(here(`${P}components/${c}/preview.html`), 'utf8')));
out('local/index.html', shell(all.map(c => `<section><h2>${c.comp}</h2><iframe src="${c.comp}.html" height="${c.height}" data-c="${c.comp}" loading="eager"></iframe></section>`).join(''), `<style>body{margin:8px;background:#dfe6ea;columns:3 420px;column-gap:10px;font:13px sans-serif}section{break-inside:avoid;margin-bottom:8px}h2{font-size:13px;margin:0}iframe{width:100%;border:0;display:block}</style><script>addEventListener('DOMContentLoaded',()=>{const t=new URLSearchParams(location.search),g=t.get('g');document.querySelectorAll('iframe').forEach(f=>{if(g&&!g.split(',').includes(f.dataset.c))f.parentElement.remove();else f.src+='?t='+(t.get('t')||'aero')})})</script>`));
console.log(have.length, 'composants,', all.length, 'aperçus,', (js.length / 1024).toFixed(0) + ' Ko JS,', (css.length / 1024).toFixed(0) + ' Ko CSS');
