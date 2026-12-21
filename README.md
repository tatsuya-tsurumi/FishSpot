# FishSpot

**釣りに行く前に、FishSpot。**

釣り場を地図で探し、釣行前に必要な情報を確認し、利用者同士で釣り場情報を共有するWebサービスです。釣り初心者から経験者までを対象に、日本全国に対応する無料β版を準備しています。

## 現在の実装

Node.js・Express・EJSによる既存アプリに、トップ・一覧・地図・詳細、ユーザー登録とログイン、写真付きの釣り場投稿、レビューの実装があります。動作確認と一般公開に向けた改修はこれから行います。従来のREADMEにはHerokuの記載があり、β版ではRenderを使用する方針です。

![既存のFishSpotホーム画面](docs/screenshot.png)

## 開発ドキュメント

- [要件定義](docs/01_requirements.md)
- [設計方針](docs/02_design.md)
- [開発計画](docs/03_development_plan.md)
- [運用方針](docs/04_operations.md)

## 既存アプリをローカルで起動する

以下は開発者が実行する手順です。Phase 1の環境確認ではインストール・起動とも未実施です。

1. Node.js LTSとnpmを確認する。ロック済みExpress 5.0.1の要件はNode.js 18以上。Node.js 22系LTSとnpm 10での準備を想定する。npm 9以降で使われるロックファイル形式3を採用している。
2. ローカルでMongoDBを起動する。Dockerを使う場合はDocker Desktopを起動して `docker info` を確認し、次の例で開発用コンテナを作る。ホスト側のポートはループバックに限定する。作成済みなら `docker start fishspot-mongo` を使う。

   ```sh
   docker run -d --name fishspot-mongo \
     -p 127.0.0.1:27017:27017 \
     -v fishspot-mongo-data:/data/db mongo:8.0
   ```

3. リポジトリ直下の `.env` に必要な項目を設定する。値には開発用の設定を使い、`.env` はGitに含めない。

   | 環境変数 | 既存コードでの用途 |
   | --- | --- |
   | `DB_URL` | MongoDBとセッションストア。ローカルでは `mongodb://127.0.0.1:27017/fish-spot` を指定できる。未指定時は `mongodb://localhost:27017/fish-spot`。 |
   | `SECRET` | セッション用の秘密値。開発用のランダムな値を設定する。 |
   | `MAPBOX_TOKEN` | 既存の地図表示とジオコーディングに使用。SDKを起動時に初期化し、ブラウザにも渡すため、両方に使える検証専用の公開トークンを設定する。 |
   | `CLOUDINARY_CLOUD_NAME`、`CLOUDINARY_KEY`、`CLOUDINARY_SECRET` | 画像関連の動作確認に必要なCloudinaryの開発用設定。 |
   | `PORT`、`NODE_ENV` | 任意。ポートの既定値は3000。ローカルでは `NODE_ENV=development` を指定できる。 |

4. リポジトリ直下で以下を実行し、MongoDBの接続成功ログを確認してから [localhost:3000](http://localhost:3000) を開く。

   ```sh
   npm ci
   npm start
   ```

空の開発DBから起動できます。**`node seeds/index.js` は接続先DBのスポットを全削除するため、起動確認には使用しません。**

[Node.jsのリリース一覧](https://nodejs.org/en/about/previous-releases) · [npmロックファイル仕様](https://docs.npmjs.com/files/package-lock.json/) · [MongoDBのDocker手順](https://www.mongodb.com/docs/v8.0/tutorial/install-mongodb-community-with-docker/)

## 開発の背景

Web Developer Bootcamp 2023で学習した内容を基に、機能追加と画面改善を行ったポートフォリオ用アプリから開発を始めました。
