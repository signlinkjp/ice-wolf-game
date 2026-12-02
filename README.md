# ICE WOLF — Three.js edition (v1.2.0 / Build 39 + 操作・ビジュアル刷新)

氷の上で遊ぶ人狼ゲーム。
マスター鬼はずっと鬼で、触れるだけで人間を凍らせます。人狼鬼は5秒だけ変身して凍らせ、
人間は凍った仲間を救助し、スイッチでゲートを開けて脱出するか、時間まで生き残れば勝ちです。

このリポジトリは **v1.2.0 (Build 35) で GDevelop から Three.js に作り直し、Build 36 で音声・日本語起動・通知分離とステージの視認性、Build 37 で6ステージの2階形状と凍結カメラ・キャラ造形、Build 38 で1F/2Fの別フロア化・広大化・マスター鬼の常時鬼・接触凍結・オープニング・カメラ・スイッチ表記・教室閉じ込めを直したもの** です。
そのうえで今回、**ルール・通信・ステージ構成はそのままに、Roblox 級の三人称カメラ・操作・明るいブロック調の見た目へ刷新**しました（`docs/v120-look-pass.md`。この刷新は Build 39 として TestFlight に配信）。
ゲーム本体は `src/` の素の ES モジュール + `vendor/three.module.js`（r160）。
ビルドはファイルを `www/` に集めるだけで、バンドラも外部 CDN も使いません。
iOS シェル（`ios/`）・Bundle ID `jp.signlink.IceWolf`・課金 `jp.signlink.IceWolf.pro`・
アプリアイコン・Supabase の `games-realtime` は v1.1.0 からそのまま引き継いでいます。

```
src/
  main.js            画面遷移・入力・ゲームループ・通信の接続
  config.js          すべての数値（速度・救助1.2秒・人狼5秒・最大3人狼・カメラ・デッドゾーン…）
  i18n.js            12言語の文言（ja/en/zh-Hans/zh-Hant/ko/es/fr/de/pt/it/hi/id）
  ui.js              ポップHUD・設定・遊び方・PRO・オンライン・結果
  audio.js           WebAudio の効果音とBGM（バックグラウンド復帰対応）
  iap.js             StoreKit 2 プラグイン（IceWolfStoreKit）の呼び出し
  online.js          Supabase Realtime（Broadcast/Presence）のルームと同期
  data/stages.js     6ステージの2つのホール（1F/2F）・階段/ワープ・壁・パッド・スイッチ候補・ギミック・配色
  core/rules.js      ルール（役・凍結・救助・スイッチ・ゲート・勝敗・ギミック）
  core/geometry.js   ホール形状から外周壁と2階層ナビ（階段・ワープをリンク）を導出
  core/ai.js         CPU（人間は救助とスイッチ、人狼は追跡と変身）
  render/            Three.js（ステージ・キャラ・エフェクト・カメラ・スタッド/ブロック調の生成テクスチャ）
```

## 次期修正候補（Build 39 基点・未配布）

- 6ステージの各ホールを52×52mへ拡張。開始位置を両フロアへ分散し、同一フロアの初期距離は8m以上、開始3秒は接触凍結なし。
- キャラクター縮小・広角の引きカメラ。ジャンプ操作廃止。救助／スイッチ／脱出操作を右下に集約。人間プレイヤーは開いたゲートで脱出操作、CPUは従来通り自動脱出。
- 下記のBuild 39検証結果は変更前のもの。今回の候補は回帰検証・実機確認が必要。

## コマンド

```bash
npm ci
npm run build        # src/ + assets/ + vendor/ + index.html + styles.css -> www/
npm test             # ユニットテスト（ルール・ステージ・12言語・通信・ガード）
npm run verify       # npm test && build && iOSシェル検証
npm run test:e2e     # 実ブラウザ検証（Chromium）＋ downloads/icewolf-threejs-*.png
npm run ios:sync     # build + npx cap sync ios
npm run ios:build    # 署名して IPA（--upload で TestFlight）
```

`npm run test:e2e` は Playwright（`PLAYWRIGHT_DIR` と `PLAYWRIGHT_BROWSERS_PATH`）を使います。
スクリーンショットの保存先は `SHOT_DIR`（既定 `/workspace/downloads`）。

## ゲームの中身

- **6ステージ**：クラシック（無料）／深海水族館（無料）／霧の遊園地・雪山ロッジ・廃校・宇宙船（PRO）。
  1Fと2Fは**積み重ねではなく、並んだ2つの広いホール**（各48×40m、Build 38）。カメラは
  プレイヤーのいるホールへ移り、もう片方は氷の尾根の向こうで邪魔になりません。
  階段ゾーン（乗ると別フロア）とワープゾーン（同じフロアの離れた2地点）は12m以上離し、
  文字サインで区別しています。
- **ステージごとの演出**：classic=吹雪の突風とオーロラ／aquarium=マンタ・魚群・水中の光／
  park=回るメリーゴーラウンドとパレードの紙吹雪／lodge=吹雪とランタンの灯り／
  school=チャイムで教室のシャッターが下りる閉じ込め／space=高重力セルとSFゲート。
  どのギミックも始まるときに画面表示と音で知らせます。
