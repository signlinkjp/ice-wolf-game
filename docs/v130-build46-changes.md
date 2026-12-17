# ICE WOLF 1.3.0 / Build 46 — 1本のアプリに2Dと3D

作業ブランチ `release/1.3.0-2d3d`。**このビルドはまだ CI 発火していません**（`main` push なし・ASC 提出なし）。

## 何が変わるか

App Store で公開中の **2D（GDevelop）版 1.1.1** と、TestFlight で配信してきた **3D（Three.js）版 1.2.0** を、
**1本のアプリ**にまとめました。起動するとモード選択（ランチャー）が出ます。

| モード | 中身 | 課金 |
| --- | --- | --- |
| 2D クラシック | 1.1.1 の GDevelop 書き出しをそのまま（ゲーム本体は無改造） | 無料 |
| 3D アドベンチャー | 1.2.0 Build 44 の Three.js 版をそのまま（ゲーム本体は無改造） | PRO（買い切り）|

- **PRO 商品は新設していません**：既存 `jp.signlink.IceWolf.pro`（非消耗型・APPROVED）をそのまま使い、
  v1.1.0 から積んでいる StoreKit 2 プラグイン `IceWolfStoreKit`（`proStatus` / `purchase` / `restore`）を
  ランチャーからも呼びます。価格は `Product.displayPrice` を表示するので、価格を変えるときは ASC 側だけです。
- **言語・購入状態は3画面で共通**：`iceWolfLanguage` / `iceWolfLanguageChosen` / `iceWolfProOwned` を
  ランチャー・2D・3D が同じキーで読み書きします（2D は PRO を StoreKit に直接聞くので、ランチャーで買った直後から有効）。
- **アイコン・スプラッシュ**：公開中 1.1.1 の「半氷・半狼（1人キャラ）」を引き継ぎました
  （`main` の3人キャラは使いません）。LaunchScreen の背景色も、その夜空の絵に合わせています。

## 追加・変更したもの

```
launcher/                 index.html / launcher.css / launcher.js / mode-return.js / launcher-hero.png
2d/                       game.json（1.1.1・無改造） / assets / seed / tests/pro（21ファイル）
scripts/assemble.mjs      launcher + www3d + build2d -> www（取っ手とオンライン設定の注入・ガード）
scripts/build.mjs         出力先を www/ -> www3d/ へ
scripts/verify-launcher.mjs  統合の実ブラウザ検証（38チェック＋スクショ）
scripts/serve.mjs         startServer(port, dir) — npm start は www、3D検証は www3d
scripts/ios/verify-ios-project.py  統合www（launcher/2d/3d）・1.3.0/46・12言語・PRO商品のチェック
scripts/ios/build-and-upload-testflight.sh  2D書き出し→組立→sync の順に更新
tests/unit/launcher.test.js  ランチャーの19テスト（12言語・PROストア・共有キー・版の一致）
2d/tests/pro/helpers.mjs  game.json と assets を 2d/ から読む（リポジトリ直下は package.json 等のまま）
```

- **ランチャー**：2枚のカード（2D 無料 / 3D PRO・🔒・「PROで解放」）、PROシート（価格・購入・復元・注意書き）、
  12言語（日本語・English・简体中文・繁體中文·한국어·Español·Français·Deutsch·Português·Italiano·हिन्दी·Bahasa Indonesia）、
  文字サイズ3段（小・中・大＝ランチャー画面のみ）、プライバシー（保存するのは言語・文字サイズ・PRO状態だけ）、
  版表記 `v1.3.0 · 46`。購入はプラグインが無いブラウザでは「App Store版のみ」と表示します。
- **戻り導線「❄ モード」**：2D/3D の `index.html` に1行（`mode-return.js`）を組立時に足すだけで、
  ゲーム本体には触れていません。位置は**実測で決めます**。
  - 3D ホーム：左上（メニューパネルの上の余白）
  - 3D プレイ：左端の中央（HUD の無いところ）
  - 2D：左端の中央（メニューのロゴ左の余白）
  - 候補位置がボタン・HUDカード・メニューに重なる場合は次の候補へ移り、`elementFromPoint` で
    上に何か被っていないことも確認します。メニュー表示中は濃いまま、プレイ中だけ5秒で薄くなります。
  - 2D のメニューは GDevelop が DOM オーバーレイ（`z-index: 2147483400`）で描くため、
    取っ手は `2147483647` に置いています（これが無いと見えない・押せない）。

## 確認したこと（2026-12-17 実測）

| 検証 | 結果 |
| --- | --- |
| `node --test tests/unit/*.test.js`（3D＋ランチャー） | **262 pass / 0 fail**（3D 243 + ランチャー 19） |
| `node --test 2d/tests/pro/*.test.mjs`（2D PRO） | **265 pass / 0 fail / 6 skip**（2Dブランチと同じ。skip は 1.0.0 の `main` が統合リポジトリに無いための比較ガード） |
| `npm run build` | `www3d/` 66ファイル・v1.3.0 (Build 46) |
| `node scripts/assemble.mjs` | `www/` **242ファイル・13.3MB**（launcher + 2d 7.6MB + 3d 5.8MB） |
| `python3 scripts/ios/verify-ios-project.py --build-dir www` | **ALL CHECKS PASSED** |
| `node scripts/verify-launcher.mjs`（844×390・日本語・Chromium） | **41/41 checks**（言語がランチャー→3Dへ渡ることも含む） |
| `scripts/verify-browser.mjs` / `-2` / `-3`（3Dの受け入れ検証・www3d を実ブラウザで） | **71 + 38 + 73 = 182/182 checks**（6ステージ・救助/スイッチ・カメラ・軽量性・ランタイムエラーなし） |
| スクショ目視 | `downloads/icewolf-130-preview/` の6枚（下記） |

スクリーンショット（すべて 844×390 横向き）：

- `launcher-free.png` — 無料時。2D=無料、3D=PRO（🔒「PROで解放」）、`v1.3.0 · 46`
- `launcher-pro.png` — PRO 時。3D カードが「あそぶ」、タグは「PRO 有効」
- `launcher-pro-sheet.png` — PRO シート（¥500 はブラウザ検証用の表示値。実機は `displayPrice`）
- `launcher-language.png` — 言語シート（12言語）
- `3d-home-with-return.png` — 3D ホーム＋❄ モード（左上・パネルと非重複を実測）
- `3d-play-with-return.png` — 3D プレイ＋❄ モード（左端中央・HUD と非重複を実測）
- `2d-home-with-return.png` — 2D ホーム＋❄ モード（左端中央・ロゴ/ボタンと非重複）

## まだやっていないこと

- **CI 発火・ASC 提出・`main` マージはしていません。** 発火は `.github/workflows/ios-testflight.yml` を
  `docs/ios-testflight-2d3d.yml` の内容に置き換えてから（4ジョブ：2D書き出し / 3Dビルド＋テスト / 組立 / 署名・TestFlight）：

  ```
  gh workflow run ios-testflight.yml -R signlinkjp/ice-wolf-game --ref release/1.3.0-2d3d \
    -f confirm_bundle_id=jp.signlink.IceWolf -f upload_to_testflight=true
  ```

- **ASC の 1.3.0 バージョン枠**（説明文・「新機能」・2Dと3D両方が分かるスクショ・レビューノート）は未作成。
- 2D の PRO 画面の文言は 1.1.1 のまま（3D が遊べることに触れていない） — 依頼どおり変更していません。
- 2D メニュー下端の PRO ボタンは 844×390 でほぼ見切れる（1.1.1 からの既知）。統合後はランチャーから PRO に入れるため実害は小さい。
