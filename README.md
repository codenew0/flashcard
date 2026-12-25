# 語学フラッシュカード

単語を登録すると画像・翻訳が自動で追加される語学学習アプリ。
Cloudflare Pages でホスティング、APIキーはサーバー側に隠蔽。

🌐 **公開URL**: https://flashcard-f1b.pages.dev

---

## 機能

- 📖 フラッシュカード学習（画像付き・カードめくりアニメーション）
- 🔁 間隔反復（「わかった」単語は1→3→7→14→30→60→120日後、「難しい」単語はその日のうちに再出題）
- 😓 苦手な単語（正答率60%未満）だけの学習
- 🔊 発音の読み上げ（ブラウザの音声合成。声は端末によって異なる）
- 💬 例文と中国語のピンインを自動追加
- 🎯 クイズ（意味・単語・画像・音声・入力の5種類、間違えた問題だけの再挑戦）
- 📋 複数の単語をまとめて追加
- 🔥 連続学習日数と1日の目標
- 👆 スワイプ操作（右=わかった、左=難しい）とキーボード操作（スペース / ← / → / S / 1〜4）
- 📱 ホーム画面に追加してアプリのように使える（オフラインでも学習可能）
- ☁️ 同期コードによる端末間の同期（ログイン不要）
- 🌐 日本語・英語・中国語の自動検出＆翻訳（Gemini使用）
- 🖼 画像の差し替え機能（ボタン一つで別の画像に変更可能）
- 🈳 日本語ふりがな対応
- 📁 デッキ（カテゴリ）管理
- 📊 学習統計・正答率トラッキング
- 📦 JSON / CSV インポート・エクスポート
- 📱 スマホ対応（下部タブバー）
- 💾 データはブラウザの localStorage に自動保存

---

## ファイル構成

```
flashcard/
├── public/                   ← フロントエンド
│   ├── index.html            ← メインHTML
│   ├── sw.js                 ← オフライン対応（JSファイルを増やしたら FILES に追加）
│   ├── manifest.webmanifest  ← ホーム画面追加用の設定（icon-*.png はアイコン）
│   ├── css/
│   │   └── style.css         ← スタイル（レスポンシブ対応）
│   └── js/
│       ├── app.js            ← ナビゲーション・初期化
│       ├── storage.js        ← localStorage管理
│       ├── srs.js            ← 復習の間隔・学習記録・目標
│       ├── speech.js         ← 発音の読み上げ
│       ├── translate.js      ← 翻訳API呼び出し
│       ├── image.js          ← 画像取得・差し替え
│       ├── study.js          ← フラッシュカード学習
│       ├── quiz.js           ← クイズモード
│       ├── words.js          ← 単語一覧・統計
│       ├── modal.js          ← 単語追加・編集
│       ├── bulk.js           ← まとめて追加
│       ├── sync.js           ← 端末間の同期
│       └── io.js             ← インポート・エクスポート
├── functions/                ← Cloudflare Pages Functions
│   ├── api/
│   │   ├── translate.js      ← Gemini翻訳プロキシ（APIキー隠蔽）
│   │   ├── bulk.js           ← 複数の単語の一括翻訳
│   │   ├── sync.js           ← 同期データの保存（画像と同じKVを使う）
│   │   └── image.js          ← Pixabay画像検索・KVへの保存（APIキー隠蔽）
│   └── img/
│       └── [id].js           ← KVに保存した画像の配信
├── .dev.vars                 ← ローカル用APIキー（Gitにアップしない）
├── .gitignore
├── package.json
├── LICENSE
└── README.md
```

---

## 対応言語

| 言語 | コード | 自動検出 |
|------|--------|----------|
| 英語 | `en` | それ以外 |
| 日本語 | `ja` | かなを含む、または日本語でも使う漢字だけの単語 |
| 中国語 | `zh` | 日本語にない漢字（`你` `习` など）を含み、かながない |

`朋友` `苹果` のように日本の文字コードにもある漢字だけの中国語は日本語と判定されるので、言語欄で「中国語」を選んでください。

単語を入力すると、選択した言語から残り2言語へ自動翻訳されます。

---

## ローカル開発

### 必要なもの
- [Node.js](https://nodejs.org) LTS版

### セットアップ

```bash
# 依存パッケージのインストール
npm install

# .dev.vars にAPIキーを設定（.gitignoreに含まれるので安全）
PIXABAY_API_KEY=your_key_here
GEMINI_API_KEY=your_key_here

# 開発サーバー起動
npm run dev
```

→ http://localhost:8788 で開く

---

## デプロイ（Cloudflare Pages）

### 初回設定

1. [Cloudflare](https://cloudflare.com) でアカウント作成（無料）
2. 「Workers & Pages」→「Create」→「Pages」→「Connect to Git」
3. このリポジトリを選択
4. ビルド設定:
   - **Framework preset**: None
   - **Build command**: （空欄）
   - **Build output directory**: `public`
5. 「Settings」→「Environment variables」に追加:
   - `PIXABAY_API_KEY` = Pixabayのキー
   - `GEMINI_API_KEY` = Google Gemini のキー
6. 画像の保存先（Workers KV、無料プランで可）を設定:
   - 「Workers KV」で名前空間 `flashcard-images` を作成
   - Pagesプロジェクトの「Settings」→「Bindings」→「Add」→「KV namespace」で、変数名 `IMAGES`、名前空間 `flashcard-images` を追加
   - 再デプロイすると反映される

### 更新デプロイ

```bash
git add .
git commit -m "変更内容"
git push
```

→ git push するたびに Cloudflare が自動デプロイ

---

## APIキーの取得

| API | 用途 | 取得先 | 料金 |
|-----|------|--------|------|
| Pixabay | 画像検索 | https://pixabay.com/api/docs/ | 無料 |
| Gemini | 翻訳（スラング・ネット用語にも強い） | https://aistudio.google.com/app/apikey | 無料枠あり |

> 画像はPixabayの規約（直リンク禁止・検索結果の24時間キャッシュ）に従い、KVに保存して配信する。
> ローカル開発では `.wrangler/` 内の擬似KVが自動で使われる。
>
> APIキーは `.dev.vars`（ローカル）と Cloudflare の環境変数（本番）にのみ保存。
> フロントエンドのJSには一切含まれない。

---

## データ保存について

現在は **localStorage**（ブラウザ内）に保存しています。

- 同じブラウザ内でのみデータが保持される
- キャッシュ削除で消える可能性あり
- 上限は約5MB（約12,000単語相当）
- 別の端末と共有する場合は「同期・入出力」で同期コードを作り、もう一方の端末で入力する
  - 同期データはKV（`IMAGES`）に保存される。コードを知っている人は読み書きできるので、人に教えない
  - ほかの端末への反映には1分ほどかかることがある

---

## License

[MIT](LICENSE)
