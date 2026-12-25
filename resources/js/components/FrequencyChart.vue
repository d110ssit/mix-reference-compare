<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import type { Analysis } from '../api/comparisons';
import { TRACK_LABELS, type Player } from '../audio/usePlayer';
import { fillBetween, type Point } from '../charts/between';
import { freqAtRatio, freqLabel, ratioOfFreq } from '../charts/frequencyAxis';
import { useSize } from '../charts/useSize';
import HintLabel from './HintLabel.vue';
import LiveSpectrum from './LiveSpectrum.vue';

const props = defineProps<{ mix: Analysis; reference: Analysis; player: Player }>();

const TOP = 20;
const AXIS_H = 30;
// 2本の差を大きく見せるため、これより小さい音は枠の下で切る
const FLOOR_DB = -80;
const HEADROOM_DB = 10;
const LEVEL_STEP_DB = 10;
const FREQS = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
const FEW_FREQS = [100, 1000, 10000];

const uid = useId();
const box = ref<HTMLElement | null>(null);
const size = useSize(box);
const width = computed(() => size.width);
const height = computed(() => size.height);
const hover = ref<number | null>(null);

const bottom = computed(() => Math.max(TOP, height.value - AXIS_H));
const isNarrow = computed(() => width.value < 768);
const labelLeft = computed(() => (isNarrow.value ? 16 : 28));
// 狭い画面では、線が目盛りの数字に重なって読めないため
const plotLeft = computed(() => (isNarrow.value ? 44 : 0));

const last = computed(() => props.mix.curve.length - 1);
const labeledFreqs = computed(() => (width.value < 560 ? FEW_FREQS : FREQS));
// 今鳴っている音は、曲全体の平均より10dB近く上がることがあるため、その分を空けておく
const max = computed(() => Math.max(...props.mix.curve, ...props.reference.curve, FLOOR_DB + 20) + HEADROOM_DB);
const levels = computed(() => {
    const count = Math.floor((max.value - FLOOR_DB) / LEVEL_STEP_DB) + 1;

    return Array.from({ length: count }, (_, i) => FLOOR_DB + i * LEVEL_STEP_DB).reverse();
});

function xOfRatio(ratio: number): number {
    return plotLeft.value + ratio * (width.value - plotLeft.value);
}

function xOfIndex(index: number): number {
    return xOfRatio(index / last.value);
}

function xOfFreq(freq: number): number {
    return xOfRatio(ratioOfFreq(freq));
}

function y(db: number): number {
    return TOP + (Math.max(0, max.value - db) / (max.value - FLOOR_DB)) * (bottom.value - TOP);
}

function toPoints(curve: number[]): Point[] {
    return curve.map((db, i) => ({ x: xOfIndex(i), y: y(db) }));
}

function toLine(points: Point[]): string {
    return points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
}

const mixPoints = computed(() => toPoints(props.mix.curve));
const referencePoints = computed(() => toPoints(props.reference.curve));
const between = computed(() => fillBetween(mixPoints.value, referencePoints.value));

const readout = computed(() =>
    hover.value === null
        ? null
        : {
              freq: freqLabel(freqAtRatio(hover.value / last.value)),
              mix: props.mix.curve[hover.value].toFixed(1),
              reference: props.reference.curve[hover.value].toFixed(1),
          },
);

function onMove(event: PointerEvent): void {
    const { left } = (event.currentTarget as SVGElement).getBoundingClientRect();
    const ratio = (event.clientX - left - plotLeft.value) / (width.value - plotLeft.value);
    hover.value = Math.max(0, Math.min(last.value, Math.round(ratio * last.value)));
}
</script>

<template>
    <section class="flex flex-col" aria-label="周波数カーブ">
        <div ref="box" class="relative h-60 md:h-auto md:min-h-75 md:flex-1">
            <svg
                v-if="width > 0"
                :width="width"
                :height="height"
                class="absolute inset-0 touch-pan-y"
                role="img"
                aria-label="2曲の周波数カーブ"
                @pointermove="onMove"
                @pointerleave="hover = null"
            >
                <defs>
                    <clipPath :id="uid"><rect :width="width" :height="bottom" /></clipPath>
                </defs>
                <g stroke="var(--color-grid)">
                    <line v-for="db in levels" :key="db" x1="0" :x2="width" :y1="y(db)" :y2="y(db)" />
                    <line v-for="freq in FREQS" :key="freq" :x1="xOfFreq(freq)" :x2="xOfFreq(freq)" :y1="TOP" :y2="bottom" />
                </g>
                <g :clip-path="`url(#${uid})`">
                    <!-- 枠より下の点で形が裏返らないよう、枠のずっと下で閉じる -->
                    <LiveSpectrum :player="player" :x="xOfRatio" :y="y" :bottom="height * 20" />
                    <path :d="between.aAbove" fill="var(--color-sub)" opacity="0.5" />
                    <path :d="between.bAbove" fill="var(--color-reference)" />
                    <g fill="none" stroke-linejoin="round">
                        <polyline :points="toLine(referencePoints)" stroke="var(--color-reference)" stroke-width="1.5" />
                        <polyline :points="toLine(mixPoints)" stroke="var(--color-mix)" stroke-width="2" />
                    </g>
                </g>
                <line
                    v-if="hover !== null"
                    :x1="xOfIndex(hover)"
                    :x2="xOfIndex(hover)"
                    :y1="TOP"
                    :y2="bottom"
                    stroke="var(--color-ink)"
                />
                <g class="num halo" fill="var(--color-sub)" font-size="13">
                    <text v-for="db in levels" :key="db" :x="labelLeft" :y="y(db) - 4">{{ db }}</text>
                    <text
                        v-for="freq in labeledFreqs"
                        :key="freq"
                        :x="xOfFreq(freq)"
                        :y="height - 10"
                        text-anchor="middle"
                    >
                        {{ freqLabel(freq) }}
                    </text>
                </g>
            </svg>

            <div class="absolute top-3 right-4 text-sm font-bold md:right-7">
                <HintLabel
                    side="right"
                    below
                    note="線は曲全体の平均、薄い影は今鳴っている音。左ほど低い音、上ほど大きい音です。2曲の音量をそろえ、高い音ほど持ち上げて表示しています(4.5dB/oct)。"
                >
                    <span class="mr-5">{{ TRACK_LABELS.mix }}</span>
                    <span class="text-vermilion-text">{{ TRACK_LABELS.reference }}</span>
                </HintLabel>
            </div>
            <p
                v-if="readout"
                class="pointer-events-none absolute top-3 bg-backdrop text-[13px] max-md:inset-x-0 max-md:px-4 max-md:leading-6 md:right-60"
            >
                <span class="num">{{ readout.freq }}</span>Hz {{ TRACK_LABELS.mix }} <span class="num">{{ readout.mix }}</span>
                <span class="ml-2 text-vermilion-text">{{ TRACK_LABELS.reference }}</span> <span class="num">{{ readout.reference }}</span>
            </p>
        </div>
    </section>
</template>

<style scoped>
/* 曲線と重なっても読めるよう、文字の縁を背景の色で囲む */
.halo {
    paint-order: stroke;
    stroke: var(--color-backdrop);
    stroke-width: 3px;
    stroke-linejoin: round;
}
</style>
