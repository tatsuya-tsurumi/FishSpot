# 04 運用方針

## 外部サービスの確認状況

初期費用・月額運用費は原則0円。Renderの提供URLを使い、生成AI APIは使用しない。開発用と本番用の設定を分離する。有料契約はユーザー承認が必要。以下は公式仕様とユーザー報告に基づく。初回デプロイの実績は下記のPhase 4-5-2記録を参照。

- **確認済み（ユーザー報告）**。Mapboxの既存アカウントにログインし、サブスクリプションなし・カード登録済み・地図利用量0回を確認。開発用トークン `fishspot-dev` を作成し、ローカルで地図を表示できた。
- **Cloudinary設定済み（ユーザー報告）**。Product Environment `dhlpu00lv`、Free、0.31 / 25 credits、308.21 MB、既存画像・動画146件、Dynamic folders。フォルダと開発キーはいずれも `fishspot-dev`。ConsoleでグローバルロールMedia Library Userを確認し、既存のMaster Adminキーを設定作業だけに使用して対象フォルダのManagerを付与。Macのzshでセッション保存エラーが出たためBashで再実行し、Admin APIの付与・照合がともに `true`。既存フォルダ・画像・キーは維持する。
- **Cloudinary Phase 2-1確認済み**。開発キーと `fishspot-dev` の使い捨て画像で署名付きアップロード、公開URLからの取得、編集時の差し替え、削除を確認。対象外フォルダの拒否は専用検証先がなく未実施。本番用フォルダ・キー作成と支払手段の確認は公開準備へ。
- **Open-Meteo利用許可確認済み（ユーザー報告）**。提供元から、商用機能を導入するまでは無料APIを利用できる旨の回答を受領した。
- **未確認**。Gmail APIの送信元・審査・本番配信。Sololioの既存メール方式は未確認。

## Phase 4-5-2 初回デプロイ実績

