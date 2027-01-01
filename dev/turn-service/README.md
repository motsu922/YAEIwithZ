# YAEIwithZ 協力プレイの中継用 Worker

公開版は招待・ランダム参加・途中参加のすべてで最初から Cloudflare TURN を使います。中継を利用できないときは参加を中止し、直接接続への自動切り替えは行いません。ソロプレイには中継を使いません。新規デプロイ用の設定例では中継を無効にしています。Worker は Web ゲームとは別にデプロイします。

## ローカル検証

リポジトリのルートで次を実行します。Node.js 24 で検証しています。テストでは上流への通信と回数制限を置き換えるため、アカウントや鍵は不要です。

```sh
node --test dev/turn-service/*.test.mjs
```

Cloudflare の実行環境との互換性も確認できます。このディレクトリで次を実行します。Wrangler 4.177.0 付属の Miniflare 5 が外部 API をテスト用に置き換えます。2 件発行後、実時間で約 45 秒待ち、両方の取り消しと新規発行の停止を確認します。

```sh
npm install --no-save --package-lock=false wrangler@4.177.0
npx wrangler deploy --dry-run --config wrangler.example.toml --outdir .wrangler/dry-run
node local-smoke.cjs
```

## 接続の流れ

1. 参加者は Firestore で席を確保するときに `offer` に `yaei-turn-request-v1` を入れます。ホストは `answer` に `yaei-turn-ready-v1`、既存の発行許可用フィールドに `fallback: true` を入れて応答します。ここまでは席と中継の利用可否の確認だけで、WebRTC の直接接続は試しません。
2. ホストの応答を確認した参加者が Worker から自分用の短期認証情報を取得します。同じ席に WebRTC の実際のオファーを `relay: true` とともに送ると、ホストもその席の接続用に短期認証情報を取得して応答します。双方が `iceTransportPolicy: "relay"` で接続します。

### 端末ごとの発行手順

