const { promisify } = require('node:util');
const mongoose = require('mongoose');
const { MongoStore } = require('connect-mongo');
const { beginWrite } = require('./write-gate');
const User = require('./models/user');

function createSessionStore(dbUrl, secret, ttl) {
  const store = MongoStore.create({ mongoUrl: dbUrl, crypto: { secret }, ttl });
  const save = store.set.bind(store);
  store.set = (sid, session, callback = () => {}) => {
    const identity = session.passport?.user;
    if (!identity) return save(sid, session, callback);
    const release = beginWrite();
    if (!release) return callback(null);

    // Reject a stale write even after the credential change or deletion finished.
    const filter = User.sessionFilter(identity);
    if (!filter) {
      release();
      return callback(null);
    }
    User.exists(filter).then(user => {
      if (!user) {
        release();
        return callback(null);
      }
      save(sid, session, error => {
        release();
        callback(error);
      });
    }, error => {
      release();
      callback(error);
    });
  };
  return store;
}

async function removeUserSessions(store, user) {
  const get = promisify(store.get.bind(store));
  const destroy = promisify(store.destroy.bind(store));
  // Session payloads are encrypted. Read them with connect-mongo and compare
  // the exact account ID, or the username of a pre-upgrade session.
  const sessions = mongoose.connection.db.collection('sessions');
  for await (const { _id } of sessions.find({ expires: { $gt: new Date() } }, { projection: { _id: 1 } })) {
    const identity = (await get(_id))?.passport?.user;
    const legacyMatch = typeof user.username === 'string' && identity === user.username;
    if (identity?.id === String(user._id) || legacyMatch) await destroy(_id);
  }
}

module.exports = { createSessionStore, removeUserSessions };
