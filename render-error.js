function renderError(res, status, message) {
  res.status(status).set('Cache-Control', 'private, no-store');
  const method = res.req.method;
  res.render('error', {
    status, message, pageTitle: `エラー ${status}`,
    uncertainWrite: status === 500 && !['GET', 'HEAD', 'OPTIONS'].includes(method)
  }, (error, html) => {
    if (!error) return res.send(html);
    console.error('エラー画面の表示に失敗しました');
    if (res.headersSent) return res.destroy();
    return res.type('text/plain').send(`エラー ${status}\n処理を完了できませんでした。`);
  });
}

function renderBrowserError(res, status, message) {
  // Shared middleware already returns a plain message for these API errors.
  if (res.locals.apiEndpoint) return res.status(status).send(message);
  return renderError(res, status, message);
}

module.exports = renderError;
module.exports.renderBrowserError = renderBrowserError;
