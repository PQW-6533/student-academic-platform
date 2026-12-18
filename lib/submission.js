import { validId } from './schoology.js';

// Confirm only a new non-draft revision on the signed-in student's own item.
const notSent = { ok: false, status: 'not_sent', revisionId: null, late: null };
const unknown = { ok: false, status: 'unverified', revisionId: null, late: null };
const id = r => String(r.revision_id);
function matches(r, uid, section, assignment) {
  return validId(r?.revision_id) && validId(r.uid) && String(r.uid) === String(uid)
    && [0, '0'].includes(r.draft)
    && (r.section_id == null || (validId(r.section_id) && String(r.section_id) === section))
    && (r.grade_item_id == null || (validId(r.grade_item_id) && String(r.grade_item_id) === assignment));
}

export async function submitOnce(client, section, assignment, send, active) {
  const { uid } = await client.me();
  const revisions = () => client.submissions(section, assignment, uid);
  // A receipt can include older revisions. Only submit if we have a baseline.
  let before;
  try {
    before = await revisions();
  } catch {
    return notSent;
  }
  if (!Array.isArray(before) || before.some(r => !validId(r?.revision_id)) || !active()) return notSent;
  const previous = new Set(before.map(id));
  try {
    const receipt = await send();
    if (!Array.isArray(receipt.revision)) return unknown;
    const fresh = receipt.revision.filter(r => matches(r, uid, section, assignment)
      && !previous.has(id(r)));
    if (fresh.length !== 1) return unknown;
    const verified = (await revisions()).find(r => matches(r, uid, section, assignment) && id(r) === id(fresh[0]));
    if (!verified) return unknown;
    const late = [0, '0', 1, '1'].includes(verified.late) ? Boolean(Number(verified.late)) : null;
    return { ok: true, status: 'confirmed', revisionId: id(verified), late };
  } catch {
    // A lost POST response can mean the write already succeeded. Never replay it.
    return unknown;
  }
}

// A prior submission proves only that some revision exists, not that a new write succeeded.
export async function hasSubmission(client, section, assignment) {
  const { uid } = await client.me();
  const revisions = await client.submissions(section, assignment, uid);
  return revisions.some(r => matches(r, uid, section, assignment));
}