1. ゲームは `POST /ice` に `Authorization: Bearer <Firebase ID トークン>` と JSON の `{"room":"<32桁の小文字16進数>","slot":2}` を送ります。席番号は 1〜3 の整数です。
2. Worker は送信元の IP ごとにリクエスト数を制限します。本人のトークンで [Firestore の batchGet](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.documents/batchGet) を実行し、`zRooms/{room}/status/relay{slot}` を読み取れるか確認します。ルール上、該当する接続の手続き中のホストと参加者だけが読める仮想パスです。指定パスと完全に一致する `missing` が 1 件だけ返ったときに発行を許可します。管理者権限は使いません。
3. 部屋と席の組み合わせごとにも発行数を制限します。[Cloudflare TURN](https://developers.cloudflare.com/realtime/turn/generate-credentials/) の短期認証情報をその都度発行し、15分間有効な `iceServers` だけを返します。接続後に待機・再接続で合計5分以上を使うと、10分の試合中に期限を迎えることがあります。長期鍵は Worker の Secrets に置きます。

Worker の障害時は、運用者がライブログで `relay-guard` と固定のエラー分類や HTTP ステータスを確認できます。認証情報、招待コード、IP、通信量はログに出力しません。リクエストとレスポンスの本文は保存せず、回数制限のキーにはハッシュ値を使います。許可するブラウザの配信元は YAEI の Hosting 2 ドメインと `https://motsu922.github.io` です。利用先は `turn.cloudflare.com` の指定ポートに限定します。

## 通信量による自動停止

[Realtime の無料枠](https://developers.cloudflare.com/realtime/sfu/platform/pricing/) は TURN と SFU で月間合計 1,000 GB です。この Worker は、対象アカウントの全 TURN キーと全 SFU アプリの送信量を合計して **900 GB（900,000,000,000 バイト）以上** で発行を止めます。今日を含む直近 32 日分（UTC）を最大 7 日ずつ重ならない区間で集計し、当日分の終了時刻を確認のたびに秒単位で更新します。請求日のずれに備えて月初にも前月分を含めるため、停止期間が請求月をまたぐことがあります。

- 申込画面では MoQ Relay も無料枠を共有します。[MoQ の一覧 API](https://developers.cloudflare.com/api/realtime/moq/relays/methods/list/) は過去の転送量を返さないので、MoQ Relay を検出すると 32 日間発行を停止し、その後の再確認で残っていれば延長します。一覧を取得できない間も発行を見合わせます。監視の合間に作成・削除された MoQ の利用は検出できないため、同じアカウントで新たに MoQ を使う際には集計方法の再確認が必要です。
- 全拠点で 1 個の SQLite 版 Durable Object を共有します。最初の発行前に集計し、認証情報が有効な間は新規の参加がなくても[アラーム](https://developers.cloudflare.com/durable-objects/api/alarms/)で約 45 秒ごとに再確認します。
- 上限到達、集計の失敗や欠落、手動停止時には、この Worker が発行した有効な認証情報を[取り消します](https://developers.cloudflare.com/realtime/turn/generate-credentials/#revoke-credentials)。取り消しの失敗時は約 10 秒後に再試行します。ほかのサービスの認証情報には触れません。
- 上限到達後は UTC 翌日以降の再集計で 900 GB 未満になるまで停止します。集計失敗時は 45 秒後以降に再確認します。取り消し待ちがある間は発行しません。
- 発行枠は全体で同時に 36 件です。ホストと参加者の組ごとに 2 件、4 人の部屋なら合計 6 件を使います。全組を中継するため、従来より発行数と中継の通信量が増えます。発行枠と停止基準は据え置きです。[Worker のリクエスト制限](https://developers.cloudflare.com/workers/platform/limits/) 内でまとめて取り消せるようにします。発行ごとに短期ユーザー名と期限だけを停止判定とともに保管し、期限後の確認で削除します。ゲームの名前、IP、招待コード、パスワードは記録しません。
- [分析値](https://developers.cloudflare.com/analytics/graphql-api/) は概算で、[反映の遅れ](https://developers.cloudflare.com/realtime/turn/faq/) や API 障害、実行環境の制限があります。**超過料金がゼロになる保証はありません。** 他アプリの利用量、Workers と Firestore の利用枠も別途確認してください。

## 設定と確認

1. `wrangler.example.toml` をローカルの `wrangler.toml` に複製し、`CF_ACCOUNT_ID` に TURN と同じ Cloudflare アカウントの ID を指定します。Worker 名、2 つの `namespace_id` の重複を避けます。[回数制限](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) は拠点ごとの目安で、1 分間に IP ごとに 24 回、部屋の同じ席につき 6 回です。
2. このディレクトリで `npx wrangler deploy --dry-run` を確認し、`TURN_ENABLED = "false"` のまま `npx wrangler deploy` を実行します。
3. 専用の TURN キー ID とシークレットを `TURN_KEY_ID` と `TURN_KEY_API_TOKEN` に登録します。同じアカウントだけに限定した [Account Analytics の読み取り権限](https://developers.cloudflare.com/analytics/graphql-api/getting-started/authentication/api-token-auth/) と [MoQ の読み取り権限](https://developers.cloudflare.com/moq/use-the-api/) を持つトークンを `CF_ANALYTICS_TOKEN` に登録します。それぞれ [Wrangler の secret put](https://developers.cloudflare.com/workers/configuration/secrets/) を使用し、秘密値をコマンド引数やリポジトリに含めません。
4. 本番アカウントで `usage.mjs` の `readUsage` が 32 日分を返し、管理画面と整合することを確認します。集計権限や保持期間にエラーがあれば有効化を保留します。
5. Firestore ルールを確認し、`TURN_ENABLED = "true"` にして再デプロイします。ゲームの `coop-net.js` の `relayEndpoint` に Worker の HTTPS URL（末尾は `/ice`）を設定します。限定した招待でホストの応答前は発行が 0 件、接続成功時は対象の 2 端末に各 1 件が発行され、双方が最初から中継で接続することを確認してからゲームを公開します。旧版を開いている場合はホストと参加者の両方で再読み込みし、部屋を作り直してください。

緊急停止時は `TURN_ENABLED` を `"false"` に戻して Worker を再デプロイします。公開版の `relayEndpoint` はそのままにして、新規の接続を停止します。空文字列にすると直接接続用の設定に変わるため、公開版では使用しないでください。アラームによる取り消しが終わるまで Worker や鍵を削除しないでください。
