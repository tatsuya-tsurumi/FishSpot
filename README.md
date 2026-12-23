# FishSpot

**釣りに行く前に、FishSpot。**

釣り場を地図で探し、釣行前に必要な情報を確認し、利用者同士で釣り場情報を共有するWebサービスです。釣り初心者から経験者までを対象に、日本全国に対応する無料β版を準備しています。

## 現在の実装

Node.js・Express・EJSによる既存アプリに、トップ・一覧・地図・詳細、ユーザー登録とログイン、写真付きの釣り場投稿、レビューの実装があります。ローカルの起動・閲覧・基本認証は確認済みです。投稿・画像操作などの確認状況は開発計画に記載しています。従来のREADMEにはHerokuの記載があり、β版ではRenderを使用する方針です。

Phase 2-7では共通UI、PC・スマートフォン向けレイアウト、画像プレビューを実装しました。正式ロゴと共通画像は `public/images/` に配置し、トップ・認証・代替用の画像を釣り場の投稿データと分けています。

トップ・地図一覧・詳細の地図はLeafletと地理院タイル（標準地図）を使用します。登録・編集ではGeoloniaの住所検索と、地図上でのピン指定を利用できます。

## 開発ドキュメント

- [要件定義](docs/01_requirements.md)
- [詳細設計](docs/02_design.md)
- [開発計画](docs/03_development_plan.md)
- [運用方針](docs/04_operations.md)

## 既存アプリをローカルで起動する

ユーザー環境で Node.js v22.13.1、npm 10.9.2、Docker Engine 29.7.2、`npm ci`、開発用 `.env`、`npm start`、[localhost:3000](http://localhost:3000) の表示を確認済みです。開発ブランチは `develop` です。

1. Node.js LTSとnpmを確認する。Node.js 22系LTSとnpm 10を使う。Express 5.3.0とMongoDBドライバー7系、Mongoose 9系、Sharpをこの環境で確認している。npm 9以降で使われるロックファイル形式3を採用している。
2. ローカルでMongoDBを起動する。Dockerを使う場合はDocker Desktopを起動して `docker info` を確認し、次の例で開発用コンテナを作る。ホスト側のポートはループバックに限定する。作成済みなら `docker start fishspot-mongodb` を使う。ローカルのMongoDB 8.0はDocker内のLinuxカーネルとの互換性問題で起動できなかったため、7.0で `{ ok: 1 }` を確認した。旧8.0のボリュームは保持している。ローカル専用の回避策とする。 [MongoDB SERVER-121912](https://jira.mongodb.org/browse/SERVER-121912)

   ```sh
   docker run -d --name fishspot-mongodb \
     -p 127.0.0.1:27017:27017 \
     -v fishspot-mongodb7-data:/data/db mongo:7.0
   ```

3. リポジトリ直下の `.env` に必要な項目を設定する。値には開発用の設定を使い、`.env` はGitに含めない。

   | 環境変数 | 既存コードでの用途 |
   | --- | --- |
   | `DB_URL` | MongoDBとセッションストア。ローカルでは `mongodb://127.0.0.1:27017/fish-spot` を指定できる。開発時の既定は `mongodb://127.0.0.1:27017/fish-spot`。本番では必須。 |
   | `SECRET` | セッション用の秘密値。必須。開発と本番で別の十分に長いランダムな値を設定する。固定の既定値はない。 |
   | `CLOUDINARY_CLOUD_NAME`、`CLOUDINARY_KEY`、`CLOUDINARY_SECRET` | 画像関連の動作確認に必要なCloudinaryの開発用設定。 |
   | `CLOUDINARY_ASSET_FOLDER` | Dynamic foldersの画像保存先。開発では `fishspot-dev` を使用。本番では画像を受け付けるために開発とは別の保存先を明示設定する。 |
   | `PORT`、`NODE_ENV` | 任意。ポートの既定値は3000。ローカルでは `NODE_ENV=development` を指定できる。 |

4. リポジトリ直下で以下を実行し、MongoDBの接続成功ログを確認してから [localhost:3000](http://localhost:3000) を開く。

   ```sh
   npm ci
   npm start
   ```

コード更新後に新しいページだけが404になる場合、`lsof -nP -iTCP:3000 -sTCP:LISTEN` で実際に応答しているプロセスを確認します。前のNodeプロセスが動いたままだと、新しいフッターが表示されても古いルート定義で応答することがあります。対象の開発サーバーを停止し、更新済みのリポジトリ直下で `npm start` を実行して「リクエスト待受中」を確認してください。

空の開発DBから起動できます。**`node seeds/index.js` は接続先DBのスポットを全削除するため、起動確認には使用しません。**

[Node.jsのリリース一覧](https://nodejs.org/en/about/previous-releases) · [npmロックファイル仕様](https://docs.npmjs.com/files/package-lock.json/) · [MongoDBのDocker手順](https://www.mongodb.com/docs/v7.0/tutorial/install-mongodb-community-with-docker/)

## ブラウザーによる総合テスト

ローカルMongoDB（`127.0.0.1:27017`）とインストール済みのPlaywright Chromiumを使います。開発サーバーの起動は不要です。テストはポート `31441` でアプリを起動し、実行ごとに専用のDBを作成して終了時に片付けます。地理院タイルはテスト用に置き換えますが、BootstrapとLeafletは通常どおりCDNから読み込みます。

```sh
npx playwright test
npx playwright show-report
```

## 開発の背景

Web Developer Bootcamp 2023で学習した内容を基に、機能追加と画面改善を行ったポートフォリオ用アプリから開発を始めました。
