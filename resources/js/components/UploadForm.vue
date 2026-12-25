<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { ApiError, createComparison, FileChangedError, uploadTrack, type TrackType } from '../api/comparisons';
import { TRACK_LABELS, TRACK_TYPES } from '../audio/usePlayer';
import TrackInput from './TrackInput.vue';

interface TrackState {
    type: TrackType;
    label: string;
    file: File | null;
    progress: number | null;
    done: boolean;
    error: string | null;
}

const emit = defineEmits<{ received: [comparisonId: string] }>();

const MAX_BYTES = 200 * 1024 * 1024;

function newTracks(): TrackState[] {
    return TRACK_TYPES.map((type) => ({
        type,
        label: TRACK_LABELS[type],
        file: null,
        progress: null,
        done: false,
        error: null,
    }));
}

const tracks = ref<TrackState[]>(newTracks());
const comparisonId = ref<string | null>(null);
const formError = ref<string | null>(null);
const sending = ref(false);
const retrying = ref(false);
// 同じ比較には、もう送れない状態
const mustRestart = ref(false);
const aborter = new AbortController();

const canSend = computed(
    () => !sending.value && !mustRestart.value && tracks.value.every((track) => track.file !== null),
);

function select(track: TrackState, files: File[]): void {
    const [file] = files;
    track.done = false;
    track.file = null;

    if (files.length > 1) {
        track.error = '1曲ずつ選んでください。';
    } else if (!/\.(wav|mp3|flac|m4a)$/i.test(file.name)) {
        track.error = 'WAV、MP3、FLAC、M4Aのファイルを選んでください。';
    } else if (file.size > MAX_BYTES) {
        track.error = 'ファイルは200MB以下にしてください。';
    } else {
        track.error = null;
        track.file = file;
    }
}

async function send(): Promise<void> {
    sending.value = true;
    formError.value = null;

    try {
        comparisonId.value ??= (await createComparison()).id;

        for (const track of tracks.value) {
            // 返事を待つ間に画面を離れたら、次を送り始めない
            if (aborter.signal.aborted) {
                return;
            }

            // 再送のとき、成功した曲は送り直さない
            if (!track.done && !(await sendTrack(comparisonId.value, track))) {
                return;
            }
        }
    } catch (error) {
        formError.value = messageOf(error);
        retrying.value = true;
    } finally {
        sending.value = false;
    }
}

async function sendTrack(id: string, track: TrackState): Promise<boolean> {
    if (track.file === null) {
        return false;
    }

    track.error = null;
    track.progress = 0;

    try {
        const comparison = await uploadTrack(
            id,
            track.type,
            track.file,
            (percent) => {
                track.progress = percent;
            },
            aborter.signal,
        );
        track.done = true;

        if (comparison.status === 'received') {
            emit('received', comparison.id);
        }

        return true;
    } catch (error) {
        const status = error instanceof ApiError ? error.status : null;

        // 送信は成功し、返事だけが届かなかったときに起きる。解析は進んでいる
        if (status === 409) {
            emit('received', id);

            return false;
        }

        track.error = messageOf(error);
        retrying.value = true;
        mustRestart.value = status === 404;

        // 同じファイルを送っても必ず失敗するので、選び直してもらう
        if (status === 413 || status === 422 || error instanceof FileChangedError) {
            track.file = null;
        }

        return false;
    } finally {
        track.progress = null;
    }
}

function messageOf(error: unknown): string {
    if (error instanceof ApiError || error instanceof FileChangedError) {
        return error.message;
    }

    return '予期しない問題が起きました。再送してください。';
}

function restart(): void {
    tracks.value = newTracks();
    comparisonId.value = null;
    formError.value = null;
    retrying.value = false;
    mustRestart.value = false;
}

// ファイルを置く枠の外に落とすと、ブラウザがそのファイルを開いてしまうため
function ignoreDrop(event: DragEvent): void {
    event.preventDefault();

    if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'none';
    }
}

onMounted(() => {
    addEventListener('dragover', ignoreDrop);
    addEventListener('drop', ignoreDrop);
});
onUnmounted(() => {
    aborter.abort();
    removeEventListener('dragover', ignoreDrop);
    removeEventListener('drop', ignoreDrop);
});
</script>

<template>
    <form class="flex flex-1 flex-col justify-center py-8" @submit.prevent="send">
        <p class="text-2xl leading-snug font-bold [word-break:auto-phrase]">
            自分のMIXとお手本のMIXを並べて、音量や周波数の違いを目と耳で確かめられます。
        </p>

        <div class="mt-8 grid gap-6 md:grid-cols-2">
            <TrackInput
                v-for="track in tracks"
                :key="track.type"
                :label="track.label"
                :file-name="track.file?.name ?? null"
                :progress="track.progress"
                :done="track.done"
                :error="track.error"
                :disabled="sending || mustRestart"
                @select="select(track, $event)"
            />
        </div>

        <p v-if="formError" class="alert mt-4" role="alert">{{ formError }}</p>

        <div class="mt-5 flex flex-wrap items-center justify-between gap-4">
            <p class="text-sm text-sub">WAV、MP3、FLAC、M4A。1曲200MB、15分まで。</p>
            <button v-if="mustRestart" type="button" class="button h-12 border-ink px-6 text-base font-bold max-md:w-full" @click="restart">
                最初からやり直す
            </button>
            <button
                v-else
                type="submit"
                class="h-12 min-w-44 bg-ink px-6 font-bold text-backdrop hover:bg-sub disabled:cursor-not-allowed disabled:bg-grid disabled:text-sub max-md:w-full"
                :disabled="!canSend"
            >
                {{ sending ? '送信中…' : retrying ? '再送' : '送って比べる' }}
            </button>
        </div>
    </form>
</template>
