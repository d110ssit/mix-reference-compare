<script setup lang="ts">
import { onUnmounted, ref, useId, watch } from 'vue';

withDefaults(defineProps<{ note: string; side?: 'left' | 'right'; below?: boolean }>(), { side: 'left' });

const id = useId();
const root = ref<HTMLElement | null>(null);
const open = ref(false);

// iPhoneではボタンを押しても選択されず、blurが来ないため、外を押したことで閉じる
function closeOutside(event: PointerEvent): void {
    if (!root.value?.contains(event.target as Node)) {
        open.value = false;
    }
}

function onHover(event: PointerEvent, over: boolean): void {
    if (event.pointerType === 'mouse') {
        open.value = over;
    }
}

watch(open, (now) =>
    now ? document.addEventListener('pointerdown', closeOutside) : document.removeEventListener('pointerdown', closeOutside),
);
onUnmounted(() => document.removeEventListener('pointerdown', closeOutside));
</script>

<template>
    <span
        ref="root"
        class="relative inline-block"
        @pointerenter="onHover($event, true)"
        @pointerleave="onHover($event, false)"
    >
        <button
            type="button"
            data-hint
            class="cursor-help text-left max-md:after:absolute max-md:after:-inset-x-3 max-md:after:-inset-y-3.5"
            :aria-describedby="id"
            @click="open = true"
            @focus="open = true"
            @blur="open = false"
            @keydown.esc="open = false"
        >
            <slot />
        </button>
        <span
            v-show="open"
            :id="id"
            role="tooltip"
            class="absolute z-30 w-max max-w-64 bg-ink px-3 py-2 text-left text-sm font-normal whitespace-normal text-backdrop"
            :class="[side === 'left' ? 'left-0' : 'right-0', below ? 'top-full mt-1' : 'bottom-full mb-1']"
        >
            {{ note }}
        </span>
    </span>
</template>
