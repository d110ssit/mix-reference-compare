<!DOCTYPE html>
<html lang="ja">
<head>
    @include('head')
    @vite('resources/css/app.css')
</head>
<body>
    <main class="flex min-h-dvh flex-col">
        <header class="flex min-h-13 items-center justify-between gap-6 border-b border-line px-4 md:px-7">
            <h1 class="font-bold">MIXリファレンス比較</h1>
            <a href="/" class="button inline-flex items-center border-ink px-3">最初の画面へ</a>
        </header>
        <div class="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 md:px-7">
            <div class="mt-[12vh]">
                <p class="alert text-lg font-bold">ページが見つかりません。</p>
            </div>
        </div>
    </main>
</body>
</html>
