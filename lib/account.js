import { validId } from './schoology.js';
import { getUser, validUsername } from './store.js';
import { ownerKey } from './workspace.js';

// Accept only a session returned by sessionUser. The OAuth callback minted the
// reserved name from /users/me. Password accounts get their UID from registration.
// The provider subject can match across sign-ins without granting shared ownership.
export function resolveAccount(session) {
  if (!session) return null;
  const { username, creds } = session;
  const oauth = Boolean(creds.token);
  let record;
  if (oauth) {
    if (!creds.tokenSecret || !username.startsWith('schoology:')) return null;
    record = { uid:username.slice('schoology:'.length) };
  } else {
    if (!validUsername(username)) return null;
    record = getUser(username);
  }
  if (!validId(record?.uid)) return null;
  const subject = { provider:'schoology', uid:String(record.uid) };
  return {
    username, record, subject, method:oauth ? 'oauth' : 'password',
    // Retain both v1 storage keys. Linking requires separate proof and consent.
    owner:ownerKey(username, oauth ? username : subject.uid),
  };
}
