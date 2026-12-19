// Course materials (Schoology folders, files, links, pages) and the student's personal resources.
// Each file carries its Schoology download path; POST /api/me/file turns that into a temporary
// link. A few files are refused by Schoology (403) and only open on its own site.
import { FILE_PATH } from './schoology.js';

const strip = (h, max = 300) => String(h || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim().slice(0, max);
const https = (u) => (/^https:\/\/[^\s]+$/i.test(String(u || '')) && String(u).length <= 2000 ? String(u) : null);
const fileOf = (f) => ({
  name: strip(f.filename || f.title, 200) || 'File', size: Number(f.filesize) || 0, ext: strip(f.extension, 10).toLowerCase(),
  path: FILE_PATH.test(String(f.download_path || '')) ? f.download_path : null,
});
const filesOf = (x) => (x?.attachments?.files?.file || []).slice(0, 50).map(fileOf);
const linksOf = (x) => (x?.attachments?.links?.link || []).slice(0, 50).map((l) => ({ title: strip(l.title, 200) || 'Link', url: https(l.url) })).filter((l) => l.url);
const KINDS = new Set(['folder', 'assignment', 'page', 'discussion', 'assessment', 'assessment_v2', 'document']);

const tooManyFiles = (x) => (x?.attachments?.files?.file || []).length > 50 || (x?.attachments?.links?.link || []).length > 50;

/** Every page of a list. complete is false when Schoology stopped early, so callers can say so. */
async function pageAll(s, path, keys, maxPages = 10) {
  const rows = new Map();
  let start = 0, total = 0;
  for (let page = 0; page < maxPages; page++) {
    let r;
    try { r = await s.get(`${path}?start=${start}&limit=200`); }
    catch (e) { if (!page) throw e; return { rows, complete: false }; } // keep what already arrived
    const list = keys.map((k) => r[k]).find(Array.isArray);
    total = Math.max(total, Number(r.total) || 0);
    if (!list?.length) return { rows, complete: rows.size >= total && !r.links?.next };
    const before = rows.size;
    for (const x of list) rows.set(String(x.id), x);
    if (rows.size === before) return { rows, complete: false }; // the same page again
    start += list.length;
    if (!r.links?.next && rows.size >= total && (total || list.length < 200)) return { rows, complete: true };
  }
  return { rows, complete: false };
}

const docCache = new Map(); // `${owner}:${section}` -> { at, docs: Map(id -> document) }
/** Forget a student's cached materials (account deleted). */
let cleared = 0; // loads that started before a clear are not remembered
export function clearMaterials(owner) {
  cleared++;
  for (const key of docCache.keys()) if (key.startsWith(owner + ':')) docCache.delete(key);
}
const DOC_MS = 5 * 60_000;

async function sectionDocs(s, owner, section) {
  const key = owner + ':' + section;
  const hit = docCache.get(key);
  if (hit && Date.now() - hit.at < DOC_MS) return { rows: hit.docs, complete: true };
  const before = cleared;
  const got = await pageAll(s, `/sections/${section}/documents`, ['document']);
  if (!got.complete || before !== cleared) return got; // try again next time instead of remembering a partial list
  for (const [k, v] of docCache) if (Date.now() - v.at >= DOC_MS) docCache.delete(k);
  if (docCache.size > 500) docCache.delete(docCache.keys().next().value);
  docCache.set(key, { at: Date.now(), docs: got.rows });
  return got;
}

/** One folder of a course (partial: something may be missing): -> {title, partial, items:[{id, kind, title, desc, url, files:[{name,size,ext}]}]} */
export async function courseFolder(s, owner, domain, section, folder = '0') {
  const [r, { rows: docs, complete }] = await Promise.all([s.get(`/courses/${section}/folder/${folder}`), sectionDocs(s, owner, section).catch(() => ({ rows: new Map(), complete: false }))]);
  const web = `https://${domain}`;
  const folderUrl = (f) => `${web}/course/${section}/materials?f=${f}`;
  const items = [];
  const all = Array.isArray(r['folder-item']) ? r['folder-item'] : [];
  let partial = all.length > 500 || Number(r.total) > all.length || Boolean(r.links?.next)
    || (!complete && all.some((it) => it.type === 'document')); // documents are the only kind that needs the extra list
  for (const it of all.slice(0, 500)) {
    if (!/^\d{1,20}$/.test(String(it.id))) { partial = true; continue; }
    const base = { id: String(it.id), title: strip(it.title, 200) || 'Untitled', desc: strip(it.body, 300) };
    if (it.type === 'folder') { items.push({ ...base, kind: 'folder' }); continue; }
    if (it.type === 'page') { items.push({ ...base, kind: 'page', url: `${web}/page/${it.id}` }); continue; }
    if (it.type === 'assignment') { items.push({ ...base, kind: 'assignment', url: `${web}/assignment/${it.id}` }); continue; }
    if (!KINDS.has(it.type)) { items.push({ ...base, kind: 'other', url: folderUrl(folder) }); continue; } // albums, tools, ...: show them, opened on Schoology
    if (it.type !== 'document') { items.push({ ...base, kind: it.type.startsWith('assessment') ? 'assessment' : it.type, url: folderUrl(folder) }); continue; }
    const d = docs.get(String(it.id));
    if (tooManyFiles(d)) partial = true;
    const links = linksOf(d);
    const files = filesOf(d);
    if (it.document_type === 'link' || (links.length && !files.length)) items.push({ ...base, kind: 'link', url: links[0]?.url || folderUrl(folder) });
    else items.push({ ...base, kind: 'file', files, url: folderUrl(folder) });
  }
  return { title: strip(r.self?.title, 200), partial, items };
}

/** An assignment's attachments from the teacher, and the files this student turned in (newest first). */
export async function assignmentFiles(s, uid, section, assignment) {
  let subError = null;
  const [a, sub] = await Promise.all([
    s.get(`/sections/${section}/assignments/${assignment}?with_attachments=1`),
    s.get(`/sections/${section}/submissions/${assignment}/${uid}?with_attachments=1&all_revisions=1`).catch((e) => { subError = e; return null; }),
  ]);
  // 404, or any refusal on an assignment without a dropbox, just means nothing was turned in here.
  const noDropbox = subError?.status === 404 || (subError?.status === 403 && String(a.allow_dropbox) !== '1');
  const all = Array.isArray(sub?.revision) ? sub.revision : [];
  const sent = all.filter((r) => [0, '0'].includes(r.draft)).sort((x, y) => Number(y.created) - Number(x.created));
  const partial = Boolean(subError && !noDropbox) || Number(sub?.total) > all.length || Boolean(sub?.links?.next)
    || sent.length > 20 || tooManyFiles(a) || sent.some(tooManyFiles);
  const submitted = sent.slice(0, 20)
    .flatMap((r) => filesOf(r).map((f) => ({ ...f, at: Number(r.created) ? Number(r.created) * 1000 : null })));
  return { partial, files: filesOf(a), links: linksOf(a), submitted };
}

/** The student's own Schoology Resources (and group collections they can see). */
export async function myResources(s, uid) {
  const list = await pageAll(s, '/collections', ['collection']);
  let partial = !list.complete || list.rows.size > 50;
  const out = [];
  for (const c of [...list.rows.values()].slice(0, 50)) {
    if (!/^\d{1,20}$/.test(String(c.id))) { partial = true; continue; }
    const mine = String(c.uid) === String(uid);
    let items = [];
    try {
      const res = await pageAll(s, `/collections/${c.id}/resources`, ['resources', 'resource']);
      if (!res.complete) partial = true;
      items = [...res.rows.values()].map((x) => ({
        id: String(x.id), title: strip(x.title, 200) || 'Untitled', kind: strip(x.type, 20) || 'file',
        url: https(x.url) || https(x.attachments?.links?.link?.[0]?.url) || null,
      }));
    } catch { items = null; }
    out.push({ id: String(c.id), title: strip(c.title, 120) || 'Collection', mine, items });
  }
  return { partial, collections: out.sort((a, b) => b.mine - a.mine) };
}
