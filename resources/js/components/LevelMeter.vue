<script setup lang="ts">
import { onUnmounted, reactive, watch } from 'vue';
import type { TrackType } from '../api/comparisons';

const props = defineProps<{
    read: () => [number, number];
    playing: boolean;
    type: TrackType;
}>();

const FLOOR_DB = -48;
const FALL_DB_PER_SECOND = 40;
const HOLD_MS = 1200;

const channels = reactive([
    { name: 'L', level: FLOOR_DB, peak: FLOOR_DB, peakAt: 0 },
    { name: 'R', level: FLOOR_DB, peak: FLOOR_DB, peakAt: 0 },
]);
let frame = 0;
let last = 0;

function percent(db: number): number {
    return Math.max(0, Math.min(100, (1 - db / FLOOR_DB) * 100));
}

function draw(now: number): void {
    const fall = (Math.min(100, now - last) / 1000) * FALL_DB_PER_SECOND;
    const values = props.read();
    last = now;

    channels.forEach((channel, i) => {
        const db = Math.max(FLOOR_DB, 20 * Math.log10(Math.max(values[i], 1e-6)));
        // 上がるときはすぐ、下がるときはゆっくり動かし、目で追えるようにする
        channel.level = Math.max(db, channel.level - fall, FLOOR_DB);

        if (channel.level >= channel.peak || now - channel.peakAt > HOLD_MS) {
            channel.peak = channel.level;
            channel.peakAt = now;
        }
    });

    // 停止しても、下がりきるまでは描く
    if (props.playing || channels.some((channel) => channel.peak > FLOOR_DB)) {
        frame = requestAnimationFrame(draw);
    }
}

watch(
    () => props.playing,
    (playing) => {
        if (playing) {
            cancelAnimationFrame(frame);
            last = performance.now();
            frame = requestAnimationFrame(draw);
        }
    },
);
onUnmounted(() => cancelAnimationFrame(frame));
</script>

<template>
    <div class="space-y-1 text-xs text-sub" aria-hidden="true">
        <div v-for="channel in channels" :key="channel.name" class="flex items-center gap-1.5">
            <span class="w-2">{{ channel.name }}</span>
            <span class="relative h-3 flex-1 overflow-hidden bg-grid">
                <span
                    class="absolute inset-y-0 left-0"
                    :style="{ background: `var(--color-${type})`, width: `${percent(channel.level)}%` }"
                ></span>
                <!-- 棒と見分けられるよう、もう一方の曲の色を使う -->
                <span
                    v-if="channel.peak > FLOOR_DB"
                    class="absolute inset-y-0 w-0.5 -translate-x-full"
                    :style="{
                        background: `var(--color-${type === 'mix' ? 'reference' : 'mix'})`,
                        left: `${percent(channel.peak)}%`,
                    }"
                ></span>
            </span>
        </div>
        <div class="num ml-3.5 flex justify-between leading-none">
            <span>{{ FLOOR_DB }}</span>
            <span>0</span>
        </div>
    </div>
</template>
