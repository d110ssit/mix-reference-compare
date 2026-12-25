# MIXリファレンス比較

自分のMIXとお手本のMIXを、音量や周波数で比べるWebアプリ。

## 構成
- 画面: Vue 3 + TypeScript(`resources/js`)
- サーバー: Laravel 13 / PHP 8.5
- 音声処理: FFmpeg + Python(`analysis`)
- DB: MySQL 8.4
- 時間のかかる処理はキューで行う

## コマンド
PHPやnpmはPCに入っていない。必ずDockerのコンテナの中で実行する。
- 起動: `docker compose up -d`
- artisan: `docker compose exec app php artisan ...`
- テスト: `docker compose exec app php artisan test`
- 解析のテスト: `docker compose exec app python -m unittest discover analysis`
- 画面のテスト: `docker compose exec vite npm test`
- PHPの整形: `docker compose exec app vendor/bin/pint`
- 型の確認: `docker compose exec vite npx vue-tsc --noEmit`

## 進め方
1. 計画: 実装の前に計画を出し、本人の確認を待つ
2. 実装: 1機能ずつ小さく作り、テストも書く
3. 確認: テスト、型の確認、整形を通す
4. 説明: 何を、なぜそうしたかを日本語で短く伝える
5. コミット、push、PRは本人が行う。Claude Codeは行わない

迷ったら推測で進めず、質問する。

## ルール
- コメントは理由だけを短く書く
- 外部コマンドは文字列ではなく配列で渡す
- `.env`は読まない
- `docker compose down -v`は使わない(DBのデータが消える)
- 機能ごとにブランチを作って進める
