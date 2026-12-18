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

const docCache = new Map(); // `${owner}:${section}` -> { at, docs: Map(id -> document) }
const DOC_MS = 5 * 60_000;

async function sectionDocs(s, owner, section) {
  const key = owner + ':' + section;
  const hit = docCache.get(key);
  if (hit && Date.now() - hit.at < DOC_MS) return hit.docs;
  const docs = new Map();
  for (let start = 0; start < 1000; start += 200) {
    const r = await s.get(`/sections/${section}/documents?start=${start}&limit=200`);
    for (const d of r.document || []) docs.set(String(d.id), d);
    if (!(r.document || []).length || docs.size >= Number(r.total || 0)) break;
  }
  if (docCache.size > 500) docCache.delete(docCache.keys().next().value);
  docCache.set(key, { at: Date.now(), docs });
  return docs;
}

/** One folder of a course: -> {title, items:[{id, kind, title, desc, url, files:[{name,size,ext}]}]} */
export async function courseFolder(s, owner, domain, section, folder = '0') {
  const [r, docs] = await Promise.all([s.get(`/courses/${section}/folder/${folder}`), sectionDocs(s, owner, section).catch(() => new Map())]);
  const web = `https://${domain}`;
  const folderUrl = (f) => `${web}/course/${section}/materials?f=${f}`;
  const items = [];
  for (const it of (r['folder-item'] || []).slice(0, 500)) {
    if (!KINDS.has(it.type) || !/^\d{1,20}$/.test(String(it.id))) continue;
    const base = { id: String(it.id), title: strip(it.title, 200) || 'Untitled', desc: strip(it.body, 300) };
    if (it.type === 'folder') { items.push({ ...base, kind: 'folder' }); continue; }
    if (it.type === 'page') { items.push({ ...base, kind: 'page', url: `${web}/page/${it.id}` }); continue; }
    if (it.type === 'assignment') { items.push({ ...base, kind: 'assignment', url: `${web}/assignment/${it.id}` }); continue; }
    if (it.type !== 'document') { items.push({ ...base, kind: it.type.startsWith('assessment') ? 'assessment' : it.type, url: folderUrl(folder) }); continue; }
    const d = docs.get(String(it.id));
    const links = linksOf(d);
    const files = filesOf(d);
    if (it.document_type === 'link' || (links.length && !files.length)) items.push({ ...base, kind: 'link', url: links[0]?.url || folderUrl(folder) });
    else items.push({ ...base, kind: 'file', files, url: folderUrl(folder) });
  }
  return { title: strip(r.self?.title, 200), items };
}

/** An assignment's attachments from the teacher, and the files this student turned in (newest first). */
export async function assignmentFiles(s, uid, section, assignment) {
  const [a, sub] = await Promise.all([
    s.get(`/sections/${section}/assignments/${assignment}?with_attachments=1`),
    s.get(`/sections/${section}/submissions/${assignment}/${uid}?with_attachments=1&all_revisions=1`).catch(() => null), // none, or no dropbox
  ]);
  const submitted = (Array.isArray(sub?.revision) ? sub.revision : []).filter((r) => [0, '0'].includes(r.draft))
    .sort((x, y) => Number(y.created) - Number(x.created)).slice(0, 20)
    .flatMap((r) => filesOf(r).map((f) => ({ ...f, at: Number(r.created) ? Number(r.created) * 1000 : null })));
  return { files: filesOf(a), links: linksOf(a), submitted };
}

/** The student's own Schoology Resources (and group collections they can see). */
export async function myResources(s, uid) {
  const r = await s.get('/collections');
  const out = [];
  for (const c of (r.collection || []).slice(0, 20)) {
    if (!/^\d{1,20}$/.test(String(c.id))) continue;
    const mine = String(c.uid) === String(uid);
    let items = [];
    try {
      const res = await s.get(`/collections/${c.id}/resources?start=0&limit=200`);
      items = (res.resources || res.resource || []).slice(0, 200).map((x) => ({
        id: String(x.id), title: strip(x.title, 200) || 'Untitled', kind: strip(x.type, 20) || 'file',
        url: https(x.url) || https(x.attachments?.links?.link?.[0]?.url) || null,
      }));
    } catch { items = null; }
    out.push({ id: String(c.id), title: strip(c.title, 120) || 'Collection', mine, items });
  }
  return out.sort((a, b) => b.mine - a.mine);
}
