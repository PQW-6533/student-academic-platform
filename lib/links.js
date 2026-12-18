// Documents linked to assignments, per student (record set links/<hash>.json in data/app.sqlite)
//   { "<sectionId>:<assignmentId>": [ {id, kind, itemId, name, webUrl, via, at} ] }
// kind: "onedrive" (a OneDrive file, found by its ID even after a rename or move) or "url"
// (any https link the student pasted: Notability, Google Docs, ...). via: created | picked | pasted.
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { readRecords, writeRecords, removeRecords } from './records.js';

const DIR = () => path.resolve('data', 'links');
const fileFor = (username) => path.join(DIR(), crypto.createHash('sha256').update('sap-links:' + username).digest('hex').slice(0, 32) + '.json');
const PER_ASSIGNMENT = 20;
const ASSIGNMENTS = 2000;

export const linkKey = (sectionId, assignmentId) => `${sectionId}:${assignmentId}`;

export function listLinks(username) {
  return readRecords(fileFor(username));
}

export function addLink(username, key, link) {
  const all = readRecords(fileFor(username));
  const list = all[key] || [];
  if (link.itemId && list.some((l) => l.itemId === link.itemId)) return list.find((l) => l.itemId === link.itemId);
  if (link.kind === 'url' && list.some((l) => l.webUrl === link.webUrl)) return list.find((l) => l.webUrl === link.webUrl);
  if (list.length >= PER_ASSIGNMENT) throw Object.assign(new Error('Too many documents on this assignment'), { status: 400 });
  if (!all[key] && Object.keys(all).length >= ASSIGNMENTS) throw Object.assign(new Error('Too many linked assignments'), { status: 400 });
  const saved = { id: crypto.randomBytes(6).toString('hex'), ...link, at: new Date().toISOString() };
  all[key] = [...list, saved];
  writeRecords(fileFor(username), all);
  return saved;
}

export function removeLink(username, key, id) {
  const all = readRecords(fileFor(username));
  const list = all[key] || [];
  const next = list.filter((l) => l.id !== id);
  if (next.length === list.length) return false;
  if (next.length) all[key] = next; else delete all[key];
  writeRecords(fileFor(username), all);
  return true;
}

export function removeAllLinks(username) {
  removeRecords(fileFor(username)); // imports an old file first, which leaves a backup
  fs.rmSync(fileFor(username) + '.migrated', { force: true });
}

/** A friendly default name for a pasted link. */
export function nameForUrl(u) {
  const host = u.hostname.replace(/^www\./, '');
  if (/(^|\.)notability\.com$/.test(host)) return 'Notability note';
  if (host === 'docs.google.com') return 'Google document';
  if (/sharepoint\.com$|onedrive\.live\.com$|1drv\.ms$/.test(host)) return decodeURIComponent(u.searchParams.get('file') || '') || 'OneDrive document';
  return host;
}
