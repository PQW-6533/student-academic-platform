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
      { id: 15, type: 'weird', title: 'skip me' },
      { id: 'x', type: 'folder', title: 'bad id' },
      { id: 16, type: 'document', document_type: 'link', title: 'Evil link' },
    ] };
    if (path.startsWith('/sections/5/documents')) return { total: 3, document: [
      { id: 11, attachments: { links: { link: [{ title: 'Slides', url: 'https://docs.google.com/x' }] } } },
      { id: 12, attachments: { files: { file: [{ filename: 'Notes.pdf', filesize: 2048, extension: 'pdf' }] } } },
      { id: 16, attachments: { links: { link: [{ title: 'x', url: 'javascript:alert(1)' }] } } },
    ] };
    if (path === '/collections') return { collection: [{ id: 2, title: 'Group stuff', uid: null }, { id: 1, title: 'Home', uid: 7 }] };
    if (path.startsWith('/collections/1/')) return { resources: [{ id: 3, title: 'My file', type: 'file' }] };
    if (path.startsWith('/collections/2/')) throw Object.assign(new Error('no'), { status: 403 });
    throw new Error('unexpected ' + path);
  },
};

test('course folder lists folders, files, links, pages and assignments safely', async () => {
  const r = await courseFolder(fake, 'u', 'school.example', '5', '0');
  assert.deepEqual(r.items.map((i) => [i.kind, i.title]), [
    ['folder', 'Unit 1'], ['link', 'Slides'], ['file', 'Notes.pdf'], ['assignment', 'Lab'], ['page', 'Read me'], ['link', 'Evil link']]);
  assert.equal(r.items[0].desc, 'Intro & more', 'HTML is stripped');
  assert.equal(r.items[1].url, 'https://docs.google.com/x');
  assert.deepEqual(r.items[2].files, [{ name: 'Notes.pdf', size: 2048, ext: 'pdf' }]);
  assert.equal(r.items[2].url, 'https://school.example/course/5/materials?f=0', 'files open on Schoology');
  assert.ok(!r.items[5].url.startsWith('javascript'), 'non-https links are never passed on');
});

test('resources: own collection first, unreadable ones marked', async () => {
  const r = await myResources(fake, 7);
  assert.deepEqual(r.map((c) => [c.title, c.mine, c.items && c.items.length]), [['Home', true, 1], ['Group stuff', false, null]]);
});
