# YAEIwithZ 招待時の中継用 Worker

**準備のみ。初期設定では中継は無効です。** ゲームの Web 公開でこの Worker が起動することはありません。サービス登録、外部へのデプロイ、課金を伴う操作、中継の有効化は、事前にオーナーの確認を取ってください。

## ローカル検証

リポジトリのルートで次を実行します。Node.js 24 で検証しています。テストでは上流への通信と回数制限を置き換えるため、アカウントや鍵は不要です。

```sh
node --test dev/turn-service/worker.test.mjs
```

## 接続の流れ

1. ホストと参加者が直接通信を試します。ホストの応答後に接続が失敗した場合だけ、ゲーム側が中継への切り替えを試みます。
2. ゲームは `POST /ice` に `Authorization: Bearer <Firebase ID トークン>` と JSON の `{"room":"<32桁の小文字16進数>","slot":2}` を送ります。席番号は 1〜3 の整数です。
3. Worker は送信元の IP ごとにリクエスト数を制限します。本人のトークンで [Firestore の batchGet](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.documents/batchGet) を実行し、`zRooms/{room}/status/relay{slot}` を読み取れるか確認します。ルール上、該当する接続の手続き中のホストと参加者だけが読める仮想パスです。指定パスと完全に一致する `missing` が 1 件だけ返ったときに発行を許可します。管理者権限は使いません。
4. 部屋と席の組み合わせごとにも発行数を制限します。[Cloudflare TURN](https://developers.cloudflare.com/realtime/turn/generate-credentials/) の短期認証情報をその都度発行し、10分間有効な `iceServers` だけを返します。長期鍵は Worker の Secrets に置きます。

Worker は認証情報、招待コード、IP をログに出力しません。リクエストとレスポンスの本文は保存せず、回数制限のキーにはハッシュ値を使います。許可するブラウザの配信元は YAEI の Hosting 2 ドメインと `https://motsu922.github.io` です。利用先は `turn.cloudflare.com` の指定ポートに限定します。

## オーナー確認後の設定手順

1. [Realtime の料金](https://developers.cloudflare.com/realtime/sfu/platform/pricing/)、Workers と Firestore の利用枠、通知設定、停止手段を確認します。設定例は 1 分間に IP ごとに 24 回、同じ部屋の同じ席につき 6 回までです。[回数制限](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) は拠点別の概算です。通信量や請求額には上限を設けません。
2. `wrangler.example.toml` をローカルの `wrangler.toml` に複製し、Worker 名と 2 つの `namespace_id` が他の設定と重ならないことを確認します。テスト用は本番と分けます。最初は `TURN_ENABLED = "false"` のままこのディレクトリで `npx wrangler deploy` を実行します。
3. YAEIwithZ 専用の TURN キーを発行し、ID とシークレットをそれぞれ `npx wrangler secret put TURN_KEY_ID` と `npx wrangler secret put TURN_KEY_API_TOKEN` の対話入力で登録します。[secret put](https://developers.cloudflare.com/workers/configuration/secrets/) は Worker を再デプロイします。鍵や一時トークンは公開リポジトリにもゲームの JS にも書き込みません。
4. 対応する Firestore ルールを確認後、中継の有効化が承認されたら `TURN_ENABLED = "true"` にして再デプロイします。`coop-net.js` の `relayEndpoint` に管理下の Worker の完全な HTTPS URL を設定します。末尾は `/ice` とし、クエリやフラグメントは追加しません。
5. 限定した招待で、直接接続に成功したときは発行が 0 件、接続失敗後は当該の 2 端末だけ中継されることを確認します。外部への本番反映は、この検証が済んでから行います。

停止する場合は Worker の `TURN_ENABLED` を `"false"` に戻して再デプロイし、ゲームの `relayEndpoint` を空文字列に戻します。発行済みの認証情報は有効期限まで使える場合があります。
