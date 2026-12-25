<template>
    <div class="flex flex-1 flex-col">
        <header class="flex min-h-13 items-center justify-between gap-6 border-b border-line px-4 md:px-7">
            <h1 class="font-bold">MIXリファレンス比較</h1>
            <slot name="actions" />
        </header>
        <div class="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 md:px-7"><slot /></div>
    </div>
</template>
