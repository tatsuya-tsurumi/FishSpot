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
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'none'"],
      objectSrc: ["'none'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      scriptSrc: ["'self'", 'https://cdn.jsdelivr.net/npm/bootstrap@5.0.2/dist/js/',
        'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js',
        'https://cdn.jsdelivr.net/npm/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js'],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'", 'https://cdn.jsdelivr.net/npm/bootstrap@5.0.2/dist/css/',
        'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css',
        'https://cdn.jsdelivr.net/npm/leaflet.markercluster@1.5.3/dist/MarkerCluster.css',
        'https://cdn.jsdelivr.net/npm/leaflet.markercluster@1.5.3/dist/MarkerCluster.Default.css'],
      fontSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com', 'https://images.unsplash.com',
        'https://cyberjapandata.gsi.go.jp/xyz/std/', 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/images/'],
      connectSrc: ["'self'"],
      workerSrc: ["'none'"],
      upgradeInsecureRequests: isProduction ? [] : null
    }
  },
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: { policy: 'same-origin' },
  crossOriginResourcePolicy: { policy: 'same-origin' },
  frameguard: { action: 'deny' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  hsts: isProduction ? { maxAge: 31536000, includeSubDomains: false } : false
}));
app.use((req, res, next) => {
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.use(express.static(path.join(__dirname, 'public')));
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