- ユーザー報告。Render Free（Singapore、Node.js 22.13.1）で、コミット `f10506dcf0f589868e28600ec141e4903025901b` を手動デプロイした。Auto-DeployはOff。 [本番URL](https://fishspot-production.onrender.com/)
- AtlasはFree・AWS Tokyo、対象DBは `fishspot-production`。初回はMongoDB接続エラー。Render送信元の `74.220.52.0/24` と `74.220.60.0/24` をAtlas IP Access Listへ登録後、再デプロイに成功した。このリストはAtlasへの到達制御であり、Webサイト訪問者の制限には使えない。今後の送信元はサービス画面で再確認する。 [Render送信元IP](https://render.com/docs/outbound-ip-addresses)
- CloudinaryはFreeの既存Product Environmentを共用し、本番用フォルダは `fishspot-production`。キーの相互拒否は先行検証済み。本番アプリ経由の画像操作は未検証。
- ユーザーのブラウザ確認はトップ、地図、ヘッダー・メニュー、一覧、ログイン画面、登録画面、画面遷移の7項目すべてPASS。登録・投稿等の書き込み、退会、データ整合性は次の承認後に実施する。 [機能検証計画](04_production_readiness.md#11-本番環境の機能検証計画)

## Phase 4-5-2 プレビュー認証とRender切り替え

### 本番切り替え実績

- ユーザー報告。Render Freeで `2fb9858bbc6fb5a8faf37349ac2b8caa241a042f` を手動デプロイした。対象コミット一致、Node.js 22.24.0、`npm ci` 正常終了、ビルド時のnpm監査は検出0件。ビルド・起動成功、MongoDB接続エラーなし、サービス状態はLive。Auto-DeployはOff。
- `PREVIEW_AUTH_ENABLED=true`、Basic認証の資格情報は設定済み、Health Check Pathは `/healthz`。ユーザー確認では未認証の `/`・`/login`・`/register` が401、未認証の `/healthz` が200。Basic認証画面と認証後のトップ表示も期待どおり。
- Render Eventsの表示時刻は初回 `f10506d` が2026年12月29日22:30、Basic認証付きの `2fb9858` が12月30日10:33。表示上の差は12時間3分。タイムゾーンと途中の停止有無は未確認。確認したビルド・起動ログでは、過去の第三者による登録・投稿・削除は判定できなかった。この履歴は未確認として追加ログ調査を終了した。
- 運営者が事前照合でAtlasの `fishspot-production` のユーザー・釣り場と、Cloudinaryの同名フォルダの資産がすべて0件と確認した。ユーザーAの初回登録では画面表示とDB保存が一致しなかった。運営者がAtlasでAを削除して再登録したところ、登録と自動ログインは成功した。初回は連続クリックの可能性があるが、通信記録と削除前の情報がなく、根本原因は未確定。 [事前照合と登録手順](04_production_readiness.md#事前照合結果とユーザーaの登録)

### 登録障害の確認

- 登録処理の障害ログは `registration_failed` とリクエストID、分類済みコードのみ。 `account_save_failed` は保存結果を確認できない段階、`session_setup_failed` は保存確認後に自動ログインまたは完了表示のためのセッション保存が失敗した段階を示す。コードと発生時刻を照合する。個人情報、認証情報、DB例外の原文は記録しない。
- 画面が登録完了を示し自動ログインできなかった場合は通常ログインへ進む。保存結果が不明な場合は再送前に運営者が対象IDの有無を照合する。再デプロイ後はBasic認証を有効にしたまま、承認済みの未使用テスト識別子で登録POSTが1件、トップへ遷移、自動ログイン、完了メッセージ、DBの一致1件を確認する。PC・スマートフォンではトップのナビゲーションに選択状態がないことも照合する。

### 本番機能検証の中間結果

- 運営者が修正版 `25fb98c55e13bf31f36f51044ffb8b17ddb3ed57` を手動デプロイし、起動・Basic認証・ヘルスチェックを確認した。Bの登録POSTは1件で、トップ遷移、自動ログイン、完了メッセージ、登録・同意情報の保存、PC・スマートフォン表示のヘッダー選択状態、ログイン・ログアウトの正常系と異常系を確認した。スマートフォン表示を実機で検証したかは未確認。初回登録エラーの根本原因は未確定。
- Aの投稿1件について詳細・一覧・地図、投稿情報・投稿者ID・座標、Cloudinary本番フォルダの画像1件を運営者が確認した。座標と同意時刻の照合、開発画像への影響なしも運営者報告。Bで詳細を閲覧でき、編集・削除ボタンは表示されなかった。
- 本番の編集GETはBが所有者判定403でフォーム非表示、Aが200で既存情報と画像を表示した（運営者確認）。隔離DBとCloudinary SDKモックではBの更新・削除も所有者判定403で、投稿・レビュー・画像参照に差分がなく画像操作は0回。同じ条件でAの更新・削除は302と期待した変更を確認した。Bによる本番での更新・削除の試験は追加しない。 [認可検証結果](04_production_readiness.md#所有者認可の検証結果)
- 運営者が本番でAの投稿編集と写真差し替えを確認した。投稿ID・投稿者ID・座標を維持し、新画像を本番フォルダに保存、旧画像を削除してDBの参照を更新した。続く通常削除では一覧・地図・詳細に削除が反映され、対象レビューの残存はなく、`users` 2件、`spots` 0件、本番画像0件になった。両操作とも開発環境への影響なし。
- **本番機能検証完了（運営者確認）**。Aの退会・完了表示、アカウント・投稿・Bの関連レビュー・Cloudinary画像の削除、A・Cのセッション失効、退会後のログイン拒否、Bのアカウント・セッション維持、退会記録の35日保持期限を確認した。Bは退会前5項目・退会後13項目すべて合格。プロファイルCの退会直前の `/account` 確認は未記録。最終状態はユーザー・投稿・レビュー・本番画像各0件、退会の完了記録2件・未完了0件。開発環境への影響なし、Basic認証は有効。設計上保持する退会記録やセッションは手動で削除しない。 [本番検証の完了結果](04_production_readiness.md#本番機能検証の完了結果)
- 公開前のUI改善は調査・提案段階。二重操作・二重送信対策を優先し、実装範囲は承認後に決める。 [公開前改善の事前調査](04_prelaunch_ui_review.md)

### 切り替え・解除手順

以下は切り替え時の手順として保持する。

1. Auto-DeployをOffのままにする。Environmentで `NODE_VERSION=22.24.0` を指定（切り替え直前に公式の最新22系を再確認）、`PREVIEW_AUTH_ENABLED=true` と検証専用の `PREVIEW_AUTH_USERNAME`・`PREVIEW_AUTH_PASSWORD` を登録し、**Save only** を選ぶ。Renderの `NODE_VERSION` はリポジトリの `.node-version` より優先する。秘密値はRender Environmentに直接入力する。 [Nodeの指定](https://render.com/docs/node-version)・[環境変数](https://render.com/docs/configure-environment-variables)
2. Settingsの **Health Check Path** を `/` から `/healthz` に変更して、新コードの手動デプロイに合わせる。旧デプロイでは `/healthz` が404、新コードではBasic認証付きの `/` が未認証401になる。設定を個別に先行適用した場合は監視が一時失敗し得るため、移行中は検証を開始せず、設定・デプロイ結果をそろえて確認する。 [Renderのヘルスチェック](https://render.com/docs/health-checks)
3. ビルドログでNodeのバージョンとクリーンインストール、起動ログとヘルスチェックを確認する。アプリの `/healthz` は認証もセッションも不要で、DBのping成功時に本文なし200。pingは1.5秒で中断し、未接続、失敗、プレビュー設定不正時は本文なし503。ヘルスチェックはDB可用性の目安で、画像配信やユーザーログインの実機確認も行う。
4. 元の `onrender.com` URLで、未認証の画面・API・静的ファイルが401、正しいBasic認証後に既存のFishSpotログインが利用できることを確認してから書き込み検証を開始する。アプリはHTTPSと判断したリクエストだけをBasic認証で受け入れる。公開設定は明示的な `false` のみ。FishSpotのログアウトはアカウントのセッションを終了する。Basic認証の未認証状態を確認する場合は、資格情報のない別プロファイルを使う。
5. 一般公開承認後は `PREVIEW_AUTH_ENABLED=false` を明示し、不要になったユーザー名・パスワードを削除する。新設定が有効になった後も `/healthz` とFishSpotのログイン・認可は確認する。切り戻す場合、Basic認証が存在しない旧コミットを同じ公開URLに戻すとゲートが消えるため、公開を止めてから対応する。

## 無料枠・超過時・確認手順

| サービス | 無料利用・カード・商用条件 | 上限、課金防止、利用量の確認 |
| --- | --- | --- |
| **Render** | Hobby + Free Web ServiceでNode.js・HTTPSを利用可。カードなしで利用できる構成を選ぶ。無料枠の資料・規約に一律の非商用限定は確認できないが、公式は趣味・検証用途向けとし、本番用途を推奨していない。 | ワークスペース共有で750稼働時間/月、Hobbyの転送5 GB/月、ビルド500分/月。カードなしでは転送枠超過でサービス停止、ビルド枠超過で新規ビルド停止。支払手段ありでは超過課金の可能性あり。ビルド支出上限は設定可、転送も含む一括停止上限は確認できず。Dashboard → Billing → Monthly Included Usageを確認。15分アイドルで停止し、再開に約1分。永続DB・画像は外部に保持。 [無料枠](https://render.com/docs/free) · [転送量](https://render.com/docs/outbound-bandwidth) · [ビルド上限](https://render.com/docs/build-pipeline) · [利用規約](https://render.com/terms) |
| **MongoDB Atlas** | Free（M0）はカード不要で512 MB・最大100操作/秒。小規模のMongoDB接続・アプリDB・セッションに利用可能。本番候補のFreeはMongoDB 8.0で、ローカルの7.0とは接続互換性を確認する。公式無料枠資料に一律の非商用限定は確認できない。運用構成はFreeの制限に従う。 | 1プロジェクト1 Free。転送は7日間で上下各10 GB、超過時はスロットリング。ストレージ容量は固定。Freeの制限内で運用し、Flex/Dedicatedへの変更や有料バックアップを有効にしない。Atlasの対象クラスターのMetricsおよびBillingを確認。Freeのマネージドバックアップは有料プレビューの案内があり前提にしない。 [無料クラスター](https://www.mongodb.com/docs/atlas/tutorial/deploy-free-tier-cluster/) · [カード不要の案内](https://www.mongodb.com/resources/products/platform/mongodb-atlas-tutorial) · [制限](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) · [追加課金](https://www.mongodb.com/docs/atlas/billing/additional-services/) · [利用規約](https://www.mongodb.com/legal/terms-and-conditions/cloud) |
| **MapLibre GL JS＋地理院地図Vector** | 地図検索・詳細・投稿・編集で共通の `public/maps/fishspot-style.json` を使用する。地図に出典と「配色：FishSpot」を表示する。 | 地理院地図Vectorは提供実験中で、配信URLやデータ構成が変わる可能性がある。公開環境で表示と出典を確認する。 [提供実験](https://maps.gsi.go.jp/development/vt_expt.html) |
| **Cloudinary** | Freeはカード不要、25 credits。保存・変換・配信で共有し、変換と配信は直近30日で計算。自サービスの本番画像にも利用でき、Upload API、CDN、変換を提供。対象アカウントはFree確認済み。支払手段は未確認。 | Freeの基本枠はソフト上限。超過時は通知され、継続すると停止され得る。基本枠を任意値で止める設定は確認できず。Freeに留め、有料アドオンを使わず、運用側で投稿停止できるようにする。Console Dashboard・Billingでプラン、保存・変換・配信使用量を確認。 [Freeの仕様](https://cloudinary.com/documentation/developer_onboarding_faq_free_plan) · [料金と超過](https://cloudinary.com/documentation/billing_and_plans) · [利用規約](https://cloudinary.com/tou) |
| **Open-Meteo** | 無料は非商用、カード・キー不要。天気・気温・降水確率・風向・風速、当日・翌日の予報に対応。データのCC BY 4.0表示と、ホストされたAPIの非商用条件を両方守る。 | 上限600回/分、5,000回/時、10,000回/日、300,000回/月。上限超過や規約違反で制限され得る。無料エンドポイントから有料への自動切替はなく、商用は別途契約・キーが必要。アカウント別の無料利用量画面は確認できず、サーバー側で上流リクエスト数・制限応答・キャッシュ率を集計する。 [利用規約](https://open-meteo.com/en/terms) · [料金と上限](https://open-meteo.com/en/pricing) · [API仕様](https://open-meteo.com/en/docs) |

### ユーザーが確認・設定する項目

1. **Render・Atlas**。FishSpot専用のHobbyワークスペースとFreeのサービス種別を確認し、支払手段を追加せず運用できることを確認する。Atlasも専用プロジェクトのFreeを選び、対象DBに限定したユーザーを作り、Renderのサービス画面でConnect → Outboundの範囲をAtlasのIP Access Listに登録する。 [Renderの送信元IP](https://render.com/docs/outbound-ip-addresses) Freeで接続、容量、サーバー停止時の動作、バックアップ・復元を公開前に確認する。稼働時間や容量を確保できなければ、試験公開の範囲を絞るか公開を延期する。
2. **地図**。Phase 3-4からアプリの実行にMapboxトークンは不要。既存の `.env` とアカウント設定は利用者側で管理する。 [トークン管理](https://docs.mapbox.com/accounts/guides/tokens/)
3. **Cloudinary**。Phase 2の画像改修で開発用権限の実動作を確認する。公開準備で支払手段と専用本番設定を確認する。
4. **Open-Meteo**。広告や有料機能を導入する前に利用条件を再確認し、必要な契約と設定へ切り替える。

## 天気APIの運用

- 1地点の2日間・5項目を1回で取得する。FishSpotの上流制限は固定時間枠で120回/分、1,200回/時、4,000回/日、120,000回/月。日・月の区切りはJST。公開エンドポイントはIP単位で15分60回、上流への同時取得は最大4件とする。 [APIの計数方法](https://open-meteo.com/en/pricing)
- 座標単位で最大500件を1時間メモリキャッシュし、JST日付変更で無効化する。同じ座標への同時取得をまとめる。再起動するとキャッシュと利用量カウンターが消えるため、複数プロセスや頻繁な再起動を含む全体の利用量には別途注意する。
- 上流取得は5秒でタイムアウトし、自動再試行は行わない。失敗時は同じ座標への取得を60秒抑止し、上流429時は新規の上流取得全体を60秒抑止する。詳細画面は表示を続け、天気欄に取得できない旨を表示する。

## Gmail APIによるメール送信

**結論は技術的に利用可能、公開採用は保留。** Sololioで使用中のアドレスを送信元に流用する方針で、Brevoは採用しない。Gmail APIは第一候補。送信元の利用可否、OAuth審査・所有ドメイン要件、Sololioとの送信枠の共有が未解決。いずれかの条件を満たせなければメール認証・再設定の延期を提案し、既存のPassportログインを維持する。

| 項目 | 公式仕様とFishSpotでの扱い |
| --- | --- |
| 送信元・宛先 | 認可したGmail/Workspaceメールボックス、または送信元として設定済みの確認済みエイリアスを使う。そのアドレスが単なる転送先や別サービスの送信元の場合、利用できるとは限らない。Gmailの第三者アドレスのSend asは継続と最新案内にあるが、対象アドレスをAPI送信で使えるかは確認する。一般利用者のアドレスへ1通ずつ送信でき、受信者によるOAuth認可は不要。 [送信API](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send) · [エイリアス設定](https://support.google.com/mail/answer/22370) · [第三者アドレスの最新案内](https://support.google.com/mail/answer/17101213?hl=en-GBRefer) |
| HTTPS・費用 | Render FreeからGmailのHTTPS APIを呼び出せる構成。実送信は未検証。Google Cloudプロジェクトが必要で、採用時はFishSpot専用プロジェクト・OAuthクライアントに分離する。Standard Tierは初期・月額料金0円、カードとCloud Billingの紐付け不要。Scaled Tierに切り替えない。既存Workspace契約の費用は別。 [Googleの料金区分](https://developers.google.com/workspace/guides/quota-pricing) · [Renderの送信制限](https://render.com/docs/outbound-connections) |
| 無料利用上限 | Gmail送信枠は個人Gmailが通常500通/日、Workspaceが通常2,000通/日（試用は500通）。APIにも分単位の上限があり、公式掲載値はプロジェクト120万、ユーザー・プロジェクト6,000 quota units/分、`messages.send` は100 units/回。実アカウント・プロジェクト適用値を確認する。アプリ内の送信上限はメールボックス枠より十分低く設定し、枠超過時は送信を止める。 [個人Gmail](https://support.google.com/mail/answer/22839) · [Workspace](https://knowledge.workspace.google.com/admin/gmail/gmail-sending-limits-in-google-workspace) · [APIクォータ](https://developers.google.com/workspace/gmail/api/guides/quotas) |
| OAuth方式と最小権限 | 運営者がOAuth 2.0認可コードフローで初回のみ同意。Web Server方式で `access_type=offline` を指定し、サーバーにリフレッシュトークンを保管してアクセストークンを自動更新する。権限は送信専用の `https://www.googleapis.com/auth/gmail.send`（Sensitive）のみ。Gmailの読み取りやメール設定変更権限は要求しない。 [Web Server認可](https://developers.google.com/identity/protocols/oauth2/web-server) · [Gmailスコープ](https://developers.google.com/workspace/gmail/api/auth/scopes) |
| TestingとProduction | ExternalのTestingは指定テストユーザーのみ認可でき、`gmail.send` のリフレッシュトークンは7日で失効する。ExternalのIn productionにはこのTesting固有の7日期限がない。パスワード変更、取り消し、6か月未使用などでは失効し得る。通常は自動更新し、`invalid_grant` 発生時だけ運営者に知らせ、再認可まで送信機能を停止する。 [Google Auth Platform](https://support.google.com/cloud/answer/15544987) · [トークン失効条件](https://developers.google.com/identity/protocols/oauth2#expiration) |
| 審査・独自ドメイン | 公開用のExternal OAuthでSensitive scopeを使う場合は原則審査。例外の適否はGoogleに確認する。Personal modeは作成者だけが認可でき、審査とTestingの7日制限はないが、一般向けβの裏側で単一運営者が送信する用途への適用は未確認。認可する運営者とメール受信者は別。審査が必要な場合、Googleは所有確認済みドメイン上の公開ホームページ等を求める。Render提供URLだけで満たせるとは確認できていない。 [Sensitive scope審査](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification) · [例外](https://support.google.com/cloud/answer/13464323) · [ドメインの要件](https://developers.google.com/identity/protocols/oauth2/policies) |

**Sololioへの影響。** 現行の送信方式は未確認。両サービスが同じGmailメールボックスから送る場合、別Cloudプロジェクト・別OAuthクライアントでも、API・SMTP・Webなどでメールボックス単位の送信枠を共有する。使い過ぎやアカウント側の制限はSololioにも及び得るため、完全な無影響は保証できない。設定・既存認証情報は流用・変更せず、メールボックスが共通か、平常・ピークの送信数に余裕があるか、制限時にFishSpotだけを停止できるかを先に確認する。無影響が必須で共通枠を分離できない場合は見送る。 [Gmail APIの送信制限とエラー](https://developers.google.com/workspace/gmail/api/guides/handle-errors#mail-sending-limits)

**採用後の運用案。** 認証・再設定リンクを本人の操作に応じて送信し、宛先・IP・全体の上限と再送間隔を設ける。API応答成功は到達確認と区別する。OAuth client secretとrefresh tokenはRenderのサーバー側の秘密設定に保管し、開発用と分ける。Git、ブラウザ、チャット、ログ、バックアップに含めない。通常運用は送信件数・429・失効・到達性の確認。開発・検証は3〜5人日、Googleの確認・審査や設定待ちは別。 [認証情報の管理](https://developers.google.com/identity/protocols/oauth2/resources/best-practices)

**ユーザー確認事項。** 既存アドレスが個人Gmail、Workspace、確認済みSend as、その他のどれか。Sololioの現在の送信サービスと認証方式、同一メールボックス使用の有無、送信数・上限、送信障害時の許容範囲。値やキーの共有は不要。あわせて運営者だけがOAuth認可する構成での審査・ドメイン条件を確認し、条件が揃ってからユーザーが課金なしの専用プロジェクト・OAuth設定と少数受信者への到達確認を行う。今回は未実施。

## Open-Meteoへの問い合わせ

送信先 **info@open-meteo.com**。ユーザー送信済み。商用機能導入前までの無料API利用を認める回答を受領済み。 [公式利用規約・連絡先](https://open-meteo.com/en/terms)

**Subject: Free API eligibility for FishSpot, a free fishing-spot beta in Japan**

> Hello Open-Meteo team,
>
> I’m an independent developer preparing a free public beta of FishSpot, a web service for finding fishing spots in Japan. The beta will have no advertising, paid features, or revenue. I may monetize the service in the future.
>
> I’d like to show weather conditions, temperature, wind speed and direction, and precipitation probability on fishing-spot detail pages. Forecasts would be fetched server-side, cached for about one hour, and attributed to Open-Meteo. I expect usage to remain within the free API limits.
>
> Would this beta qualify for your free, non-commercial API? If I later introduce advertising or paid features, would it be sufficient to switch to a paid commercial subscription before enabling them?
>
> Thank you for your help.

## Cloudinaryの権限設計

### 提案と確認結果

開発 `fishspot-dev`、本番 `fishspot-production` を別のフォルダとして作成し、それぞれ専用のProduct Environment API Keyを使う。キーのグローバルロールは **Media Library User**。名前で分けるだけなら分類に留まるが、次のフォルダロールを付与すると、対象の管理・更新操作をCloudinary側でも制限できる。公開配信URLの閲覧制限とは別であり、通常の公開画像はURLを知る人が閲覧できる。既存フォルダ・キー・画像は維持する。 [APIキー権限](https://cloudinary.com/documentation/developer_onboarding_faq_find_credentials) · [フォルダロール](https://cloudinary.com/documentation/dam_admin_system_roles_permissions) · [公開配信](https://cloudinary.com/documentation/upload_parameters)

| 操作 | 公式仕様で必要な権限・設計 |
| --- | --- |
| 画像アップロード | 署名付きUpload API。対象フォルダのContributor以上で追加できる。Media Library User単独では対象フォルダへの権限は得られない。 |
| 画像取得 | 公開表示は配信URLを使用。フォルダ内の管理上の閲覧・ダウンロードはViewer以上。Admin APIによる一覧取得を使う場合は、対象フォルダに限定したエンドポイントの動作を実機確認する。 |
| 画像削除 | 個別のUpload API `destroy` を使用。標準フォルダロールではManagerが削除を含む。対象フォルダに限ったManagerをアプリキーの第一候補とする。特定API操作だけに絞るカスタムロールはEnterprise向け。 |
| バックアップ | β版はDBの公開画像リストか対象フォルダのダウンロードから、ローカルに画像と対応表を保存する案。必要なら運営用のフォルダViewerを使う。Cloudinary自動バックアップ自体はFreeでも可能だが保存クレジットを消費し、外部バケットは有料限定。バックアップ設定と世代復元はランタイムキーに求めない。 |

[Upload API](https://cloudinary.com/documentation/image_upload_api_reference) · [削除API](https://cloudinary.com/documentation/delete_assets) · [バックアップ](https://cloudinary.com/documentation/backups_and_version_management)

### 設定手順の記録（開発は完了）

1. Cloudinary Console → Settings → Billingでプランと有料アドオンを確認。対象Product EnvironmentのDashboardで保存量・変換・配信量を確認し、必要に応じてReportsで内訳を見る。DashboardのFolder mode表示かSettings → Product Environments → 対象のEditでFixed/Dynamicを確認する。切替は行わない。 [請求の確認](https://cloudinary.com/documentation/billing_and_plans) · [使用量](https://cloudinary.com/documentation/developer_onboarding_faq_track_credits) · [フォルダモード](https://cloudinary.com/documentation/folder_modes)
2. 対象環境のMedia Library → Foldersでルートに `fishspot-dev` を新規作成。Settings → API Keys → 開発キー `fishspot-dev` のAssign RolesでMedia Library Userを確認する。既存の `FishSpot` フォルダ、画像、他のキーには変更を加えない。 [フォルダと共有](https://cloudinary.com/documentation/dam_folders_collections_sharing)
3. APIキーへのフォルダ割当はConsoleのShare画面ではできない。無料プランもAdmin APIで付与可能。対象環境でフォルダ権限の付与ができる**運営用のProduct Environment認証**を一時使用する。管理用キーを開発・本番の `.env` に入れず、ひとつの作業端末でのみ使用する。Macでは確認済みのBashで実行する `curl`・`jq` の手順。キー識別子は非表示で読み取り、各curlで聞かれる管理用API secretはプロンプトに入力する。値をコマンド文字列、ログ、チャット、履歴に貼らない。

   ```sh
   (
     set +x
     set -eu
     set -o pipefail
     printf 'Cloud name: '
     IFS= read -r cld_cloud </dev/tty
     printf '管理用APIキー識別子: '
     IFS= read -rs cld_admin </dev/tty
     printf '\n開発用APIキー識別子（secretではない）: '
     IFS= read -rs cld_dev </dev/tty
     printf '\n'
     case "$cld_cloud" in ''|*[!a-zA-Z0-9_-]*) exit 1 ;; esac
     test -n "$cld_admin" && test -n "$cld_dev" && test "$cld_admin" != "$cld_dev" || exit 1
     cld_base="https://api.cloudinary.com/v1_1/$cld_cloud"

     # 一意のルートフォルダだけを対象にする。
     cld_folder_id=$(
       curl --fail --silent --show-error --user "$cld_admin" "$cld_base/folders" |
         jq -er '[.folders[] | select(.path == "fishspot-dev") | .external_id]
                 | if length == 1 and (.[0] | type == "string" and length > 0)
                   then .[0] else error("fishspot-dev external_id not found or ambiguous") end'
     )
     cld_folder_url="$cld_base/folder_operations/invite/$cld_folder_id"

     # 既存の許可が表示された場合は確認結果を見てから付与を判断する。
     curl --fail --silent --show-error --user "$cld_admin" "$cld_folder_url" |
       jq '.shared_with[]? | {type, roles: [.roles[]? | {name, inherited}]}'

     printf '対象はルートの fishspot-dev です。Managerを付与する場合は yes: '
     IFS= read -r cld_confirm </dev/tty
     test "$cld_confirm" = yes || exit 0
     jq -n --arg id "$cld_dev" '{
       principal: {id: $id, type: "apiKey"},
       operation: "add",
       roles: ["cld::role::folder::manager"]
     }' |
       curl --fail --silent --show-error --user "$cld_admin" \
         --header 'Content-Type: application/json' --data-binary @- "$cld_folder_url" |
       jq -e '.success == true'

     # 割り当てを照合し、識別子は表示しない。
     curl --fail --silent --show-error --user "$cld_admin" "$cld_folder_url" |
       jq -e --arg id "$cld_dev" '
         any(.shared_with[]?; .type == "apiKey" and .id == $id and
         any(.roles[]?; .id == "cld::role::folder::manager" and .inherited != true))'
   )
   ```

   `external_id` が表示ページにない場合は公式のページング手順で対象を探す。権限エラー・対象不明・想定外の付与があった場合は手順を止めて確認する。設定後はSettings → API Keys → View Accessでも開発キーの対象範囲と余分なグローバル権限がないことを確認する。 [フォルダ割当手順](https://cloudinary.com/documentation/permissions_assign_roles_api#assign_folder_roles_via_the_admin_api) · [Admin API](https://cloudinary.com/documentation/admin_api#folder_operations) · [アクセス確認](https://cloudinary.com/documentation/dam_admin_role_management)
4. **後続の画像検証**。開発キーで `fishspot-dev` に使い捨て画像1枚を署名付きで追加し、公開URL取得・必要な管理取得・個別削除を確認する。権限がない別のテストフォルダでは、使い捨て画像への管理取得・書き込み・削除が拒否されることを確認する。公開URLの閲覧は管理権限のテストに使わない。想定外に操作が通ったら画像投稿を保留し、権限を再調査する。開発の確認後に本番専用キー・フォルダについて同様の分離を確認する。

### 画像の処理と整合性

開発は `fishspot-dev`、本番は別の `CLOUDINARY_ASSET_FOLDER` と専用キーを設定する。認証・所有者・CSRFを確認した後、Sharpで変換したWebPを `asset_folder` 指定、ランダムな `public_id`、`overwrite: false` でアップロードする。保存形式は従来どおり `url` が `secure_url`、`filename` が `public_id`。既存のJPEG/PNGも従来のURLで表示する。 [画像設定](../cloudinary/index.js) · [Cloudinary Upload API](https://cloudinary.com/documentation/image_upload_api_reference)

- 途中でアップロードを失敗したら成功が確認できた新規画像を削除する。DBの入力拒否・一意制約違反・更新競合では、その操作でアップロードした画像のみ削除する。
- 差し替えとスポット削除は、MongoDBが変更を確定してから旧画像を削除する。Cloudinaryの削除失敗では画面に通知し、ログに対象の `public_id` を記録する。DB更新は維持する。
- アップロードやDB書き込みの結果が通信エラー等で不明なときは、ログのスポットIDや `public_id` を手がかりに、まずDBに参照が残っているか確認する。参照されている画像は維持し、参照がなく対象画像が残っていれば管理画面でその1枚の削除を再試行する。CDN上の画像表示だけで削除成否を判断しない。

**Phase 2-4の開発用キーによる実接続結果**。開発用フォルダでは署名付きアップロード、認証付き取得、公開URL取得、削除が成功した。権限を付与していない `fishspot-permission-test` へのアップロードはHTTP 403で拒否された。同フォルダの指定画像だけを対象に、以下の操作も確認した。

| 操作 | HTTP | Cloudinaryのエラー（環境識別子を省略） |
| --- | --- | --- |
| Admin APIでの認証付き情報取得 | 403 | `Request forbidden due to missing permissions (actions=["read"])` |
| Upload APIでの署名付き削除 | 403 | `Request forbidden due to missing permissions (actions=["delete"])` |

開発用キーでのフォルダ権限分離は確認済み。残存検証では公開配信用URLからの取得は行っていない。本番との相互検証結果は下記を参照。 [Dynamic folders](https://cloudinary.com/documentation/folder_modes_in_integrations) · [フォルダの権限](https://cloudinary.com/documentation/dam_admin_system_roles_permissions)

### Phase 4-5-2 開発・本番キーの相互検証

2026-12-29、Freeの共用Product Environmentで、Admin APIから本番キーに `fishspot-production` のManagerを設定し、付与後のロールを取得した。開発キーの `fishspot-dev` のManager割当は更新前後で一致し、各キーに相手フォルダの割当がないことを確認した。

| 操作 | 開発キー | 本番キー |
| --- | --- | --- |
| 自フォルダへの署名付きアップロード | PASS | PASS |
| 自フォルダの検証画像の認証付き情報取得 | PASS | PASS |
| 自フォルダの検証画像の署名付き削除 | PASS | PASS |
| 相手フォルダへの署名付きアップロード | PASS（403） | PASS（403） |
| 相手フォルダの検証画像の認証付き情報取得 | PASS（403） | PASS（403） |
| 相手フォルダの検証画像の署名付き削除 | PASS（403） | PASS（403） |

検証で生成したIDは、削除済み2件とアップロード拒否2件の計4件すべてが管理APIでHTTP 404。検証用の認証情報ファイルを削除済み。既存の画像、DBレコード、開発キーと管理キーの権限は維持した。公開CDNの閲覧権限とは区別する。

### Phase 4-5-2 アプリ側の画像操作

- 開発では `fishspot-dev` 固定。本番では `CLOUDINARY_ASSET_FOLDER=fishspot-production` の完全一致が必要。未設定・別名・サブフォルダでは、画像アップロードと削除はCloudinaryを呼ばずに失敗する。画像操作を伴わないリクエストは、既存の分岐を維持する。
- Dynamic foldersの保管先は `asset_folder`、配信と削除の識別子は `public_id`。アップロード時に同じ環境名を使い、`overwrite: false` を維持する。応答に返るpublic IDと保管先が一致した資産だけを失敗時の自動削除対象にする。応答が不一致の資産は運営者が照合する。
- 通常削除・差し替え・退会・アップロード失敗・DB書き込み拒否・公式写真CLIの後片付けは共通の削除関数を通る。現在の環境直下の `public_id`（英数字・ハイフン・アンダースコアの名前）だけをCloudinaryに渡す。フォルダロールによる実際のアクセス制限も維持する。
- Phase 4-4-7の更新後スナップショットでは、初期公式画像20件すべてが現行の開発用命名規則に一致した。旧シードには `fishSpot/…` 形式が残る。旧形式や環境外の画像は表示URLを変更せず、アプリ経由のCloudinary削除を拒否する。画像差し替え・スポット削除ではDB処理が先に確定し、画像だけ残り得る。退会は削除待ちに留まり得る。旧画像への対応が必要なときは、対象の `public_id`・実際のフォルダ・全参照・環境を個別照合し、承認された対象のみ運用で処理する。旧接頭辞を一括で許可したり、移動・削除したりしない。退会CLIを本番で使う場合も、本番の `NODE_ENV` とフォルダ・DB・キーを一緒に指定する。
- 本番公式写真の登録計画は[本番環境準備資料の第7節](04_production_readiness.md#7-初期データ登録手順案)に記載。開発用CLIの本番接続ガードは維持する。
- 投稿・編集・削除のPlaywrightは、従来のタイル代替に加え、地理院地図の字形・スプライトをテスト用応答に固定した。タイムアウトと画面操作・検証は維持。初回のタイムアウト時は編集ピンの待機が最大約6.6秒で、最後の削除後確認付近で全体の30秒に達した。確定コミット `88afc57` では23.0秒・22.6秒で成功、修正後は24.0秒で成功した。修正後の閲覧と退会も成功。画像付きの投稿・差し替え・削除は別の隔離DBで、画面・DB・Cloudinaryモックの状態を照合した。Cloudinaryの実サービスには接続していない。

### スポットとレビューを削除するとき

スポット削除は、所有者確認後に削除処理中の状態を記録し、関連レビューを削除してからスポットを削除する。途中でDB処理が失敗した場合は、所有者が詳細画面を開き直して削除を再試行する。処理中は編集とレビューの追加を拒否する。Cloudinary画像の削除は、スポット削除が確定してから行う。

レビューだけを削除するときは、本体の削除後にスポットの参照を外す。参照の更新に二度失敗した場合や、レビュー投稿時に関連付けの結果が確認できなかった場合は、運用ログに記録されたスポットIDとレビューIDで個別に照合する。複数コレクションの操作はスタンドアロンMongoDB上で別々に実行する。 [MongoDBのトランザクション条件](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/)

## 認証・セッションの公開前確認

本番は `SECRET` と `DB_URL` を設定する。Renderは `NODE_ENV=production` と `RENDER=true` を提供する。アプリは本番Renderで直前の1ホップを信頼するため、Phase 4で、公開HTTPSからSecure・HttpOnly・SameSite=LaxのCookieが発行されること、プロキシ経由の実クライアントIPで試行制限できること、ログアウト後に古い認証済みセッションのCookieを使っても認証されず、トップページで完了案内が一度だけ表示されることを確認する。アプリまでの経路が複数ある設定では信頼範囲を再確認する。試行回数はプロセス内のため単一インスタンスで運用する。 [Renderの環境変数](https://render.com/docs/environment-variables) · [Expressのプロキシ設定](https://expressjs.com/guide/behind-proxies/)

起動時にユーザーの一意索引を準備する。既存DBを使う場合は、公開前に索引が作成できることを確認する。重複等で準備に失敗した場合は起動を停止するため、データを確認してから再開する。

## アカウント情報変更とセッション失効

変更後は全端末で再ログインする。セッション削除に失敗した場合も、更新済みの認証情報の世代と照合するため、旧セッションは認証・再保存できない。残ったストア文書は既定のTTL（7日）で削除される。編集・再認証エラーの応答や運用ログにパスワードは出さない。書き込み結果が不明な場合は本人に設定の再確認を案内する。

退会と同じwrite gateで排他するため、処理中に別の書き込みがある場合は時間をおいて再試行する。認証情報変更と他の書き込みの排他、および3種類の変更で共有する15分で5回の再確認失敗制限は単一インスタンス運用を前提とする。失敗回数はプロセスのメモリに保持し、再起動でリセットされる。認証情報の世代はDBに保持する。公開時にCookie失効と複数端末の再ログインを確認する。

暫定のメールアドレス変更は確認メールを送信せず、既存のユーザー名で再ログインする。登録済みアドレスも未認証として扱う。メール送信基盤導入時は、新アドレスの所有確認後に変更を確定する方式へ移行する。パスワード再設定・本人確認は、所有を確認済みのアドレスに限定する。

## 退会処理とバックアップ復元

- 本番の操作順・照合項目・停止条件は[本番退会検証手順](04_production_readiness.md#本番退会検証手順)を参照。ブラウザーで再試行できない途中障害では、対象IDと処理中の退会記録、参照と資産を照合し、既存の `--resume` を使用する場合も本番DB・画像フォルダ・対象を照合したうえで別途承認を得る。

- 本人は既存セッションで「アカウント設定」を開き、パスワードと同意を再入力して再試行できる。Cookieがない場合やDB処理の結果が不明な場合は、運営側で記録を確認する。完了日時のない記録だけが通常の再開対象。
- 運営が再処理するときはFishSpotのサービスを停止し、実行先のDB・Cloudinary環境を確認して、サーバー環境の `DB_URL` と `SECRET`、画像用の既存の設定を使い、`node scripts/account-deletion.js --resume <利用者ObjectId>` を実行する。完了記録のない対象だけ処理できる。再試行を同時に走らせず、画像削除が確認できるまで完了扱いにしない。CLIのログには利用者の識別情報を出さない。
- Phase 2-6から新しいセッションは変更されないユーザーIDを保持する。従来のユーザー名だけのセッションは更新後に一度ログインし直す。退会完了時には、旧形式を含め対象者の有効セッションだけを削除する。既に期限切れのセッション文書はMongoDBのTTLで削除される。
- 通常のアプリDB・画像バックアップは週1回・4週間を目安とし、`sessions` と `account_deletions` を通常のDBダンプ・復元の対象から除外する。退会記録は同じDBの専用コレクションに保存し、アプリDBとは別の暗号化されたファイルとして保管する。旧バックアップの適用前に現行DBから最新の記録を別途退避する。完了記録の保持は35日、処理中の記録は完了まで保持する。古いバックアップが延期・残存する場合、消去対象が含まれる限り、対応する退会記録の退避コピーも維持する。
- 復元先は隔離し、アプリを停止したまま、旧アプリDBと画像の対応表を復元する。最新の退会記録を隔離先に取り込み、旧ダンプに含まれる記録やセッションで上書きしない。画像ファイルは、退会記録を再適用したDBのスポットから参照される分だけを対応表に従って復元する。画像だけを復元する場合も、現在のDBに参照のないファイルを一括で再公開しない。
- 隔離先の接続先と対象画像環境を確認し、`FISHSPOT_ISOLATED_RESTORE=1 node scripts/account-deletion.js --replay-restored` で最新記録を再適用する。途中で一件でも失敗した場合は隔離を維持する。退会済みユーザーと投稿、削除対象画像、旧セッションが復元先で利用できず、公式スポットと他者の無関係なデータが維持されたことを確認してから公開する。最新記録を確認できない場合も公開しない。実際のバックアップ・復元と復元先からの画像照合はPhase 4で行う。

## 入力とセキュリティヘッダーの公開前確認

URLエンコードフォームの上限は32 KiB、32項目、ネスト深さ2。圧縮されたURLエンコードフォームとJSONは受け付けない。画像フォームは最大3ファイル・各5 MiB、テキスト最大8項目・1項目8 KiB。入力エラーは400、CSRF拒否は403、容量超過は413、未対応の送信形式は415。内部エラーは汎用の500を返す。パスワード、Cookie、CSRFトークン、接続先の値をリクエストエラーのログに出さない。

HelmetでCSP、nosniff、フレーム埋め込み拒否、`strict-origin-when-cross-origin` を適用する。本番のみHSTSを1年有効化し、CSPのHTTPSへのアップグレードも本番のみとする。JSとCSSは同一オリジンと既存のBootstrap配信パスを許可する。MapLibreワーカーは同一オリジンで配信し、ワーカーと対象画面のCSPでベクトルタイル・字形・スプライトの接続先を許可する。画像プレビューの `blob:` は維持する。インラインJS・CSSと `unsafe-eval` は許可しない。 [地理院タイル](https://maps.gsi.go.jp/development/ichiran.html) · [Helmet](https://helmetjs.github.io/)

Phase 4-2でBootstrap、Leaflet、MarkerClusterの外部JS・CSS全7ファイルのSRIを配信内容と照合した。現行の外部JS・CSSはBootstrap（Popper同梱）の2ファイルで、SRIを維持する。MapLibreは固定バージョンを同一オリジンから配信し、LeafletとMarkerClusterは配信しない。CDNのバージョンを変更するときはURL、CSPおよびSRIを合わせて見直す。COOPとCORPは `same-origin`。地理院タイルや画像配信との互換性を維持するため、COEPは設定しない。Permissions-Policyで未使用のカメラ・マイク・端末位置情報を無効にする。ログイン表示やフォームを含む動的な応答は `Cache-Control: private, no-store` とし、公開静的ファイルのキャッシュ設定は維持する。 [SRIとCORS](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Subresource_Integrity)

公開HTTPSでHSTS、CSP、COOP・CORP、Permissions-Policy、動的応答のキャッシュ制御を確認する。ブラウザで地理院タイル、クラスタ・ポップアップ、Bootstrapのモーダル・カルーセル、Cloudinary画像の表示を確認する。地図が動作しない場合はブラウザのCSP・SRI違反記録を確認する。ローカルでZAPを再実行するときは隔離DBを起動し、対象URLを専用ポートに限定する。スパイダーで閲覧URLを収集し、パッシブスキャンで応答を確認する。診断成果物はリポジトリに置かない。

### Phase 4-3-10のパッシブスキャン

ZAP 2.17.1で専用ローカルURLをスパイダーで巡回し、パッシブスキャンのみ実行した。失敗0、警告5種類（低1、情報4）。低リスクの「Timestamp Disclosure」の値は同一オリジンで配信するMapLibreの計算定数だった。「Potential XSS」の `next` は固定のフォームメソッド `post` との文字列一致、`prefecture` は許可値から生成する選択肢の値。残る3件はモダンWebアプリ、ログイン、セッション応答の検出だった。この結果はローカルで観察した応答に限る。公開環境でHTTPS・Cookie・プロキシと外部配信を確認する。

### connect-flashの運用方針

`connect-flash` 0.1.1を継続使用する。Node.js 22では `DEP0044`（`util.isArray()` の非推奨警告）が出るが、メッセージの保存・表示は正常に動作することを確認済み。無料β版公開前の修正は不要と判断した。Node.jsのメジャーバージョン更新時に互換性を再確認し、必要に応じて代替を検討する。

## Git運用

Codexは開始時に `git status`、`git log`、ローカル差分を確認し、既存の未コミット変更と今回の対象を区別する。リモートとの照合が必要で作業範囲に含まれる場合は、`git fetch` の後に `origin/develop` との差分を確認する。

作業単位で `git diff`、`git diff --check` と必要な動作確認を行う。コミットのユーザー承認後、対象ファイルだけを `git add` し、ステージした差分を確認してからコミットする。pushのユーザー承認後、承認対象を確認して `git push origin develop` で反映する。AIレビューの完了とユーザーの承認は [AI開発運用](04_ai_development_workflow.md) に従って個別に記録する。

ユーザーの承認なしに `main` へマージ・pushしない。force push、`reset --hard`、既存履歴の書き換え、ユーザー変更の破棄、認証情報や `.env` のコミットは禁止。競合や想定外の差分がある場合は操作を止めて報告する。

## 定常運用と復元

- **原則毎日**、問い合わせと報告を確認する。詳細は [不適切情報の報告対応](#不適切情報の報告対応) を参照する。
- **週1回**、稼働状況、利用者数、投稿数、利用枠、バックアップを確認。定期確認の目安は週10〜15分で、バックアップ・障害・通報対応そのものの作業時間は別に計測する。
- **バックアップ案**。Atlasの対象アプリDBを `mongodump` で取得し、同じ時点のアプリ管理画像・対応表と合わせて週1回、暗号化・アクセス制限して4週間保持する。Freeでは `--oplog` を使えないため、整合性が必要な取得中は投稿更新を一時停止する案。 [Atlasバックアップ手段](https://www.mongodb.com/docs/atlas/backup-restore-cluster/) · [Freeの制限](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/)
- 削除記録は復元するバックアップと別に保持する。事前に隔離先で、復元、削除再適用、画像対応、公開前確認を最低1回行う。Atlas側の仕様・権限や実際の画像取得は未検証。バックアップにはセッションを含めない。
- **公開判定**。HTTPS、認証・認可、投稿・画像、通報、利用規約・プライバシーポリシー、外部費用、データと出典、PC・スマートフォン、復元を確認する。判断はユーザーが行う。
- 公開前の確認、問い合わせ・個人データの請求対応と緊急停止は [無料β版の公開手順](04_beta_launch.md) を参照する。

### 利用規約・プライバシーポリシーの公開前確認

- 確定した運営者の表示名とメール窓口を共通メニュー・規約・ポリシーに表示する。制定日は承認済みの一般公開日を設定する。正式な運営主体の情報を本人が知り得る状態にする方法と、メールの受信・返信は公開前に確認する。 [公開前の確認と請求対応](04_beta_launch.md)
- 外部サービスの契約条件、保存先、国外での取り扱い、実際に取得するアクセス・エラーログと保持期間を確認する。Cookieと外部サービスへの送信内容を確認し、ブラウザーから配信元jsDelivrへ送信される情報も含めて記載の要否を判断する。
- バックアップ保持期間と削除処理を照合する。掲載写真・共通画像・その他の使用画像の利用条件、規約に記載された投稿の非公開化・アカウント停止等の管理措置と実際の運用を確認する。
- ポリシーが挙げる「アカウントの登録・更新日時」「投稿・更新日時」と実装を照合する。現行のユーザー・レビューモデルには汎用の登録・更新日時がなく、登録時の同意日時は別項目。承認済み本文の修正要否は公開前に判断する。
- Open-Meteoを採用する場合は規約とクレジットに、メール関連サービスを採用する場合はプライバシーポリシーに追記する。
- ブラウザー配信ライブラリの版と著作権・ライセンス原文は `public/licenses/` に保持する。npm依存は `package-lock.json` で版を固定し、配布パッケージの同梱ライセンスを保持する。依存や配信版を変更した場合はライセンス表示も確認する。


## Spotモデル更新時の既存データと索引

Phase 3-1の適用に一括移行やseed実行は不要。Phase 3-2では対象魚の旧形式だけを以下の手順で移行する。旧データの都道府県・釣り場の種類を根拠なく補完しない。これらが未設定の投稿を編集するときは、画面で選択して保存する。

起動時にMongooseがSpotの索引準備を待つ。索引が準備できない場合は接続先と索引作成権限を確認する。公式IDの部分一意索引で重複が見つかった場合は、対象を読み取りで確認し、運営者が出典を照合して解消する。全件削除や索引の強制再同期は行わない。

### 対象魚フィールドの一度限りの移行

1. FishSpotを停止し、対象の開発DBをバックアップする。FishSpotルートの `.env` または実行環境に対象DBの `DB_URL` が設定されていることを確認する。
2. `node scripts/migrate-spot-fish-species.js --dry-run` を実行し、表示されたDB名、変更予定件数、要確認のスポットIDを確認する。引数なしでもdry-runになる。
3. `node scripts/migrate-spot-fish-species.js --apply fish-spot` を実行する。DB名が異なる場合は、手順2で確認した名前に置き換える。旧サンプルに含まれる魚種名など判別できる値を区切り文字で分割し、同じ内容の既存配列は維持する。対象の魚種配列保存と旧 `aim` の削除は同一更新で行う。移行済みレコードは再実行時の対象外となる。
4. 要確認のレコードは表示されたIDで旧 `aim` と既存 `fishSpecies` を確認する。内容が不明な間は旧値を保管する。解決後は該当IDの `fishSpecies` に確認した魚種（最大20種・1種40文字、空欄・重複なし）を保存し、同じ更新で `aim` を削除する。移行ツールは更新前の値と世代を照合し、投稿者・写真・レビュー・登録日時を維持する。個別確認が残るスポットでは、画面や検索に現在の配列だけが反映される。
5. dry-runを再実行し、残りの要確認件数を把握してからアプリを再開する。seedは実行しない。


## Geoloniaの住所検索

Node.js 22以上の環境で `@geolonia/normalize-japanese-addresses` 3.2.0（MIT）を使用する。データはデジタル庁のアドレス・ベース・レジストリをもとにGeoloniaが作成し、CC BY 4.0で公開している。出典・ライセンス・ピンの調整について画面に表示し、取得した座標を保存できる。無料β版では公式の公開配信を使う。Geoloniaは配信を停止・変更する場合があり、商用稼働では自前ホスティングを推奨している。収益化や配信条件変更時に提供条件を再確認する。 [ライブラリ](https://github.com/geolonia/normalize-japanese-addresses) · [住所データと公開配信](https://github.com/geolonia/japanese-addresses-v2) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

住所データの整備状況によって、番地・号を認識しても代表点しか得られない場合がある。検索失敗・配信停止時は、投稿・編集画面の地図で直接ピンを指定できる。サーバーは検索文字列をログに出さず、認証済みユーザーの明示的な検索だけを受け付ける。


## 初期スポットの登録

開発用の `DB_URL` を確認し、リポジトリ直下で以下を実行する。既定入力は `data/fishspot_initial_spots_coordinates.json`。別の入力を使う場合は末尾にJSONのパスを指定する。

```sh
node scripts/import-initial-spots.js --dry-run
node scripts/import-initial-spots.js --apply fish-spot
```

dry-runのエラーが0件で、接続先と件数を確認した場合に限り、2行目を実行する。`fish-spot` は接続先のDB名に合わせる。同じファイルを再実行しても、公式IDごとに登録・更新される。一般投稿、JSONに含まれないスポット、既存の写真・レビューを保持する。

支給データは東北14件・関東11件。運営者が出典と確認日を補完済み。取り込む前にdry-runで再確認する。概算座標と確認状態は入力を参照する。

### 公式写真の登録

先に25件の公式スポットを登録し、承認済み素材フォルダの `images/` を用意する。クレジット、写真区分、利用条件確認日、ファイル照合値は [photo_manifest.json](../data/photo_manifest.json) を使用する。実写ファイルと収集作業用資料はリポジトリ外で保管する。

```sh
node scripts/import-official-photos.js --dry-run /Users/tsurumitatsuya/work/fishspot_final_photos
node scripts/import-official-photos.js --apply fish-spot /Users/tsurumitatsuya/work/fishspot_final_photos
```

最初の行はファイルと開発DBの紐付けを読み取りで確認する。DBに接続できない場合は末尾に `--files-only` を付けてファイルだけを確認できる。件数・クレジット・接続先を確認して承認した後に限り、接続先DB名と開発用Cloudinary設定を確認して2行目を実行する。Phase 3-6-5の採用対象は20件。由良海洋釣り堀は登録対象外で、再取込時もスキップする。

既存の投稿画像と公式画像を保持し、同じ公式画像とクレジットが登録済みならスキップする。公式画像の差し替えやクレジットの相違は個別確認する。応答が不明なDB障害では再試行前にDBとCloudinaryを照合する。実写がない5件は種別別の共通画像を表示する。


#### 開発DBで由良海洋釣り堀の公式写真を解除する

1. FishSpotと取込などの書き込み処理を停止する。開発用Cloudinary設定と接続先を確認し、`mongosh "mongodb://127.0.0.1:27017/fish-spot"` を開く。以下はローカル開発専用の手順。

   ```javascript
   const target = { externalId: "official-yamagata-yuratsuri-001", sourceType: "official", spotType: "managed_fishery" };
   const sha = "7523db033e39e31360fb935dbc63734d8998056e8721a67a6f058ccf2513597d";
   const rows = db.spots.find(target).limit(2).toArray();
   if (rows.length !== 1 || rows[0].deletionPending) throw new Error("対象の公式スポットを確認してください。");
   const spot = rows[0];
   const photos = (spot.images ?? []).filter(image => image.officialPhoto?.sha256 === sha);
   if (photos.length !== 1 || !photos[0]._id ||
       !/^fishspot-dev\/[A-Za-z0-9_-]+$/.test(photos[0].filename) || !photos[0].url) {
     throw new Error("対象の公式写真と開発用public_idを確認してください。");
   }
   const photo = photos[0];
   const assetRefs = { $or: [{ "images.filename": photo.filename }, { "images.url": photo.url }] };
   printjson({ target: spot.title, public_id: photo.filename,
     otherSpots: db.spots.find({ ...assetRefs, _id: { $ne: spot._id } }, { title: 1, externalId: 1 }).toArray() });
   ```

2. 対象が由良海洋釣り堀の公式写真1件であることを確認し、同じシェルで次を実行する。接続・更新の成否が不明な場合や一致件数が0件の場合は処理を止め、DBとCloudinaryを照合する。

   ```javascript
   const photoMatch = { _id: photo._id, filename: photo.filename, "officialPhoto.sha256": sha };
   const result = db.spots.updateOne({
     ...target, _id: spot._id, deletionPending: { $ne: true },
     __v: spot.__v ?? { $exists: false }, images: { $elemMatch: photoMatch }
   }, {
     $pull: { images: photoMatch }, $set: { updatedAt: new Date() }, $inc: { __v: 1 }
   });
   if (!result.acknowledged || result.modifiedCount !== 1 || db.spots.findOne({ ...target, images: { $elemMatch: photoMatch } })) {
     throw new Error("解除を確認できません。Cloudinaryの画像は保持してください。");
   }
   printjson({ public_id: photo.filename, remainingReferences: db.spots.countDocuments(assetRefs) });
   ```

3. `remainingReferences` が **0件** の場合だけ、書き込みを停止したまま、出力された `public_id` を指定して既存の削除処理を使う。参照が残っている場合は画像を保持する。削除失敗時はログのpublic_idで開発用Cloudinaryを確認し、参照なしを再確認してから削除だけを再試行する。

   ```sh
   FISHSPOT_PHOTO_ID='fishspot-dev/手順2で確認したID' node -r dotenv/config - <<'JS'
   const publicId = process.env.FISHSPOT_PHOTO_ID;
   if (process.env.NODE_ENV === 'production' || !/^fishspot-dev\/[A-Za-z0-9_-]+$/.test(publicId)) {
     throw new Error('開発用public_idを確認してください。');
   }
   require('./cloudinary').deleteImages([{ filename: publicId }])
     .then(ok => { if (!ok) process.exitCode = 1; });
   JS
   ```

解除後に写真が残っていなければ、由良海洋釣り堀では `managed-fishing.webp` と「イメージ画像」が表示され、実写のクレジットも消える。ユーザー投稿画像が残る場合は、既存の画像選択規則でその投稿画像を表示する。由良海岸は変更しない。


## 不適切情報の報告対応

原則1日1回、運営環境の `DB_URL` を確認して次を実行する。件数上限は50件で、古い未対応報告から表示する。コマンド出力の `database` が作業予定のDB名であることを確認する。更新では `FISHSPOT_REPORTS_DB` に確認したDB名が必要となる。

```sh
node scripts/manage-reports.js list
node scripts/manage-reports.js show <報告ID>
FISHSPOT_REPORTS_DB=fish-spot node scripts/manage-reports.js resolve <報告ID> "対応内容"
FISHSPOT_REPORTS_DB=fish-spot node scripts/manage-reports.js dismiss <報告ID> "対応不要の理由"
```

内容は施設管理者の案内・出典・表示内容と照合する。訂正や削除が必要なら、既存の編集・[削除手順](#スポットとレビューを削除するとき)を使う。CLIの状態更新ではスポット・写真・レビューが変化しない。対象が削除済みの場合も、報告詳細と関連IDを確認して、必要な対応を記録する。対応済みの報告は上書きできない。

### 運営者による個別措置

1. `list` と `show <報告ID>` で、接続先、報告と対象IDの関係、現在の掲載内容を照合する。以下は本番用の運用手順であり、隔離試験では隔離DBと模擬画像だけを使う。実際の措置は運営者が対象、理由、影響を承認してから行う。対応不要の通報は `dismiss` で理由を残す。
2. `node scripts/manage-reports.js preview <報告ID> <措置> [訂正JSON]` で確認する。措置は `delete-spot`（利用者投稿）、`delete-review`、`correct-spot`（説明・注意事項・釣り可否に限定）、`restrict-account`（通報対象の投稿者・レビュー投稿者）。座標、公式ID、画像の追加やアカウント削除はこの経路の対象外。公式釣り場は訂正を使う。画像を削除する場合はCloudinaryの接続先アカウント、`fishspot-production` フォルダ、承認対象のPublic IDと他の参照を照合する。
3. 本番の個別措置前に、運営者がRenderでサービスを停止し、稼働中のプロセスと処理中の書き込みがなく、別の運用コマンドも動いていないことを確認する。Basic認証の再有効化だけで停止を代用しない。運営者は措置コマンドを直列で実行する。
4. `NODE_ENV=production`、`FISHSPOT_REPORTS_DB=fishspot-production`、停止確認済みの場合のみ `FISHSPOT_REPORTS_WRITES_PAUSED=confirmed` を指定し、`node scripts/manage-reports.js apply <報告ID> <措置> [訂正JSON] --approve <確認値>` を実行する。理由は標準入力に入力してEOFで確定する。確認値は現在の対象と訂正案の再照合に用いる。運営者本人の承認を記録したうえで実行する。制限アカウントは既存セッションと新規ログインで操作できなくなり、個人データの請求や異議はメール窓口で扱う。
5. `show` とDB・画像の対象状態で措置結果を確認し、完了した報告を `resolve` する。結果が不明なときは再送せず、元のプロセスが終了したことを確認し、対象IDとDB・配信資産を照合する。完了または未適用を証明できた場合のみ、同じ停止条件と運営者承認のもとで `record-check <報告ID> <措置ID> <applied|not-applied> --confirm` を使う。このコマンドは確認結果を記録し、元の措置を再実行しない。部分適用は影響を確認して必要な措置を個別承認する。

措置完了後は、[無料β版の再開手順](04_beta_launch.md#重大な問題が発生した場合)に従いBasic認証下で確認してから再開する。復元前には最新の退会記録と通報・措置履歴を確保する。

報告者IDやIPは報告に保存しない。未対応は期限なしで、対応完了・対応不要の判定日時から90日でMongoDBのTTLが削除する。IP単位の直近15分5件と、同一セッション・対象・理由の10分間の重複制限は、単一インスタンスのメモリに限定し、再起動するとリセットされる。保存結果が不明な場合も同一セッションの10分間の重複制限を維持する。
