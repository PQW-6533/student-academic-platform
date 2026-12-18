import test from 'node:test';
import assert from 'node:assert/strict';
import { courseFolder, myResources } from '../lib/materials.js';

const fake = {
  async get(path) {
    if (path.startsWith('/courses/5/folder/0')) return { self: { title: '' }, 'folder-item': [
      { id: 10, type: 'folder', title: 'Unit <b>1</b>', body: '<p>Intro &amp; more</p>' },
      { id: 11, type: 'document', document_type: 'link', title: 'Slides' },
      { id: 12, type: 'document', title: 'Notes.pdf' },
      { id: 13, type: 'assignment', title: 'Lab' },
      { id: 14, type: 'page', title: 'Read me' },
      { id: 15, type: 'weird', title: 'Album' },
      { id: 'x', type: 'folder', title: 'bad id' },
      { id: 16, type: 'document', document_type: 'link', title: 'Evil link' },
    ] };
    if (path.startsWith('/sections/5/documents')) return { total: 3, document: [
      { id: 11, attachments: { links: { link: [{ title: 'Slides', url: 'https://docs.google.com/x' }] } } },
      { id: 12, attachments: { files: { file: [{ filename: 'Notes.pdf', filesize: 2048, extension: 'pdf' }] } } },
      { id: 16, attachments: { links: { link: [{ title: 'x', url: 'javascript:alert(1)' }] } } },
    ] };
    if (path.startsWith('/collections?')) return { collection: [{ id: 2, title: 'Group stuff', uid: null }, { id: 1, title: 'Home', uid: 7 }] };
    if (path.startsWith('/collections/1/')) return { resources: [{ id: 3, title: 'My file', type: 'file' }] };
    if (path.startsWith('/collections/2/')) throw Object.assign(new Error('no'), { status: 403 });
    throw new Error('unexpected ' + path);
  },
};

test('course folder lists folders, files, links, pages and assignments safely', async () => {
  const r = await courseFolder(fake, 'u', 'school.example', '5', '0');
  assert.deepEqual(r.items.map((i) => [i.kind, i.title]), [
    ['folder', 'Unit 1'], ['link', 'Slides'], ['file', 'Notes.pdf'], ['assignment', 'Lab'], ['page', 'Read me'], ['other', 'Album'], ['link', 'Evil link']]);
  assert.equal(r.partial, true, 'an item that could not be shown is reported');
  assert.equal(r.items[0].desc, 'Intro & more', 'HTML is stripped');
  assert.equal(r.items[1].url, 'https://docs.google.com/x');
  assert.deepEqual(r.items[2].files, [{ name: 'Notes.pdf', size: 2048, ext: 'pdf', path: null }]);
  assert.equal(r.items[2].url, 'https://school.example/course/5/materials?f=0', 'files open on Schoology');
  assert.ok(!r.items[6].url.startsWith('javascript'), 'non-https links are never passed on');
});

test('resources: own collection first, unreadable ones marked', async () => {
  const r = await myResources(fake, 7);
  assert.equal(r.partial, false);
  assert.deepEqual(r.collections.map((c) => [c.title, c.mine, c.items && c.items.length]), [['Home', true, 1], ['Group stuff', false, null]]);
});

test('file links: only Schoology attachment paths, only to its file server', async (t) => {
  const { Schoology } = await import('../lib/schoology.js');
  const s = new Schoology('k', 's');
  const good = 'https://api.schoology.com/v1/attachment/12/source/0a1b.pdf';
  let next = { status: 302, headers: { location: 'https://files-cdn.schoology.com/x?Signature=1' } };
  const f = t.mock.method(global, 'fetch', async () => new Response(null, next));
  assert.equal(await s.fileLink(good), 'https://files-cdn.schoology.com/x?Signature=1');
  await s.fileLink('https://api.schoology.com/v1/submission/12/source/0a1b.pdf'); // a turned-in file
  for (const bad of ['https://evil.example/v1/attachment/12/source/a.pdf', good + '/../../users/me', 'https://api.schoology.com/v1/users/me', good + '?x=1', null])
    await assert.rejects(s.fileLink(bad), { status: 400 });
  assert.equal(f.mock.callCount(), 2, 'refused paths are never requested');
  next = { status: 302, headers: { location: 'https://evil.example/x' } };
  await assert.rejects(s.fileLink(good), { status: 502 });
  next = { status: 403 };
  await assert.rejects(s.fileLink(good), { status: 404 });
});

