<script setup lang="ts">
import { ref } from 'vue';

const props = defineProps<{
    label: string;
    fileName: string | null;
    // 送信中だけ数字が入る
    progress: number | null;
    done: boolean;
    error: string | null;
    disabled: boolean;
}>();

const emit = defineEmits<{ select: [files: File[]] }>();

const over = ref(false);

function onChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = [...(input.files ?? [])];

    if (files.length > 0) {
        emit('select', files);
    }

    // 同じファイルを選び直しても、changeが起きるようにする
    input.value = '';
}

function onDragOver(event: DragEvent): void {
    if (event.dataTransfer) {
        event.dataTransfer.dropEffect = props.disabled ? 'none' : 'copy';
    }

    over.value = !props.disabled;
}

function onDragLeave(event: DragEvent): void {
    // 中の文字の上に移っただけのときは、離れたことにしない
    if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
        over.value = false;
    }
}

function onDrop(event: DragEvent): void {
    over.value = false;
    const files = [...(event.dataTransfer?.files ?? [])];

    if (!props.disabled && files.length > 0) {
        emit('select', files);
    }
}
</script>

<template>
    <section>
        <h2 class="text-lg font-bold">
            {{ label }}
        </h2>

        <label
            class="mt-2 flex h-36 md:h-[min(38vh,400px)] flex-col items-center justify-center gap-1 border px-4 text-center has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink"
            :class="[
                fileName || over ? 'border-ink' : 'border-dashed border-sub',
                over ? 'bg-grid' : '',
                disabled ? 'cursor-not-allowed' : 'cursor-pointer',
            ]"
            @dragover.prevent.stop="onDragOver"
            @dragleave="onDragLeave"
            @drop.prevent.stop="onDrop"
        >
            <template v-if="fileName">
                <span class="line-clamp-2 font-bold break-all">{{ fileName }}</span>
                <span v-if="!disabled" class="text-sm text-sub">選び直す</span>
            </template>
            <template v-else>
                <span class="font-bold">曲をここにドラッグ&ドロップ</span>
                <span class="text-sm text-sub">または、押してファイルを選ぶ</span>
            </template>
            <input
                type="file"
                class="sr-only"
                accept=".wav,.mp3,.flac,.m4a"
                :aria-label="fileName ? `${label}: ${fileName}。選び直す` : `${label}のファイルを選ぶ`"
                :disabled="disabled"
                @change="onChange"
            />
        </label>

        <div class="mt-3 min-h-6 text-sm">
            <div v-if="progress !== null" class="flex items-center gap-3">
                <span
                    class="h-2 flex-1 overflow-hidden bg-grid"
                    role="progressbar"
                    :aria-valuenow="progress"
                    :aria-label="`${label}の進み具合`"
                >
                    <span class="block h-full bg-ink" :style="{ width: `${progress}%` }"></span>
                </span>
                <!-- 送り終えても、サーバーが中身を調べる時間がある -->
                <span class="num">{{ progress < 100 ? `送信中 ${progress}%` : '確認中…' }}</span>
            </div>
            <p v-else-if="done">送信済み</p>
            <p v-if="error" class="alert" role="alert">{{ error }}</p>
        </div>
    </section>
</template>
