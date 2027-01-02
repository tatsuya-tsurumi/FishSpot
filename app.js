const isProduction = process.env.NODE_ENV === 'production';
if (!isProduction) require('dotenv').config();

const requiredSettings = ['SECRET'];
if (isProduction) requiredSettings.push('DB_URL');
const missingSettings = requiredSettings.filter(name => !process.env[name]?.trim());
if (missingSettings.length) {
  console.error('必須環境変数が設定されていません:', missingSettings.join(', '));
  process.exit(1);
}

const express = require('express');
const app = express();
const path = require('path');
const ejsMate = require('ejs-mate');
const methodOverride = require('method-override');
const mongoose = require('mongoose');
const passport = require('passport');
const LocalStrategy = require('passport-local');
const session = require('express-session');
const flash = require('connect-flash');
const helmet = require('helmet');
const { protectForms } = require('./csrf');
const { createPreviewAuth } = require('./preview-auth');
const { createHealthCheck } = require('./health-check');
const renderError = require('./render-error');
const legalPages = require('./legal-pages');
const { imageUrl, spotPhotos } = require('./spot-photos');
const { home } = require('./controllers/spots');

const User = require('./models/user');
const Spot = require('./models/spot');
const Report = require('./models/report');
const reportRoutes = require('./routes/reports');
const spotRoutes = require('./routes/spots');
const userRoutes = require('./routes/users');
const reviewRoutes = require('./routes/reviews');
const AccountDeletion = require('./models/account-deletion');
const { createSessionStore } = require('./session-store');
const dbUrl = process.env.DB_URL || 'mongodb://127.0.0.1:27017/fish-spot';
const secret = process.env.SECRET;
const sessionSeconds = 7 * 24 * 60 * 60;

if (isProduction && process.env.RENDER === 'true') app.set('trust proxy', 1);
const previewAuth = createPreviewAuth(process.env);
if (!previewAuth.configured) console.error('本番のプレビュー認証設定が不足または無効です');

const store = createSessionStore(dbUrl, secret, sessionSeconds);
app.locals.sessionStore = store;
store.on('error', () => console.error('セッションストアでエラーが発生しました'));

const sessionConfig = {
  name: 'session',
  store,
  secret,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    maxAge: sessionSeconds * 1000
  }
};
app.locals.defaultImageUrl = '/images/no-image.webp';
const { address: operatorEmail, createContactMailer } = require('./contact-mail');
const createContactRouter = require('./routes/contact');
app.locals.operatorContact = Object.freeze({ name: 'FishSpot運営', email: operatorEmail });
app.locals.imageUrl = imageUrl;
app.locals.spotPhotos = spotPhotos;
app.locals.clearSessionCookie = (res) => {
  const { httpOnly, sameSite, secure, path = '/' } = sessionConfig.cookie;
  res.clearCookie(sessionConfig.name, { httpOnly, sameSite, secure, path });
};

app.engine('ejs', ejsMate);
app.set('view engine', 'ejs');

