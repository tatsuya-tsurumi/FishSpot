const User = require('./models/user');
const AccountDeletion = require('./models/account-deletion');
const renderError = require('./render-error');

// FishSpot beta runs a single application process. Hold the gate until the
// handler actually settles, including when the client disconnects.
let writes = 0;
let exclusive = false;

function beginWrite() {
  if (exclusive) return null;
  writes++;
  return () => { writes--; };
}

function beginExclusiveWrite() {
  if (exclusive || writes) return null;
  exclusive = true;
  return () => { exclusive = false; };
}

function guardWrite(handler) {
  return async (req, res) => {
    const release = beginWrite();
    if (!release) return renderError(res, 503, 'アカウントを処理中です。少し待ってから再度お試しください。');
    try {
      if (req.user) {
        const filter = User.sessionFilter(req.session.passport?.user);
        if (!filter || !await User.exists(filter)) return res.redirect(303, '/login');
        if (await AccountDeletion.exists({ _id: req.user._id })) {
          return renderError(res, 403, '退会手続き中は変更できません。');
        }
      }
      await handler(req, res);
    } finally {
      release();
    }
  };
}

module.exports = { beginWrite, beginExclusiveWrite, guardWrite };
