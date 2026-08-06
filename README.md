# MaskWord for X

Firefox extension that hides or highlights X posts and messages containing configured words or engagement counts.

## インストール

- Edge / Chrome: [Chrome ウェブストア](https://chromewebstore.google.com/detail/najhonbfipnplmkeoakfbellfgmnciio?utm_source=item-share-cb)
- Firefox: [Firefox Browser Add-ons](https://addons.mozilla.org/sl/firefox/addon/maskword-for-x/)

## ローカルで試す

1. Firefoxで `about:debugging#/runtime/this-firefox` を開く。
2. `一時的なアドオンを読み込む` を押す。
3. このフォルダーの `manifest.json` を選ぶ。
4. ツールバーの `MaskWord` から非表示ワードとハイライトワードを1行ずつ保存する。
5. `https://x.com/` を開く。

## 仕様

- 設定した言葉と反応数のしきい値は `browser.storage.local` に保存されます。
- 設定画面の `ON` / `OFF` ボタンで、非表示とハイライト機能全体を切り替えられます。
- FirefoxのUI言語に応じて、日本語と英語の表示に切り替わります。
- 拡張機能とツールバーには `icons/maskword-*.png` をアイコンとして表示します。
- 大文字小文字は区別せず、本文に部分一致した投稿やメッセージを非表示にします。
- ハイライトワードは、投稿やメッセージ内の一致した文字だけを黄色で強調します。
- 非表示ワードとハイライトワードの両方に一致した投稿やメッセージは非表示を優先します。
- リポスト数またはいいね数が設定した値以上の投稿を非表示にします。しきい値が空欄または0の場合、その条件は無効です。
- Xの画面は動的に更新されるため、DOMの追加を監視して後から表示された投稿も処理します。