- **10人戦・人狼1〜2人・スイッチ3/5/7/10個（正解3/5）・1/2/3/5分**
- **マスター鬼は試合中ずっと鬼**。鬼の姿と能力のまま、ボタン操作なしで**触れるだけで人間を凍らせます**（Build 38）。
  人狼鬼（2人目）と罠で人狼鬼になった者だけが人間⇔鬼に変身し、変身中は触れるだけで凍らせます。
  人間状態の人狼鬼は救助対象になりません。
- **鬼は最大3人**。2人狼で始まる試合は罠スイッチなし。
- カメラは**プレイヤーが向きを決める三人称**（Build 39）。右半分のドラッグで回り、走り続けると
  ゆっくり真後ろへ。外周壁・氷の尾根・教室のシャッター・背の高い小道具は**レイで当たりを取って
  ブームを縮め**、壁にめり込みません。壁の向こうの小道具は従来どおり半透明になります（DOROKEI方式）。
  内壁は1.25mで、そもそも体を隠しません。
- 凍結中は**自分中心の俯瞰カメラ**。スティックでキャラは動かず、カメラの注目点だけが動く（±18m）。
  `CAM` で自分中心に戻り、救助されれば自動で戻る。`‹ ›` は仲間へカメラを飛ばす（Build 37）。
- 人間・人狼鬼・罠鬼は**人間状態なら全員同じ見た目**。役割はHUDの「役割」表示で分かる。
  遊園地ステージだけ落ち影をオフにした。
- **操作**：左下スティック（固定／画面どこでも・16%デッドゾーン）で移動、**右半分のドラッグで視点**、
  右下の**ジャンプ**（見た目だけのホップ）。移動はカメラ基準で、画面の上へ押すと画面の奥へ歩きます。
  `[救助]` などの**アクションは近づいたときだけ**画面下中央に出る大きなカード（長押し）。
  `[人狼/変身]` `[指名]` `[1F/2F]` `[CAM]` `[設定]` `[EXIT]` `[💬]` は従来どおり。
  HUD 右上にはレーダー（凍った仲間・スイッチ・ゲートのみ）。
  HUD は `pointer-events: none`、ボタンだけ `auto`。移動は氷のレイヤー（#touchLayer / #stick）だけで受けるので、
  ボタンのタップが移動に吸われることはありません（Build 33 の不具合の再発防止）。
- **12言語**・文字サイズ標準/大/特大・効果音/BGM/バイブ・プライバシーポリシー・PRO購入と復元。
- **オンライン**：合言葉6文字のルーム、ホスト権威（入力10Hz・スナップショット5Hz）、
  8種のスタンプは相手の言語で表示、ホスト退出時の引き継ぎ。

## 検証（Build 39 + 操作・ビジュアル刷新で実行済み）

| 検証 | 結果 |
| --- | --- |
| `npm test` | **141 pass / 0 fail** |
| `npm run build` | `www/`（16モジュール・63ファイル・Build 39） |
| `python3 scripts/ios/verify-ios-project.py --build-dir www` | **ALL CHECKS PASSED**（1.2.0 / 39・12言語の CFBundleLocalizations を含む） |
| `npm run test:e2e`（実際の `www/` を Chromium で起動、日本語端末プロファイル） | **131/131 checks** |
| 6ステージの到達性（ユニット） | 全スイッチ・ゲート・階段・ワープへ歩いて到達可能 |
| 6ステージの2ホール（ユニット） | 重ならない2つの48×40m・両フロアのスイッチ・20秒CPU試合で場外なし |
| 階段・ワープ（ユニット） | 階段でフロア移動／ワープは同じフロア内／階段とワープは12m以上離す |
| `node tools/audit-stages.mjs` | all stages OK（開発用の一括監査） |

実ブラウザ検証のスクリーンショットは `downloads/icewolf-b38-*.png`
（opening / home / sheets / 6ステージ / 2F / 階段 / マスター鬼 / 教室閉じ込め /
救助・スイッチ / 結果 / 英語・ヒンディー語・日本語の特大HUD）。
今回の見た目の確認用に `downloads/icewolf-look3-*.png`（追従カメラ / 6ステージ /
3頭身キャラの前後・人狼・凍結 / 近接プロンプト / 特大HUD / ホーム）も保存しています。

## iOS ビルド

このリポジトリの `.github/workflows/ios-testflight.yml` は **Three.js 版**（`macos-26`・Xcode 26・
App Store Connect API キーでの自動署名・ビルド番号は pbxproj から読む）です。
同じ内容の控えが **`docs/ios-testflight-threejs.yml`** にあり、貼り替えが必要なときはそちらを使ってください。

手順の詳細は `docs/v120-build35-threejs.md`、Build 36 の変更点は `docs/v120-build36-changes.md`、
Build 37 は `docs/v120-build37-changes.md`、Build 38 は `docs/v120-build38-changes.md`、
オンラインの設定は `docs/v110-online-setup.md`。

## 旧版（GDevelop）

v1.2.0 までの GDevelop プロジェクトとテストは `legacy/gdevelop/` に保存しています
（`game.json` / `tests-pro/` / 生成スクリプト）。ビルドもテストも参照しません。
