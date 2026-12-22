const AccountDeletion = require('./models/account-deletion');

// FishSpot beta runs a single application process. Hold the gate until the
// handler actually settles, including when the client disconnects.
let writes = 0;
let exclusive = false;

function beginWrite() {
  if (exclusive) return null;
  writes++;
  return () => { writes--; };
}

function beginDeletion() {
  if (exclusive || writes) return null;
  exclusive = true;
  return () => { exclusive = false; };
}

function guardWrite(handler) {
  return async (req, res) => {
    const release = beginWrite();
    if (!release) return res.status(503).send('退会処理中です。少し待ってから再度お試しください。');
    try {
      if (req.user && await AccountDeletion.exists({ _id: req.user._id })) {
        return res.status(403).send('退会手続き中は変更できません。');
      }
      await handler(req, res);
    } finally {
      release();
    }
  };
}

module.exports = { beginWrite, beginDeletion, guardWrite };
