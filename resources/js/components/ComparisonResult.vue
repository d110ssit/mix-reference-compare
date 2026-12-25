<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { ApiError, fetchAudio, fetchComparison, type ComparisonDetail, type TrackType } from '../api/comparisons';
import PageShell from './PageShell.vue';
import ResultView from './ResultView.vue';

const props = defineProps<{ id: string }>();

const POLL_MS = 2000;

const comparison = ref<ComparisonDetail | null>(null);
const notFound = ref(false);
const retrying = ref(false);
const aborter = new AbortController();
let timer: number | undefined;

function loadAudio(type: TrackType, signal: AbortSignal): Promise<Blob> {
    return fetchAudio(props.id, type, signal);
}

async function load(): Promise<void> {
    try {
        comparison.value = await fetchComparison(props.id, aborter.signal);
        retrying.value = false;
    } catch (error) {
        if (aborter.signal.aborted) {
            return;
        }

        if (error instanceof ApiError && error.status === 404) {
            notFound.value = true;

            return;
        }

        // 解析はサーバーで続いているので、一時的な失敗ではやめない
        retrying.value = true;
    }

    const status = comparison.value?.status;

    if (status !== 'completed' && status !== 'failed') {
        // 返事が遅いときに重ならないよう、受け取ってから次を予約する
        timer = window.setTimeout(load, POLL_MS);
    }
}

onMounted(load);
onUnmounted(() => {
    aborter.abort();
    clearTimeout(timer);
});
</script>

<template>
    <ResultView
        v-if="comparison?.status === 'completed'"
        :load-audio="loadAudio"
        :tracks="comparison.tracks"
        :alignment="comparison.alignment"
    >
        <template #actions><slot name="actions" /></template>
    </ResultView>

    <PageShell v-else>
        <template #actions><slot name="actions" /></template>
        <div class="mt-[12vh]">
            <p v-if="notFound" class="alert text-lg font-bold" role="alert">この比較は見つかりません。URLを確認してください。</p>

            <div v-else-if="comparison?.status === 'failed'" class="alert" role="alert">
                <p class="text-2xl font-bold">解析に失敗しました</p>
                <p class="mt-2 break-all text-ink">{{ comparison.error_message }}</p>
            </div>

            <div v-else role="status">
                <p v-if="comparison?.status === 'uploading'">まだ2曲そろっていません。</p>
                <template v-else-if="comparison">
                    <p class="text-2xl font-bold">2曲を解析しています</p>
                    <p class="mt-2 text-sub">終わると、自動で結果に切り替わります。長い曲では1分ほどかかります。</p>
                </template>
                <p v-else>読み込んでいます…</p>
                <p v-if="retrying" class="alert mt-4">状態を確認できません。自動でもう一度試します。</p>
            </div>
        </div>
    </PageShell>
</template>
