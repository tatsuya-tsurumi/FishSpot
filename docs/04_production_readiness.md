# FishSpot 本番環境構成・デプロイ準備調査

調査日 2026-12-29。基準は `develop` の `88afc57bc3a436631c294c78674fa0b1e5b01beb`。本番環境は未構築。コード、ロックファイル、既存の運用記録と各社の公式資料を照合した。DB接続、Linux上での起動、本番設定、APIキーの操作、デプロイは今回未実施。

**判定**。Webサービスとして配置できる構成は揃っている。一般公開の前に、本番専用のDB・画像権限とHTTPS上の動作を確認し、公式写真の初期登録経路と隔離復元手順を検証する必要がある。

## 1. 現在のシステム構成

| 項目 | 確認結果 |
| --- | --- |
| Node.js | 調査端末は22.13.1。Geolonia 3.2.0が22以上、Mongoose 9.13.6と直接依存のMongoDBドライバー7.9.1が20.19以上を要求。リポジトリに `engines`、`.nvmrc`、RenderのNode固定設定は未整備。 |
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
3. 第3節の本番設定をRenderのEnvironmentに登録し、Atlasのアクセス範囲を確認する。現行に専用のヘルスチェックルートはない。初期確認では起動ログと既存トップルートを使用し、トップはDBを読むため監視頻度も決める。 [Renderのヘルスチェック](https://render.com/docs/health-checks)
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
| 公開前必須 | 本番Atlas接続とRenderの秘密値の設定、画像の本番実機確認、公式写真を本番に安全に投入する実行経路、隔離復元と退会再適用の通し確認。 |
| 公開前必須 | 実環境のNode起動、HTTPS・プロキシ・Cookie・認証・CSRF・ヘッダー、画像と外部配信、ログの範囲を確認。運営者情報・連絡先・規約の正式項目と、共通画像・地図記号を含む残りの利用条件を確定する。 |
| 運営者の設定・判断 | Renderのアカウント・プラン・課金手段・GitHub連携と公開ブランチ、Atlasの地域・DB名・接続元許可、本番Cloudinaryのフォルダとキー、バックアップ保管先と取扱担当者。実際の契約、ログの保持、データ保存先もダッシュボードで確認する。 |
| 推奨 | 初回は自動デプロイをオフ、単一インスタンスを維持。請求・容量・ログを定期確認し、安全なデプロイ時の書き込み停止とロールバックを練習する。非商用βの範囲変更やメール導入は別工程で扱う。 |

今回作成したのは本資料のみ。既存の `fishspot_design_handoff/`、コード、DB、外部サービスの状態は変更していない。
