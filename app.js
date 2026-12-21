const isProduction = process.env.NODE_ENV === 'production';
if (!isProduction) require('dotenv').config();

const requiredSettings = ['SECRET', 'MAPBOX_TOKEN'];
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

const User = require('./models/user');
const spotRoutes = require('./routes/spots');
const userRoutes = require('./routes/users');
const reviewRoutes = require('./routes/reviews');
const { MongoStore } = require('connect-mongo');
const dbUrl = process.env.DB_URL || 'mongodb://127.0.0.1:27017/fish-spot';
const secret = process.env.SECRET;
const sessionSeconds = 7 * 24 * 60 * 60;

if (isProduction && process.env.RENDER === 'true') app.set('trust proxy', 1);

const store = MongoStore.create({
  mongoUrl: dbUrl,
  ttl: sessionSeconds,
  crypto: { secret }
});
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
app.locals.clearSessionCookie = (res) => {
  const { httpOnly, sameSite, secure, path = '/' } = sessionConfig.cookie;
  res.clearCookie(sessionConfig.name, { httpOnly, sameSite, secure, path });
};

app.engine('ejs', ejsMate);
app.set('view engine', 'ejs');

app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, "public")));
app.use(express.urlencoded({ extended: true}));
app.use(methodOverride('_method'));
app.use(session(sessionConfig));
app.use(flash());
app.use(passport.initialize());
app.use(passport.session());
app.use(helmet({
  contentSecurityPolicy: false,
}));

// const scriptSrcUrls = [
//   'https://api.mapbox.com',
//   'https://cdn.jsdelivr.net',
//   'https://unpkg.com'
// ];
// const styleSrcUrls = [
//   'https://api.mapbox.com',
//   'https://cdn.jsdelivr.net'
// ];
// const connectSrcUrls = [
//   'https://api.mapbox.com',
//   'https://api.tiles.mapbox.com', 
//   'https://*.tiles.mapbox.com',
//   'https://events.mapbox.com',
//   'https://mapbox.com' 
// ];
// const fontSrcUrls = [];
// const imgSrcUrls = [
//   `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`,
//   'https://images.unsplash.com',
//   'https://*.mapbox.com'
// ];

// app.use(helmet.contentSecurityPolicy({
//   directives: {
//     defaultSrc: [],
//     connectSrc: ["'self'", ...connectSrcUrls],
//     scriptSrc: ["'unsafe-inline'", "'self'", "'unsafe-eval'", ...scriptSrcUrls],
//     styleSrc: ["'self'", "'unsafe-inline'", ...styleSrcUrls],
//     workerSrc: ["'self'", "blob:"],
//     childSrc: ["blob:"],
//     objectSrc: [],
//     frameAncestors: ["'self'"],
//     imgSrc: ["'self'", 'blob:', 'data', ...imgSrcUrls],
//     fontSrc: ["'self'", ...fontSrcUrls]
//   }
// }));

passport.use(new LocalStrategy(User.authenticate())); 
//セッションの中にユーザーの情報を詰め込む方法としてserializeUser()を使うと宣言
passport.serializeUser(User.serializeUser());
// Keep the existing username stored by Passport, and load only the ID for authorization.
passport.deserializeUser(async (username, done) => {
  try {
    const user = await User.findOne({ username }).select('_id').lean();
    done(null, user || false);
  } catch (error) {
    done(error);
  }
});

app.use((req, res, next) => {
  res.locals.currentUser = req.user ? { _id: String(req.user._id) } : null;
  res.locals.success = req.flash('success');
  res.locals.error = req.flash('error');
  next();
})

app.get('/', (req, res) => {
  res.render('home');
});

app.use('/spots', spotRoutes);
app.use('/', userRoutes);
app.use('/spots/:id/reviews', reviewRoutes);




app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.status === 400) return res.status(400).send('入力を確認してください。');
  if (error.status === 413) return res.status(413).send('入力が大きすぎます。');
  console.error('リクエスト処理でエラーが発生しました');
  res.status(500).send('処理を完了できませんでした。');
});

const port = process.env.PORT || 3000;
async function start() {
  await mongoose.connect(dbUrl);
  await User.init();
  app.listen(port, () => console.log(`ポート${port}でリクエスト待受中`));
}
start().catch(() => {
  console.error('データベースの接続またはユーザー索引の準備に失敗しました');
  process.exit(1);
});
