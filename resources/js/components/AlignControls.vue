<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import type { Alignment } from '../api/comparisons';
import type { Player } from '../audio/usePlayer';
import { signed } from '../format';
import HintLabel from './HintLabel.vue';

const props = defineProps<{ alignment: Alignment | null; player: Player }>();

// これ以下は、別の曲どうしの可能性が高い
const MIN_CONFIDENCE = 7;
// 別の曲どうしでも7を超えることがあるため、案内の基準は高くする
const GUIDE_CONFIDENCE = 12;
// 画面で動かせる最小の幅(秒)。これより小さいずれは、そろっているとみなす
const MIN_OFFSET = 0.001;
const STEPS_MS = [-10, -1, 1, 10];

const { starts, shift, ready, move, setShift } = props.player;
const message = ref<string | null>(null);
const messageBox = ref<HTMLElement | null>(null);
const moved = ref(false);

const needsAlign = computed(
    () =>
        ready.value &&
        !moved.value &&
        props.alignment !== null &&
        props.alignment.confidence > GUIDE_CONFIDENCE &&
        Math.abs(props.alignment.offset) >= MIN_OFFSET,
);

// ドラッグで動かした位置には端数があるため、画面で動かせる幅に丸めて比べる
function isAligned(offset: number): boolean {
    return Math.abs(shift.value + offset) < MIN_OFFSET / 2;
}

async function alignAutomatically(): Promise<void> {
    if (props.alignment === null) {
        message.value = '自動ではそろえられません。手動で動かせます。';
    } else if (props.alignment.confidence <= MIN_CONFIDENCE) {
        message.value = '一致する位置が見つかりませんでした。';
    } else if (isAligned(props.alignment.offset)) {
        message.value = 'もうそろっています。';
    } else {
        message.value = null;
        setShift(-props.alignment.offset);
    }

    if (message.value !== null) {
        await nextTick();
        // スマホでは、下に固定した再生ボタンに隠れることがあるため
        messageBox.value?.scrollIntoView({ block: 'nearest' });
    }
}

function nudge(ms: number): void {
    move('reference', starts.reference + ms / 1000);
}

watch(shift, () => {
    message.value = null;
    moved.value = true;
});
</script>

<template>
    <!-- 時刻や拡大のボタンと同じ並びに置くため、箱を作らない -->
    <div class="contents" role="group" aria-label="2曲の位置合わせ">
        <!-- 桁が増えると行が折り返し、ドラッグ中に画面が動くため、いちばん長い値の幅を取る -->
        <p class="whitespace-nowrap max-md:col-span-2 max-md:text-right md:ml-auto md:min-w-37 md:text-right">
            <HintLabel note="自分のMIXを基準にした、お手本のMIXの位置。+なら遅い" side="right">
                <span class="text-sub">ずれ</span>
            </HintLabel>
            <span class="num ml-2 font-bold">{{ signed(shift * 1000) }} ms</span>
        </p>
        <div class="flex max-md:order-2 max-md:col-span-4">
            <button
                v-for="ms in STEPS_MS"
                :key="ms"
                type="button"
                class="num button min-w-9.5 px-0! max-md:flex-1"
                :aria-label="`お手本のMIXを${Math.abs(ms)}ミリ秒${ms > 0 ? '遅らせる' : '早める'}`"
                :disabled="!ready"
                @click="nudge(ms)"
            >
                {{ signed(ms, 0) }}
            </button>
        </div>
        <div class="relative max-md:order-1 max-md:col-span-4">
            <p
                v-if="needsAlign"
                class="relative bg-ink px-3 py-2 text-sm text-backdrop after:absolute after:top-full after:left-1/2 after:-ml-1.5 after:border-6 after:border-transparent after:border-t-ink max-md:mb-2.5 max-md:text-center md:absolute md:right-1/2 md:bottom-full md:z-10 md:mb-2.5 md:translate-x-1/2 md:whitespace-nowrap"
            >
                まずは自動でそろえてください
            </p>
            <button
                type="button"
                class="button border-ink font-bold max-md:w-full max-md:text-base"
                :disabled="!ready"
                @click="alignAutomatically"
            >
                自動でそろえる
            </button>
        </div>
        <button
            type="button"
            class="button max-md:order-4 max-md:px-0"
            :disabled="!ready || (starts.mix === 0 && starts.reference === 0)"
            @click="setShift(0)"
        >
            元に戻す
        </button>
        <!-- 行を増やすと1280×720に収まらないため、PCでは上に重ねて出す -->
        <p
            ref="messageBox"
            class="bg-ink px-3 py-1.5 text-sm text-backdrop max-md:order-1 max-md:col-span-4 max-md:scroll-mb-20 md:absolute md:right-0 md:bottom-full md:mb-1"
            :class="message ? '' : 'hidden'"
            role="status"
        >
            {{ message }}
        </p>
    </div>
</template>