test('assignment files: attachments, links and turned-in files, drafts left out', async () => {
  const { assignmentFiles } = await import('../lib/materials.js');
  const file = (n) => ({ filename: n, filesize: 5, extension: 'pdf', download_path: 'https://api.schoology.com/v1/attachment/7/source/ab.pdf' });
  const s = { get: async (p) => p.includes('/submissions/') ? { revision: [
    { draft: 0, created: 1, attachments: { files: { file: [file('old.pdf')] } } },
    { draft: 1, created: 9, attachments: { files: { file: [file('draft.pdf')] } } },
    { draft: 0, created: 5, attachments: { files: { file: [file('new.pdf')] } } }] }
    : { attachments: { files: { file: [file('sheet.pdf'), { ...file('odd.pdf'), download_path: 'https://evil.example/' }] }, links: { link: [{ title: 'Site', url: 'https://a.example/' }, { title: 'bad', url: 'javascript:1' }] } } } };
  const r = await assignmentFiles(s, '9', '1', '2');
  assert.deepEqual(r.files.map((f) => [f.name, Boolean(f.path)]), [['sheet.pdf', true], ['odd.pdf', false]]);
  assert.deepEqual(r.links.map((l) => l.title), ['Site']);
  assert.deepEqual(r.submitted.map((f) => f.name), ['new.pdf', 'old.pdf']);
});

const docs = (from, n) => Array.from({ length: n }, (_, i) => ({ id: from + i, attachments: { links: { link: [{ title: 'L', url: 'https://a.example/' + (from + i) }] } } }));
const items = (n) => ({ 'folder-item': Array.from({ length: n }, (_, i) => ({ id: i + 1, type: 'document', title: 'D' + (i + 1) })) });
const folderWith = async (owner, n, answer) => courseFolder({ get: async (p) => p.startsWith('/courses/') ? items(n) : answer(Number(new URL(p, 'https://x').searchParams.get('start'))) }, owner, 'school.example', '5');

test('course documents: every page is read, with or without a total', async () => {
  for (const total of [450, undefined]) {
    const r = await folderWith('pages' + total, 450, (start) => ({ total, document: docs(start + 1, Math.min(200, 450 - start)) }));
    assert.equal(r.partial, false);
    assert.equal(r.items.at(-1).url, 'https://a.example/450');
  }
});
test('course documents: a failed or cut-off list is reported and not remembered', async () => {
  const fail = () => { throw Object.assign(new Error('private'), { status: 503 }); };
  const cases = { first: fail, second: (s) => s ? fail() : { total: 300, document: docs(1, 200) },
    repeated: () => ({ total: 300, document: docs(1, 200) }), short: (s) => ({ total: 300, document: s ? [] : docs(1, 200) }) };
  for (const [name, answer] of Object.entries(cases)) {
    const r = await folderWith(name, 300, answer);
    assert.equal(r.partial, true, name);
    assert.equal(r.items.length, 300, 'items stay listed');
    const again = await folderWith(name, 300, (s) => ({ total: 300, document: docs(s + 1, Math.min(200, 300 - s)) }));
    assert.equal(again.partial, false, name + ' recovers');
  }
});
test('assignment files: "nothing turned in" differs from "could not check"', async () => {
  const { assignmentFiles } = await import('../lib/materials.js');
  const run = async (status, allow_dropbox) => (await assignmentFiles({ get: async (p) => {
    if (p.includes('/submissions/')) throw Object.assign(new Error('x'), { status });
    return { allow_dropbox };
  } }, '9', '1', '2')).partial;
  assert.deepEqual([await run(404, '1'), await run(403, '0'), await run(403, '1'), await run(503, '0')], [false, false, true, true]);
});
