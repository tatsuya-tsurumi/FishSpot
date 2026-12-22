module.exports = (res, status, message) => res.status(status).render('error', {
  status, message, pageTitle: 'エラー'
});
