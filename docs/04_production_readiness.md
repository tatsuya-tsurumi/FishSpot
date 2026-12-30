# FishSpot 本番環境構成・デプロイ準備調査

初回調査の基準は `88afc57bc3a436631c294c78674fa0b1e5b01beb`。現在の本番デプロイは `2fb9858bbc6fb5a8faf37349ac2b8caa241a042f`（ユーザー報告）。 [本番切り替え実績](04_operations.md#本番切り替え実績)

**判定**。本番の事前照合とユーザーAの再登録・自動ログインは運営者確認済み。初回登録の根本原因は未確定。今回の登録・ヘッダー修正は本番未反映で、後続の書き込み検証は保留する。

## 1. 現在のシステム構成

| 項目 | 確認結果 |
| --- | --- |
| Node.js | 調査端末は22.13.1。Geolonia 3.2.0が22以上、Mongoose 9.13.6と直接依存のMongoDBドライバー7.9.1が20.19以上を要求。`.node-version` を22.24.0に設定した。Renderで明示した `NODE_VERSION` が優先する。 |
| 依存関係 | `package.json` と lock v3 をGit管理。Express 5、EJS、Bootstrap、Passport、Mongoose。ブラウザー検証用Playwrightは開発依存。 |
| 起動 | `npm start` → `node app.js`。MongoDBに接続し、User・Spot・AccountDeletion・Reportの索引を準備してから待ち受ける。起動エラーは汎用メッセージを出して終了する。 |
| ポート・静的配信 | `PORT` を受け取り、未指定なら3000。ホストは固定していない。静的ファイルは `public/`、EJSは `views/`、MapLibreのCSS・スクリプト・ワーカーはインストール済みパッケージから配信。Bootstrapは固定版のCDNとSRIを使用。 |
| セッション | `connect-mongo` 6.0.0が同じ `DB_URL` の `sessions` に暗号化して保存する。PassportはユーザーIDと認証世代を照合する。 |
| 画像 | Multerでメモリ受信し、Sharpで検証・縮小・WebP変換・メタデータ除去後にCloudinaryへ送る。DBは配信URL・public ID・公式写真の帰属情報を保持。 |
| ファイル・ビルド | トランスパイルやアセットビルドは不要。実行時は同梱ファイルと `node_modules` を使用。アップロード画像の永続化にローカルディスクを使わない。初期登録用の実写WebPはリポジトリ外の運営素材で、起動時には参照しない。 |

根拠 [package.json](../package.json)・[package-lock.json](../package-lock.json)・[app.js](../app.js)・[セッションストア](../session-store.js)・[画像処理](../spot-images.js)

## 2. 本番環境の推奨構成

- GitHub → RenderのネイティブNode Web Service。限定βでは無料枠を候補とし、コールドスタート、再起動、稼働時間・転送制限を公開判断に含める。継続稼働が必要なら、ユーザー承認のうえで有料の単一インスタンスを検討する。Renderは無料インスタンスを本番用途に推奨していない。 [Render Free](https://render.com/docs/free)・[Web Services](https://render.com/docs/web-services)
- アプリは単一プロセス・単一稼働系で運用する。書き込みと退会の排他、レート制限、天気キャッシュ、アップロードの同時処理制御はプロセス内にある。複数インスタンスやデプロイ中の旧・新版並行稼働では、同じ保証を得られない。初期投入・復元・更新は書き込みを止められる手順にし、公開後の切り替え方法も事前確認する。 [書き込み制御](../write-gate.js)・[Render Deploys](https://render.com/docs/deploys)
- 本番専用Atlasプロジェクト・DBユーザー・明示的なDB名を使用。CloudinaryはFreeの共用Product Environment内で、本番専用キーと `fishspot-production` フォルダを使用する。開発とのフォルダ権限分離はPhase 4-5-2で検証済み。セッション署名・暗号化用の秘密も開発環境と分ける。
- 地図はMapLibre＋地理院地図Vector。住所検索はGeolonia、天気は非商用β版の間Open-Meteo。メール認証・パスワード再設定は現行版に含まれていない。

## 3. 必要な環境変数一覧

現在の `.env` は変数名だけを確認した。`DB_URL`、`SECRET`、Cloudinaryの接続用3項目が定義されている。`.env` はGit対象外で、値は本資料に転記しない。本番起動時は `dotenv` を読み込まないため、ホスティング側で設定する。

| 変数 | 分類 | 用途と設定方針 |
| --- | --- | --- |
| `NODE_ENV` | 本番必須 | `production`。RenderのNodeランタイムで自動設定される。Secure Cookie、HSTS等を有効にする。 |
| `SECRET` | 起動必須・秘密 | セッション署名とDB内セッションの暗号化。十分にランダムな本番専用値を設定し、再デプロイ間で維持する。変更時は既存セッションの無効化を計画する。 |
| `DB_URL` | 本番起動必須・外部・秘密 | Atlasの接続URIと明示した本番DB名。開発の通常起動にはローカルの既定値がある。CLIは接続先の明示が必要。 |
| `CLOUDINARY_CLOUD_NAME` | 画像機能必須・外部 | 本番の対象Product Environment。 |
| `CLOUDINARY_KEY`, `CLOUDINARY_SECRET` | 画像機能必須・外部・秘密 | 本番限定のサーバー側キー。起動時の必須チェック対象には入っていないため、サービスが起動しても画像機能を別途確認する。 |
| `CLOUDINARY_ASSET_FOLDER` | 本番画像アップロード必須 | 本番では `fishspot-production` を設定。未設定または `fishspot-production` と完全一致しない場合、本番のアップロードと削除は拒否される。開発アップロード先は `fishspot-dev` 固定。 |
| `PORT` | 任意・基盤 | Renderの供給値を使用。手動上書きは通常不要。 |
| `RENDER` | 本番基盤・自動 | Renderは文字列 `true` を供給。本番かつこの値のとき `trust proxy=1`。別基盤で同じ値を指定する前にプロキシ構成を確認する。 |
| `NODE_VERSION`, `SKIP_INSTALL_DEPS` | Renderビルド設定 | 前者で検証済みの22系パッチを固定。後者は明示した `npm ci` だけで依存導入する構成を採る場合に `true`。 |
| `PREVIEW_AUTH_ENABLED` | 本番必須 | 検証中は厳密に `true`。一般公開の承認後のみ `false`。未設定・不正値は一般ルートをHTTP 401で遮断し、ヘルスチェックも503。 |
| `PREVIEW_AUTH_USERNAME` | 本番プレビューの秘密設定 | 有効時必須。英数字、`_`、`.`、`@`、`-` の1〜64文字。 |
| `PREVIEW_AUTH_PASSWORD` | 本番プレビューの秘密設定 | 有効時必須。空白を除く印字可能ASCIIの16〜128文字。十分にランダムな検証専用値をEnvironmentで登録。 |
| `FISHSPOT_REPORTS_DB` | 運用CLI専用 | 通報をCLIで更新するときに対象DB名と照合する。 |
| `FISHSPOT_ISOLATED_RESTORE` | 隔離復元CLI専用 | 退会記録の再適用時のみ `1`。隔離を技術的に保証する設定ではないため接続先とキーを別途照合する。 |
| `CI` | 開発・CI専用 | Playwrightの設定。Webサービスでは不要。 |

Mapbox・Google地図・Open-Meteo・Geolonia・メール送信のAPIキーを読む現行設定は確認されなかった。Open-MeteoとGeoloniaはキーなしで現行の外部配信先を使用する。 [Renderの環境変数](https://render.com/docs/environment-variables)・[機密設定](https://render.com/docs/configure-environment-variables)

## 4. 外部サービスの設定事項

### MongoDB Atlas

- FreeのMongoDB 8.0は採用中のドライバーの互換範囲。Atlas実接続、索引作成、セッションTTLと暗号化、読書きは公開前確認。Mongooseとconnect-mongoは別に接続を作るため、両方の接続・権限と再接続を確認する。 [ドライバー互換性](https://www.mongodb.com/docs/drivers/compatibility/)・[Atlas Freeの制限](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/)
- 運営者は本番DBに限定した権限を持つユーザーを作成し、起動時の索引作成に必要な権限も検証する。ネットワーク許可はRenderのサービス画面で確認した送信元CIDRと管理端末の必要な範囲に絞る。初期登録・復元権限は日常Webプロセスから分離できるか確認する。 [Atlas接続の前提](https://www.mongodb.com/docs/atlas/troubleshoot-connection/)・[Renderの送信元IP](https://render.com/docs/outbound-ip-addresses)

### Cloudinary

- Upload APIは署名付きストリームを使い、フォルダとpublic IDを指定して同名上書きを避ける。削除は保存済みpublic IDによる `destroy` とキャッシュ無効化を使用する。アプリは削除前に現在の環境のpublic IDを検証し、Cloudinary側でもフォルダロールで制限する。2026-12-29に、使い捨て素材で両キーの自フォルダ操作と相手フォルダのHTTP 403を確認済み。 [相互検証の記録](04_operations.md#phase-4-5-2-開発本番キーの相互検証)
- 既存のCloudinary HTTPS配信URLは表示可能な形式。ただし、公開URLが見えることと、当該キーで資産の削除・復元ができることは別。本番DBへ開発URLや旧public IDを流用せず、登録先に合わせて両方を保存する。Master AdminキーはWebサービスに設定しない。 [実装](../cloudinary/index.js)・[権限](https://cloudinary.com/documentation/permissions_overview)・[既存の権限検証手順](04_operations.md)
- 画像バックアップは第8節の独立したコピーを基本とする。Cloudinaryの自動バックアップを使う場合は有効範囲、保持・削除・復元とストレージクレジットを事前確認する。 [Cloudinaryのバックアップ](https://cloudinary.com/documentation/backups_and_version_management)

### 地図・天気・メール

- **Mapbox**。Phase 3-4までの設定から移行済み。現在のデプロイでは本番トークン、ブラウザー向けスコープ、URL制限、利用量監視、停止設定はいずれも対象外。旧アカウントやトークンの現状は未確認。共有トークンの削除は他サービスへの影響を確認してから別途判断する。現行地図は地理院地図Vectorのタイル・字形・スプライトを参照し、現行の出典リンクと配色表示を確認する。 [地図設定](../public/maps/fishspot-style.json)・[提供実験](https://maps.gsi.go.jp/development/vt_expt.html)
- **Open-Meteo**。サーバー側で取得。非商用期間の無料利用に関する提供元回答は[既存運用記録](04_operations.md)に記載。商用機能の導入前に契約条件・費用を再確認する。データのCC BY 4.0とホストAPIの利用条件を区別し、出典を維持する。 [利用条件](https://open-meteo.com/en/terms)・[料金](https://open-meteo.com/en/pricing)
- **メール**。今回の環境設定・費用の対象外。導入するときは送信元と事業者を決め、Gmail API案ではOAuth審査・ドメイン、アカウント単位の送信枠、既存サービスとの枠共有を確認する。 [Gmail APIクォータ](https://developers.google.com/workspace/gmail/api/guides/quotas)・[Sensitive scopeの審査](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)

## 5. セキュリティ上の対応事項

| 項目 | 現行と公開前の確認 |
| --- | --- |
| HTTPS・プロキシ | RenderでTLSを終端する構成。公開URLでHTTPSへの遷移、HSTS（本番1年）、`trust proxy=1` の実際の経路、`req.secure` とIPベースの制限が意図どおりになることを確認。 |
| Cookie・セッション | 本番Secure、HttpOnly、SameSite=Lax、ローリング7日。再起動後のセッション維持、ログアウト・認証情報変更・退会後の失効、`sessions` のTTLを確認する。 |
| CSRF・認可・入力 | セッションに基づくCSRF保護、マルチパートのトークン検証、Passportの認証、投稿所有者・公式投稿の保護、JoiとMongooseの検証。公開URLで主要操作を再確認する。 |
| アップロード | 最大3枚、1枚5 MiB、静止JPEG/PNG、最大1,300万画素。長辺1600pxのWebPに変換。受信・変換を直列化する。低メモリの実機で制限内の画像処理と失敗時の復帰を確認。 |
| ヘッダー・エラー | HelmetのCSP、COOP/CORP、nosniff、フレーム制限、Permissions-Policy。動的応答は `private, no-store`。入力／404／500は汎用エラー画面。静的資産、地図ワーカー、Cloudinary表示と各ヘッダーを確認する。 |
| ログ・運営権限 | 調査した起動・共通エラー経路は秘密値を出さず、照合が必要な画像処理ではIDを記録。Render側のログ閲覧権限、保持、アクセスログの実際の内容を確認する。通報対応・退会の再処理は運営者のCLIで実施し、一般向け管理画面はない。 |

既存のPhase 4-3-10では両 `npm audit` が検出0件、隔離環境のZAPパッシブは高0・中0・低1・情報4。低はMapLibreの計算定数と評価済み。今回の監査再実行や公開URLでの検証結果ではない。Node.js 22下のconnect-flashのDEP0044は既存の運用判断を引き継ぐ。 [監査記録](03_development_plan.md#phase-4-3-10-総合テスト)・[セキュリティ運用](04_operations.md)

## 6. デプロイ手順案

1. 運営者がGitHub連携をFishSpotリポジトリに限定して許可する。初回の検証は承認済みSHAの `develop` を手動指定し、自動デプロイはオフとする。継続公開用の対象ブランチ（保護した `main` を候補）と承認フローは別途決定する。この調査でマージやブランチ設定は行わない。公開前の外部アクセス制限手段を先に決める。アクセス制限を確保できない場合、公開URLでの検証に本番の個人情報を載せない。
2. RenderでNode Web Service、ルートをリポジトリ直下、ビルドを `npm ci --omit=dev`、起動を `npm start`、インスタンスを1とする。Node 22のサポート中のパッチを明示し、LinuxでSharp・MapLibre・DB接続を確認する。Renderの既定のNodeはサービス作成時期で変わるため、既定値に依存しない。 [Nodeの指定](https://render.com/docs/node-version)
3. 第3節の本番設定をRenderのEnvironmentに登録し、Atlasのアクセス範囲を確認する。Basic認証を有効にするリリースでは、専用の `/healthz` に切り替える。 [Renderのヘルスチェック](https://render.com/docs/health-checks)
4. 対象SHA、起動・索引ログ、HTTPS、ログイン、画像、地図、天気、通報と削除を確認する。費用を伴う変更や自動デプロイは、承認済みブランチ・ロールバック・書き込み停止手順を固めてから有効化する。
5. 障害時はDeploy Eventsとログで対象SHA、設定不足、Atlas接続・索引、Cloudinaryエラーを切り分ける。Renderのロールバックは以前のアプリ成果物を再配信する機能で、DBと画像は戻らない。旧SHAとのデータ互換性を確認する。例えば運営者撮影の写真は外部出典のない現行形式に対応した版を使用する。利用可能な旧成果物と現在の環境設定を確認し、必要なら承認済みSHAを再デプロイする。 [Renderのロールバック](https://render.com/docs/rollbacks)

## 7. 初期データ登録手順案

1. 本番用の運営環境で明示した接続先とDB名を照合する。既存の開発用 `.env` が混ざらない環境から `node scripts/import-initial-spots.js --dry-run` を実施する。初回の空DBなら公式25件の新規予定、エラー0件を確認し、承認後に `node scripts/import-initial-spots.js --apply <本番DB名>`。再度dry-runで変更なし25件を照合する。登録用JSONは画像が空のため、この時点で写真は投入されない。
2. 本番に公式写真を投入する前に、下記の専用手順を承認し、実行経路を隔離環境で検証する。現行の公式写真CLIのDB付きモードはローカルMongoDBかつ非productionに限定されている。開発ガード・接続設定を変更せずに運用する。
3. 起動時に登録処理を実行しない。旧 `seeds/index.js` は全スポットを削除するため、本番では実行しない。開発DBのユーザー・セッション・投稿は移行しない。

### 本番公式写真20枚の投入手順案

この手順は設計段階。本番用の実行手段と本番投入は未実施。現行CLIで今回実行できるのは、素材だけを検証する次のコマンド。

```sh
node scripts/import-official-photos.js --dry-run /absolute/path/to/photo-materials --files-only
```

1. **素材を確定**。承認済み20件・除外1件・エラー0件を確認。ファイルのSHA-256、WebP寸法、クレジットを照合する。本牧のぼかし済み画像、八太郎の運営者撮影画像が最新版であることも確認する。
2. **対象を固定**。作業用の隔離実行環境に本番用DB資格情報と本番専用Cloudinaryキーを個別に設定。明示されたAtlasクラスタ・接続実績・DB名 `fishspot-production`、`NODE_ENV=production`、`CLOUDINARY_ASSET_FOLDER=fishspot-production` を照合する。開発用 `.env` の自動読込みや開発キーへのフォールバックを排除する。公開前または書き込み停止時間に、公式25件の登録済み・`externalId` の一意性・画像枠を読取り専用で確認する。対象・登録予定・一致スキップ・競合を全件出し、競合があれば書込み前に停止する。
3. **1件ずつ処理**。承認済み `externalId`、期待するSHA-256、予定public ID、結果を保護した作業台帳に記録する。公式写真が同じハッシュ・メタデータで紐付き、Cloudinaryの保管先と配信実体も一致すればスキップする。別の公式写真や不明な既存資産があれば上書きしない。新規画像は本番フォルダに署名付きで登録し、`overwrite: false`、返却された `asset_folder` とpublic ID、WebP実体を照合する。URLとpublic IDは本番アップロードの応答を使う。DB書込みは公式ID・取込前の状態・画像枠を条件に追加し、他の画像と一般投稿を更新しない。
4. **失敗時は先に照合**。資産だけ作成され、DBで書込み拒否と未参照が確定した場合に限り、当該処理で作った本番画像を削除する。通信切断等で結果が不明なら自動再試行・削除を避け、台帳のIDでDBの全参照とCloudinaryの保管先・配信データを照合。DBに揃っていれば完了、画像のみ残っていれば内容を確認して再利用または削除、画像もなければ再登録する。既存資産や他のIDに差異があれば停止。照合のdry-runが通った時点から再開する。
5. **完了判定**。公式25件、実写20件（現地9・周辺11）、共通画像5件。画像種別・帰属情報・撮影時期をDBとマニフェストで照合し、実写のURLが本番資産を指し、対応する本番フォルダの資産が配信されることを確認する。予定外の新規資産・開発への参照がないことを確認し、再実行計画が登録0件になることを記録する。

参照 [初期登録CLI](../scripts/import-initial-spots.js)・[公式写真CLI](../scripts/import-official-photos.js)・[写真マニフェスト](../data/photo_manifest.json)

## 8. バックアップ・復元手順案

- 公開前に隔離先で一度通し検証する。通常は週1回・4週間保持を目安に、書き込みを止めて対象アプリDBを `mongodump`、同時点の本番画像とDBとの対応表を取得。DB名、日付、SHA、画像バージョン・public ID・ハッシュを記録し、暗号化とアクセス制限を適用する。Freeでは `--oplog` を使わない。URIの秘密をコマンド履歴やログに残さない。 [Atlasバックアップ](https://www.mongodb.com/docs/atlas/backup-restore-cluster/)・[mongodumpの制限](https://www.mongodb.com/docs/database-tools/mongodump/mongodump-behavior/)
- 通常ダンプから `sessions` と `account_deletions` を除外。退会記録は別の暗号化保管に置き、復元前に最新の記録を確保する。完了記録は35日が基準で、古いバックアップを保持する間は対応する退会記録も残す。
- `mongorestore` は隔離DBを対象とし、現行本番へ直に上書きしない。復元用画像環境は本番画像を操作できない資格情報で隔離する。最新の退会記録を取り込み、[退会再適用手順](04_operations.md#退会処理とバックアップ復元)で対象データを除去してから、参照が残る画像だけを復元する。画像の再登録でURL／public IDが変わった場合は両方の対応を更新する。退会・通報の状態、旧セッションの無効、DBと画像の整合、HTTPS上の起動を確認して切り替える。
- Atlas Freeの任意バックアップ機能には有料の案内がある。無料運用では手動取得を前提とする。Cloudinary側の世代管理だけでアプリDBとの整合や退会後の非公開を保証できないため、双方を照合する。 [Atlas Freeバックアップ](https://www.mongodb.com/docs/atlas/backup/cloud-backup/free-cluster-backup/)

## 9. 費用・利用制限

| サービス | 無料枠・商用条件 | 超過・監視 |
| --- | --- | --- |
| Render | Freeの稼働枠はワークスペース共有で750時間/月。15分無通信で停止し、次回は起動待ち。Hobbyの転送は5 GB/月、標準パイプラインは500分/月。一般向け必須稼働の保証には使わない。 | 支払手段や契約によって超過課金または停止があり得る。アカウントのBilling、支払手段、サービス級を運営者が確認する。 [無料枠](https://render.com/docs/free)・[転送](https://render.com/docs/outbound-bandwidth)・[ビルド](https://render.com/docs/build-pipeline) |
| Atlas | Freeは0.5 GB、最大100操作/秒、1プロジェクト1基。無料枠の公開資料に一律の非商用限定は確認していない。 | 容量・処理・転送の制約で性能や可用性に影響。有料バックアップ・上位構成は別料金。 [Freeの制限](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/)・[契約条件](https://www.mongodb.com/legal/terms-and-conditions/cloud) |
| Cloudinary | Freeは25 creditsを保存・配信・変換で共有。公式案内では無料枠内で本番利用可能。 | 使用量をConsoleで監視。超過時の制限や通知、現アカウントの契約・支払手段・有料アドオンは要確認。フォルダ分離だけで課金枠は分離されない。 [Freeの仕様](https://cloudinary.com/documentation/developer_onboarding_faq_free_plan)・[料金と使用量](https://cloudinary.com/documentation/billing_and_plans) |
| Mapbox | 現行版では利用なし。 | FishSpot現行版からの呼び出し・従量課金は見込まない。既存アカウント全体の請求は今回未確認。 |
| Open-Meteo | ホスト無料APIは非商用。上限は600回/分、5,000回/時、10,000回/日、300,000回/月。 | アプリ側の上流通信上限は120回/分、1,200回/時、4,000回/日、120,000回/月。プロセス再起動でカウンターが失われるため厳密な累積上限ではない。失敗時表示・429・キャッシュ効率を監視し、商用は別契約。 [料金](https://open-meteo.com/en/pricing)・[現行コード](../spot-weather.js) |
| メール | 現行のサービス費用に含まれない。 | 将来の送信サービス、ドメイン、送信上限、超過条件は未定。 |

## 10. 未対応事項とユーザー確認事項

| 区分 | 項目 |
| --- | --- |
| 公開前必須 | Nodeの更新、承認済み試験のアクセス制限と画像の本番実機確認、公式写真を本番に安全に投入する実行経路、隔離復元と退会再適用の通し確認。 |
| 公開前必須 | 実環境のNode起動、HTTPS・プロキシ・Cookie・認証・CSRF・ヘッダー、画像と外部配信、ログの範囲を確認。運営者情報・連絡先・規約の正式項目と、共通画像・地図記号を含む残りの利用条件を確定する。 |
| 運営者の設定・判断 | Renderのアカウント・プラン・課金手段・GitHub連携と公開ブランチ、Atlasの地域・DB名・接続元許可、本番Cloudinaryのフォルダとキー、バックアップ保管先と取扱担当者。実際の契約、ログの保持、データ保存先もダッシュボードで確認する。 |
| 推奨 | 初回は自動デプロイをオフ、単一インスタンスを維持。請求・容量・ログを定期確認し、安全なデプロイ時の書き込み停止とロールバックを練習する。非商用βの範囲変更やメール導入は別工程で扱う。 |

## 11. 本番環境の機能検証計画

[初回デプロイ実績](04_operations.md#phase-4-5-2-初回デプロイ実績)と[本番切り替え実績](04_operations.md#本番切り替え実績)を参照。Basic認証を有効にしたまま、運営者の操作とCodexの照合を1段階ずつ進める。本番の書き込みは運営者が行ったAの登録・削除・再登録まで。公式25件・公式写真20枚の投入は別工程とする。

### 事前照合結果とユーザーAの登録

- 検証IDは `FS-PROD-TEST-20261230-01`。管理画面で運営者が確認した基準値は、Atlasの `fishspot-production` で `users` 0件、`spots` 0件（公式・利用者投稿とも0件）、テスト識別子の重複なし。Cloudinaryの `fishspot-production` は資産0件。テストユーザーA・B、テスト用メールアドレスとパスワード各2件、JPEG3枚、Chromeプロファイル3つは準備済み。
- 未認証GETは `/healthz` が200、画面・天気API・静的ファイルが401。認証導入前の過去の登録・投稿・削除履歴は未確認で、追加ログ調査は終了した。現存データ0件を今回の基準とする。
- 事前照合は合格。承認範囲はA（`fishspot_test_a`）の登録1件。運営者がA用プロファイルでBasic認証後に `/register` を開き、Aのメールアドレス、15〜128文字の専用パスワードと確認欄を入力し、利用規約・プライバシーポリシーに同意して1回送信する。期待結果は `/spots` への遷移、登録完了メッセージ、Aのログイン状態。
- Atlas Data Explorerの同DBの `users` でフィルター `{ "username": "fishspot_test_a" }` を使う。期待値は一致1件、総数1件、`username` が指定値、`termsVersion` と `privacyVersion` が文字列の `1.0`、`consentedAt` が送信時刻とタイムゾーンをそろえて整合。メールアドレスは運営者が内部照合し、一致の判定だけを共有する。`spots` と本番の画像資産は0件を維持する。
- 本番初回は登録エラー表示後にDBのAを確認した。運営者がAtlasでAを削除して再登録したところ、登録と自動ログインに成功し、初回の事象は再現しなかった。初回は連続クリックの可能性があるが、送信件数・最初の画面文言・削除前のユーザー情報は未取得のため、根本原因は未確定。再登録済みのAは維持する。
- 修正版への再デプロイ後は、Basic認証と `/healthz` を確認し、運営者が承認した未使用のテスト識別子で再検証する。送信中の無効化と文言、Network上のPOSTが1件、成功後の `/` への遷移と自動ログイン、完了メッセージ、Atlasで対象1件と同意情報を確認する。PC・スマートフォンのトップと各ナビゲーションの選択状態をログイン前後に照合する。エラー時は再送前にDBと登録処理ログを照合する。既存のAおよび後続の書き込みは別承認まで保留する。
- 修正版のローカル確認はNode.js 22.24.0でNodeテスト28件、Playwright全11件が成功。隔離DBを使った本番モードのHTTP確認で、正常登録のトップ遷移、重複時の1件維持、保存後のセッション障害で登録済みの案内を確認した。本番への反映と修正版の実環境確認は未実施。

### 事前準備と開始条件

1. 運営者が実施日時と書き込み範囲を承認し、一意の検証ID（例 `prodcheck-YYYYMMDD-HHmm`）を決める。記録には検証ID、段階、操作時刻、期待結果、結果、対象IDを残す。
2. 検証IDで区別できるアカウントA・Bのユーザー名と、運営者が管理するテスト専用メールアドレスを2件用意する。パスワードはアカウントごとに一意とする。ブラウザーはAの操作用、Aの別セッション確認用、Bの操作用の3プロファイルを使う。投稿は検証IDと役割が分かる名前にし、説明に「動作確認用」と記載する。座標順の照合用に入力座標を控える。
3. 個人情報・位置メタデータを含まない自作の小さなPNGまたはJPEGを3枚用意する。簡単な図形など、初回・差し替え・退会用が見分けられる画像を1枚ずつ使う。各画像は5 MiB・1,300万画素以内。検証中に写真の内容や識別子が分からなくなった場合は次へ進まない。
4. 運営者とCodexが読み取りの基準を合わせる。Atlasでは対象プロジェクト `FishSpot-Production`、クラスターとDB `fishspot-production` を照合し、A・Bの識別子とテスト投稿名に該当するレコードが0件であることを確認する。既存の公式・利用者投稿の件数は差分確認の参考として記録する。Cloudinaryでは本番フォルダ `fishspot-production` を開き、操作開始前の確認時刻と件数、検証に紐付く資産がないことを確認する。必要な結果に絞り、全件ダンプは取らない。画像の `public_id` は生成後にDBから取得し、以降は `asset_folder` と併せてそのIDだけを追う。
5. 直前の読み取り確認として、資格情報のないプロファイルで `/healthz` が200、保護画面・読み取りAPI・静的ファイルが401であることを確認する。Basic認証済みの別プロファイルでトップとログイン画面を開く。ユーザー報告済みの範囲はトップ・ログイン・登録画面・ヘルスチェックとBasic認証後のトップ。API・静的ファイルとログイン後の動作は事前確認または実施段階で照合する。

### 段階ごとの操作と照合

運営者がブラウザーで1段階を操作し、Codexはその操作に対応する画面・HTTP結果と、対象IDだけのバックエンド状態を読み取りで照合する。照合が合格してから次へ進む。画面に成功が表示されても、DB・画像を照合できなければ保留とする。

| 段階 | 運営者のブラウザー操作 | Codexの照合・期待結果 |
| --- | --- | --- |
| 1. 登録 | 本番で再登録済みのAを維持する。修正版の再検証には別途承認された未使用のテスト識別子を使い、Bへの実施承認を得てからBを登録する。 | 修正版ではトップへ遷移し、完了メッセージが出てログイン状態となる。ユーザーレコードは各1件。ユーザーID、`termsVersion`・`privacyVersion`・`consentedAt` を照合。公開画面にメールアドレスが出ないことを確認。 |
| 2. セッション | Aで通常ログインとログアウトを確認し、同じプロファイルで認証必須画面を開く。その後Aを2つのプロファイルでログインし、片方のログアウトともう片方の継続を確認。退会時に備え両方をログイン状態にする。 | 通常ログイン・ログアウト後はトップ。ログアウトしたプロファイルはログインへ誘導され、別プロファイルは利用可能。CookieのSecure・HttpOnly・SameSite=Lax、ローリング7日の設定と `sessions` のTTL索引を確認。Cookieやセッションの値は記録しない。 |
| 3. 投稿・編集 | Aで通常削除用のテスト投稿を作成し、初回画像を添付。続けて説明とピンを編集する。 | 一覧・詳細表示、所有者ID、説明、GeoJSON座標の経度・緯度順を照合。DBのURL・`public_id` とCloudinaryの実資産が対応し、`asset_folder` が本番、形式がWebPであることを確認。必要に応じ、当該テスト画像のメタデータを照合する。 |
| 4. 写真差し替え | Aで初回画像を外し、差し替え画像を追加する。 | 画面とDBが新資産を参照し、旧参照は消える。新旧IDごとに本番フォルダを確認し、旧資産が管理側で不在になることを確認。 |
| 5. 所有者制御 | BでAのテスト投稿の詳細を開く。A・Bのテストデータだけを対象に、承認した手段で編集・削除権限を確認する。 | Bは詳細を閲覧でき、所有者用操作は表示されない。サーバー側もBによる所有者操作を拒否し、既存計画の期待値は403。対象投稿・画像の差分がないことを照合する。 |
| 6. 通常削除 | Aでテスト投稿を削除する。 | トップへ遷移し、完了メッセージが出る。削除済みの詳細は404で、投稿・関連レビュー・画像参照・Cloudinary資産が対象IDから消える。退会用データを作る前に照合する。 |
| 7. 退会 | A・Bに退会検証用のテスト投稿を各1件作り、Aには退会用画像を付ける。レビュー削除も確認する場合は双方のテスト投稿に各1件追加してから、Aのみ退会する。 | 作成直後に投稿・画像・必要に応じレビューIDを記録。退会後はAの両セッションと再ログインが無効となり、Aのアカウント、投稿、画像、対象レビューと参照が消える。Bのアカウントと投稿は維持される。退会完了記録は35日保持の仕様に従う。 |
| 8. 後処理 | Aの照合完了後、Bも退会する。 | 全テストIDのユーザー、投稿、レビュー、画像参照・資産の残存を再照合する。退会記録の仕様上の残存と削除漏れを区別し、開始時の件数との差は対象IDで説明する。 |

### 中断と後処理

- 未認証で保護対象が応答した、`/healthz` が503、想定外のHTTPエラー、他のデータへの差分、対象外フォルダへの書き込み、同一IDの複数作成、DBと画像の不整合があれば、その段階で操作を止める。中断時は時刻・段階・対象ID・マスク済みの結果を記録する。失敗した送信を確認なしに再試行しない。
- 正常終了時はアプリの削除・退会を使う。途中失敗時は確定済みのテストIDだけを読み取りで照合し、削除待ちや参照切れを記録する。整合性を確認してから、運営者が対象と方法を別途承認した場合に限り再試行や個別の後処理を行う。一括削除は行わない。資産がストレージ上で不在かどうかと、旧URLがCDNキャッシュから応答するかは分けて記録する。
- 終了時はブラウザープロファイルのテストセッションを破棄し、今回のために用意した一時ファイル・参照権限があれば撤去する。プレビュー認証は有効のまま維持する。

### 認証情報と安全な取扱い

- Basic認証とA・Bのパスワードは運営者がHTTPS上のブラウザーに直接入力する。Codexに必要な初回の確認は、ステータスと期待結果だけを受け取る方法を優先する。
- 承認済みの認証付きHTTP確認を端末から行う場合は、接続先を元のHTTPSのホストに固定し、正規の証明書検証を使う。対話入力、または運営者が用意するGit管理外・権限 `600` の一時設定を利用し、コマンド引数に資格情報の値を渡さない。リダイレクトを自動追跡せず、出力はステータスと必要な判定に絞る。詳細トレース、リクエストヘッダー、レスポンスの全保存は無効とする。 [curl公式マニュアル](https://curl.se/docs/manpage.html)
- AtlasとCloudinaryは、運営者が管理画面から取得した対象IDの確認結果をCodexに渡す方法を優先する。別途承認の上でCodexが直接参照する場合、Atlasは本番DBに限定した `read` 権限と必要な接続元だけを対象とする。Cloudinaryは本番フォルダに限った読み取りを付与・確認できる場合にだけ使用し、保証できない場合は運営者照会を継続する。既存の実行用キーや管理者キー、Renderの `SECRET`、MFAは共有しない。 [AtlasのDBユーザー](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/)・[Cloudinaryのフォルダ権限](https://cloudinary.com/documentation/dam_folders_collections_sharing#folder_permission_levels)
- パスワード、接続URI、Cookie、CSRFトークン、APIキー、セッション本文をチャット・Git・文書・ログに残さない。画面結果を共有する前に、認証情報や対象外の情報を除く。

## 12. 公開前のランタイム・セキュリティ確認

- **Node.js 22.13.1** は初回デプロイで使用した。現在はユーザー報告で **22.24.0** に更新済み。2026-12-29に公式配布一覧で確認した22系の最新は **22.24.0**。同系統のセキュリティリリースで、HTTP/2・TLSなどの修正を含む。各指摘のFishSpotへの実際の到達性は未検証。公開前に最新の22系セキュリティパッチを再確認する。22系はMaintenance LTSで、予定EOLは2027-04-30。 [22.13.1のリリース](https://nodejs.org/en/blog/release/v22.13.1/)・[22.24.0のリリース](https://nodejs.org/en/blog/release/v22.24.0/)・[公式配布一覧](https://nodejs.org/dist/index.json)・[サポート表](https://github.com/nodejs/Release#release-schedule)
- **更新と影響**。今回の切り替えでRenderの `NODE_VERSION`、`npm ci`、起動はユーザー確認済み。同じメジャーでも、SharpのLinuxバイナリ、MongoDBへのTLS接続、Cloudinaryアップロード、Session Store、Geolonia・Open-Meteoへの外部通信を確認する。ローカルまたは隔離環境の既存Node・Playwrightテスト、Renderのビルドログの実バージョン、起動とヘルスチェック、承認後の上表で検証する。DBスキーマ変更は計画していない。問題時は公開を止め、設定を確認したうえで互換な修正済み版・成果物へ切り替える。 [RenderのNode指定](https://render.com/docs/node-version)
- **隔離環境での確認**。Node.js 22.24.0でNodeテストはmacOS・Linux x86_64とも24件成功。Linuxで `npm ci`、MongoDB・Mongoose・connect-mongoの読み込み、SharpによるJPEGからWebPへの変換とEXIF除去を確認した。macOSで隔離MongoDBに接続した本番モードのHTTP確認では、画面・API・静的ファイルの未認証401、Basic認証後の登録・ログアウト・ログイン後の投稿画面への遷移、Secure Cookie、`/healthz` の200／503を確認した。Renderの実際のプロキシ、AtlasへのTLS接続、本番Cloudinaryへの書き込みは未検証。
- **Playwright**。22.24.0で全件初回は7件成功・2件失敗。ログイン後の遷移と投稿・編集・削除は確定コミットでも失敗し、今回の差分の全件再実行では両方成功した。再実行全体は8件成功・1件失敗。検索・ページ切り替えが30秒でタイムアウトし、同じ条件での単独再実行は成功した。各シナリオの成功は確認したが、1回の全件実行での全件成功は未確認。検証条件やタイムアウトは変更していない。
- **最終レビュー**。同じ条件のPlaywright一括実行で9件すべて成功。MongoDBドライバー7.9.1で効果のない `timeoutMS` 指定を `AbortSignal` に変更した。ローカルでDB応答を止めた場合に `/healthz` が1.51秒で本文なし503を返し、変更後のNodeテストは25件すべて成功した。
- **HTTPSと認証**。HTTPS強制、HSTS、Secure Cookie、IPレート制限のプロキシ認識、CSRF、アカウント・所有者チェック、退会後の全セッション失効を確認する。ログイン状態の応答は `private, no-store`。ヘッダー（CSP、COOP/CORP、Permissions-Policy、nosniff）、エラー画面の秘匿、地図・画像のCSPと出典表示も確認する。
- **運用上の公開条件**。接続元・DBロール・Cloudinaryの本番フォルダと権限分離を再確認。失敗時に対象データを回復できる範囲を確認し、ログの保存・閲覧権限と復元手順、課金枠、規約上の公開前確認事項を整える。依存パッケージの既存監査結果はNodeバイナリの更新を代替しない。

今回の準備作業でCodexが変更したのは運用・準備資料のみ。本番データの登録、外部サービス設定の変更、再デプロイ、Gitコミット・pushは未実施。
