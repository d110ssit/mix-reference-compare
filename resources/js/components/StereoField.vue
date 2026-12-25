<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue';
import type { TrackType } from '../api/comparisons';
import { useSize } from '../charts/useSize';

const props = defineProps<{
    read: () => [Float32Array, Float32Array] | null;
    playing: boolean;
    type: TrackType;
    targetLufs: number;
}>();

const POINTS = 512;
const DOT_PX = 1.5;
const TRAIL_MS = 90;
// この音量の曲で、点が円の中にほどよく広がる大きさにする
const VIEW_LUFS = -14;
const ZOOM = 0.9;

const box = ref<HTMLElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const size = useSize(box);
let color = '';
let frame = 0;
let last = 0;

function draw(now: number): void {
    const context = canvas.value?.getContext('2d');
    const waves = props.read();
    frame = requestAnimationFrame(draw);

    if (!context || waves === null) {
        return;
    }

    const side = context.canvas.width;
    // 前の点を少しずつ消し、短い残像にする。画面の書き換えの速さが違っても、同じ長さで消える
    context.globalCompositeOperation = 'destination-out';
    context.globalAlpha = 1 - Math.exp(-(now - last) / TRAIL_MS);
    context.fillRect(0, 0, side, side);
    context.globalCompositeOperation = 'source-over';
    context.globalAlpha = 0.8;
    context.fillStyle = color;
    last = now;

    const [left, right] = waves;
    const radius = side / 2;
    const scale = radius * ZOOM * 10 ** ((VIEW_LUFS - props.targetLufs) / 20);
    const dot = DOT_PX * devicePixelRatio;

    for (let i = left.length - POINTS * 2; i < left.length; i += 2) {
        // 左右が同じ音は縦の線、左右で違う音ほど横に広がる
        const x = (right[i] - left[i]) * scale;
        const y = -(left[i] + right[i]) * scale;
        const shrink = Math.min(1, (radius - dot) / Math.max(1, Math.hypot(x, y)));
        context.fillRect(radius + x * shrink - dot / 2, radius + y * shrink - dot / 2, dot, dot);
    }
}

function stop(): void {
    cancelAnimationFrame(frame);
    canvas.value?.getContext('2d')?.clearRect(0, 0, canvas.value.width, canvas.value.height);
}

watch(
    () => props.playing,
    (playing) => {
        stop();

        if (playing) {
            last = performance.now();
            frame = requestAnimationFrame(draw);
        }
    },
);
watch(
    [() => props.type, canvas],
    () => {
        if (canvas.value) {
            color = getComputedStyle(canvas.value).color;
        }
    },
    { flush: 'post' },
);
watch(
    () => size.width,
    (width) => {
        if (canvas.value) {
            canvas.value.width = canvas.value.height = Math.round(width * devicePixelRatio);
        }
    },
);
onUnmounted(() => cancelAnimationFrame(frame));
</script>

<template>
    <div
        ref="box"
        class="relative aspect-square overflow-hidden"
        role="img"
        aria-label="左右の広がり。再生中の音を点で表し、横に広いほどステレオです"
    >
        <span class="absolute inset-y-0 left-1/2 w-px bg-line"></span>
        <span class="absolute inset-x-0 top-1/2 h-px bg-line"></span>
        <canvas ref="canvas" class="absolute inset-0 size-full" :style="{ color: `var(--color-${type})` }"></canvas>
    </div>
</template>
