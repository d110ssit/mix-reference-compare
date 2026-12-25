<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import ComparisonResult from './components/ComparisonResult.vue';
import PageShell from './components/PageShell.vue';
import UploadForm from './components/UploadForm.vue';

function idFromUrl(): string | null {
    return location.pathname.match(/^\/comparisons\/([^/]+)$/)?.[1] ?? null;
}

const comparisonId = ref(idFromUrl());

function open(id: string | null): void {
    history.pushState(null, '', id === null ? '/' : `/comparisons/${id}`);
    comparisonId.value = id;
}

// ブラウザの「戻る」「進む」に合わせる
function onPopState(): void {
    comparisonId.value = idFromUrl();
}

onMounted(() => addEventListener('popstate', onPopState));
onUnmounted(() => removeEventListener('popstate', onPopState));
</script>

<template>
    <main class="flex min-h-dvh flex-col">
        <PageShell v-if="comparisonId === null">
            <UploadForm @received="open" />
        </PageShell>
        <ComparisonResult v-else :id="comparisonId" :key="comparisonId">
            <template #actions>
                <button type="button" class="button border-ink px-3" @click="open(null)">別の曲を送る</button>
            </template>
        </ComparisonResult>
    </main>
</template>