app.set('views', path.join(__dirname, 'views'));
app.use((req, res, next) => {
  Object.assign(res.locals, {
    pagePath: req.path.replace(/\/$/, '') || '/',
    currentUser: null, deletionPending: false, success: [], error: []
  });
  next();
});
const mapLibreDist = path.dirname(require.resolve('maplibre-gl'));
const mapLibreWorker = '/vendor/maplibre/maplibre-gl-csp-worker.js';
const cspDirectives = {
  defaultSrc: ["'self'"],
  baseUri: ["'none'"],
  objectSrc: ["'none'"],
  formAction: ["'self'"],
  frameAncestors: ["'none'"],
  scriptSrc: ["'self'", 'https://cdn.jsdelivr.net/npm/bootstrap@5.0.2/dist/js/'],
  scriptSrcAttr: ["'none'"],
  styleSrc: ["'self'", 'https://cdn.jsdelivr.net/npm/bootstrap@5.0.2/dist/css/'],
  fontSrc: ["'self'"],
  imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com', 'https://images.unsplash.com'],
  connectSrc: ["'self'"],
  workerSrc: ["'none'"],
  upgradeInsecureRequests: isProduction ? [] : null
};
const standardCsp = helmet.contentSecurityPolicy({ directives: cspDirectives });
const vectorCsp = helmet.contentSecurityPolicy({
  directives: {
    ...cspDirectives,
    connectSrc: ["'self'", 'https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/',
      'https://cyberjapandata.gsi.go.jp/xyz/noto-jp/', 'https://cyberjapandata.gsi.go.jp/vector/sprite/',
      'https://tiles.openfreemap.org/planet', 'https://tiles.openfreemap.org/planet/'],
    workerSrc: ["'self'"]
  }
});
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: { policy: 'same-origin' },
  crossOriginResourcePolicy: { policy: 'same-origin' },
  frameguard: { action: 'deny' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  hsts: isProduction ? { maxAge: 31536000, includeSubDomains: false } : false
}));
app.use((req, res, next) => {
  // The worker fetches tiles under the CSP of its own response.
  const spotId = /^\/spots\/[a-f0-9]{24}\/?$/i.test(req.path);
  const viewingMap = (req.method === 'GET' || req.method === 'HEAD') &&
    (spotId || /^\/spots(?:\/(?:map|new|[a-f0-9]{24}\/edit))?\/?$/i.test(req.path) || req.path === mapLibreWorker);
  // Validation errors on form submissions render the position picker too.
  const renderingForm = (req.method === 'POST' && /^\/spots\/?$/i.test(req.path)) ||
    (spotId && (req.method === 'PUT' || (req.method === 'POST' && req.query._method === 'PUT')));
  const vectorMap = viewingMap || renderingForm;
  return (vectorMap ? vectorCsp : standardCsp)(req, res, next);
});
app.use((req, res, next) => {
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.get('/healthz', createHealthCheck(mongoose.connection, previewAuth.configured));
if (previewAuth.middleware) app.use(previewAuth.middleware);

app.use(express.static(path.join(__dirname, 'public')));
app.get(['/vendor/maplibre/maplibre-gl.css', '/vendor/maplibre/maplibre-gl-csp.js', mapLibreWorker], (req, res) => {
  res.sendFile(path.basename(req.path), { root: mapLibreDist });
});
app.get('/licenses/MapLibre-GL-JS.txt', (req, res) => {
  res.sendFile('LICENSE.txt', { root: path.dirname(mapLibreDist) });
});
app.get('/favicon.ico', (req, res) => res.redirect(301, '/images/favicon.ico'));
app.use((req, res, next) => {
  // Even public pages can contain account navigation, flash messages or CSRF tokens.
  res.set('Cache-Control', 'private, no-store');
  next();
});
app.use(express.urlencoded({ extended: true, limit: '32kb', parameterLimit: 32, depth: 2, inflate: false }));
app.use(methodOverride(req => {
  const method = req.query._method;
  if (method === 'PUT' || method === 'DELETE') return method;
}, { methods: ['POST'] }));
app.use((req, res, next) => {
  const addressLookup = req.method === 'POST' && /^\/spots\/address-lookup\/?$/i.test(req.path);
  const weather = (req.method === 'GET' || req.method === 'HEAD') && /^\/spots\/[^/]+\/weather\/?$/i.test(req.path);
  res.locals.apiEndpoint = addressLookup || weather;
  next();
});
app.use(session(sessionConfig));
app.use(protectForms);
app.use(flash());
app.use(passport.initialize());
app.use(passport.session());

passport.use(new LocalStrategy(User.authenticate()));
passport.serializeUser((user, done) => done(null, { id: String(user._id), version: user.authVersion ?? 0 }));
passport.deserializeUser(async (identity, done) => {
  try {
    // Username-only sessions cannot safely identify accounts after name reuse.
    const filter = User.sessionFilter(identity);
    if (!filter) return done(null, false);
    const user = await User.findOne(filter).select('_id username').lean();
    if (!user) return done(null, false);
    user.deletionPending = !!await AccountDeletion.exists({ _id: user._id });
    done(null, user);
  } catch (error) {
    done(error);
  }
});

app.use((req, res, next) => {
  res.locals.deletionPending = !!req.user?.deletionPending;
  res.locals.currentUser = req.user && !req.user.deletionPending ? { _id: String(req.user._id), username: req.user.username } : null;
  res.locals.success = req.flash('success');
  res.locals.error = req.flash('error');
  next();
});

app.get('/', home);
app.use('/contact', createContactRouter(createContactMailer()));

for (const [slug, page] of Object.entries(legalPages)) {
  app.get('/' + slug, (req, res) => res.render('legal/page', { slug, page, pageTitle: page.title }));
}

app.use('/spots', spotRoutes);
app.use('/spots/:id', reportRoutes);
app.use('/', userRoutes);
app.use('/spots/:id/reviews', reviewRoutes);

app.use((req, res) => renderError(res, 404, 'ページが見つかりませんでした。'));

app.use((error, req, res, _next) => {
  if (res.headersSent) return res.destroy();
  if (error.status === 400) return renderError(res, 400, '入力を確認してください。');
  if (error.status === 413) return renderError(res, 413, '入力が大きすぎます。');
  if (error.status === 415) return renderError(res, 415, 'この送信形式には対応していません。');
  console.error('リクエスト処理でエラーが発生しました');
  renderError(res, 500, '処理を完了できませんでした。');
});

const port = process.env.PORT || 3000;
async function start() {
  await mongoose.connect(dbUrl);
  await Promise.all([User.init(), Spot.init(), AccountDeletion.init(), Report.init()]);
  app.listen(port, () => console.log(`ポート${port}でリクエスト待受中`));
}
start().catch(() => {
  console.error('データベースの接続または索引の準備に失敗しました');
  process.exit(1);
});
