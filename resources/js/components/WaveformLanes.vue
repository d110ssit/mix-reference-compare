<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { AnalyzedTracks, TrackType } from '../api/comparisons';
import { TRACK_LABELS, TRACK_TYPES, type Player } from '../audio/usePlayer';
import type { Timeline } from '../audio/useTimeline';
import type { Range } from '../audio/waveform';
import { timeTicks } from '../charts/timeAxis';
import { useSize } from '../charts/useSize';

const props = defineProps<{
    tracks: AnalyzedTracks;
    player: Player;
    timeline: Timeline;
    clock: (seconds: number) => string;
}>();

const SKIP_SECONDS = 5;
const DRAG_THRESHOLD_PX = 4;
const FINE_SCALE = 0.1;
const FILL = 0.9;
const TICK_SPACING_PX = 80;
const LABEL_WIDTH_PX = 56;
// 1回に動く量は100pxまでなので、拡大は1回で約1.6倍までになる
const WHEEL_ZOOM = 0.005;
// 動いた量を、pxではなく行の数で伝えるブラウザがあるため
const WHEEL_LINE_PX = 33;

const { durations, starts, active, playhead, position, ready, error, gain, seek, seekPlayhead, move, waveform } =
    props.player;
const { view, isWhole, zoom, pan, reveal, hold, release } = props.timeline;

interface Press {
    // 2本目の指の動きで、曲がずれないようにする
    pointerId: number;
    type: TrackType;
    startX: number;
    startY: number;
    lastX: number;
    dragging: boolean;
    // 端で止まっても、戻したときに指とずれないよう、制限する前の位置を持つ
    position: number;
    width: number;
}

const press = ref<Press | null>(null);
const surface = ref<HTMLElement | null>(null);
const canvases = ref<HTMLCanvasElement[]>([]);
const size = useSize(surface);

const ticks = computed(() =>
    ready.value ? timeTicks(view.value.start, view.value.length, size.width, TICK_SPACING_PX) : [],
);

// 圧縮した試聴用の音は、解析した音より山が高くなることがあるため、描く音そのもので測る
function peak(type: TrackType): number {
    const range = ready.value ? waveform(type)?.range(0, durations[type]) : null;

    return range ? Math.max(-range[0], range[1]) : Math.max(...props.tracks[type].analysis.waveform);
}

// 2曲の大小の関係を保つため、同じ倍率をかける
const heightScale = computed(() => {
    const loudest = Math.max(...TRACK_TYPES.map((type) => peak(type) * gain(type)));

    return loudest > 0 ? FILL / loudest : 0;
});

function percent(seconds: number): string {
    return `${(seconds / view.value.length) * 100}%`;
}

function rangeAt(type: TrackType, x: number, width: number): Range | null {
    const loaded = waveform(type);

    if (ready.value && loaded) {
        const at = (column: number) => view.value.start + (column / width) * view.value.length - starts[type];

        return loaded.range(at(x), at(x + 1));
    }

    // 音を読み込むまでは、サーバーが作った粗い波形を見せる
    const levels = props.tracks[type].analysis.waveform;
    const level = levels[Math.floor((x / width) * levels.length)];

    return [-level, level];
}

function draw(type: TrackType, canvas: HTMLCanvasElement): void {
    const width = Math.round(canvas.clientWidth * devicePixelRatio);
    const height = Math.round(canvas.clientHeight * devicePixelRatio);
    const context = canvas.getContext('2d');

    if (context === null || width === 0 || height === 0) {
        return;
    }

    canvas.width = width;
    canvas.height = height;
    context.fillStyle = getComputedStyle(canvas).color;

    const middle = height / 2;
    const scale = middle * heightScale.value * gain(type);
    let previous: Range | null = null;

    for (let x = 0; x < width; x++) {
        const range = rangeAt(type, x, width);

        if (range !== null) {
            // 細かく拡大すると列の間が切れるため、前の列とつなぐ
            const low = previous ? Math.min(range[0], previous[1]) : range[0];
            const high = previous ? Math.max(range[1], previous[0]) : range[1];
            const thickness = Math.max(devicePixelRatio, (high - low) * scale);
            context.fillRect(x, middle - ((high + low) / 2) * scale - thickness / 2, 1, thickness);
        }

        previous = range;
    }
}

function drawAll(): void {
    canvases.value.forEach((canvas, i) => draw(TRACK_TYPES[i], canvas));
}

onMounted(drawAll);
watch([view, () => starts.mix, () => starts.reference, () => size.width, () => size.height, ready], drawAll, {
    flush: 'post',
});

function timeAt(clientX: number): number {
    const { left, width } = surface.value!.getBoundingClientRect();

    return view.value.start + ((clientX - left) / width) * view.value.length;
}

function onWheel(event: WheelEvent): void {
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : WHEEL_LINE_PX;

    if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const delta = Math.max(-100, Math.min(100, event.deltaY * unit));
        zoom(Math.exp(-delta * WHEEL_ZOOM), timeAt(event.clientX));
    } else if (!isWhole.value) {
        // 全体表示では動かす先がないので、ページのスクロールに任せる
        event.preventDefault();
        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        pan(((delta * unit) / size.width) * view.value.length);
    }
}

function onPointerDown(event: PointerEvent, type: TrackType): void {
    if (!ready.value || event.button !== 0 || !event.isPrimary) {
        return;
    }

    const lane = event.currentTarget as HTMLElement;
    lane.setPointerCapture(event.pointerId);
    hold();
    press.value = {
        pointerId: event.pointerId,
        type,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        dragging: false,
        position: starts[type],
        width: lane.getBoundingClientRect().width,
    };
}

function onPointerMove(event: PointerEvent): void {
    const now = press.value;

    if (now === null || event.pointerId !== now.pointerId) {
        return;
    }

    // スマホで縦になぞり始めたときに、曲が動かないようにする
    const across = Math.abs(event.clientX - now.startX);
    const vertical = event.pointerType === 'touch' && Math.abs(event.clientY - now.startY) >= across;
    now.dragging ||= across >= DRAG_THRESHOLD_PX && !vertical;

    if (now.dragging) {
        const seconds = ((event.clientX - now.lastX) / now.width) * view.value.length;
        now.position += seconds * (event.shiftKey ? FINE_SCALE : 1);
        now.lastX = event.clientX;
        move(now.type, now.position);
    }
}

function onPointerUp(event: PointerEvent): void {
    const now = press.value;

    if (now?.pointerId === event.pointerId && !now.dragging) {
        seekPlayhead(timeAt(event.clientX));
    }

    cancelPress(event);
}

function cancelPress(event: PointerEvent): void {
    if (press.value?.pointerId === event.pointerId) {
        press.value = null;
        release();
    }
}

function seekByKey(seconds: number): void {
    seek(seconds);
    reveal();
}
</script>

<template>
    <div
        class="relative h-34 overflow-hidden md:h-32 md:[@media(min-height:900px)]:h-44 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink"
        title="クリックで再生位置の移動、ドラッグで曲をずらす(Shiftで細かく)、Ctrl+ホイールで拡大、ホイールで左右に移動"
        @wheel="onWheel"
    >
        <div ref="surface" class="flex h-full flex-col">
            <div class="num h-4 shrink-0 text-xs leading-4 text-sub select-none" aria-hidden="true">
                <div
                    v-for="tick in ticks"
                    :key="tick.time"
                    class="pointer-events-none absolute inset-y-0 border-l border-grid pl-1 whitespace-nowrap"
                    :style="{ left: percent(tick.time - view.start) }"
                >
                    <span v-if="((tick.time - view.start) / view.length) * size.width < size.width - LABEL_WIDTH_PX">
                        {{ tick.label }}
                    </span>
                </div>
            </div>
            <div
                v-for="type in TRACK_TYPES"
                :key="type"
                class="relative min-h-0 flex-1 touch-pan-y select-none last:border-t last:border-line"
                :class="ready ? (press?.dragging ? 'cursor-grabbing' : 'cursor-pointer') : ''"
                :data-lane="type"
                @pointerdown="onPointerDown($event, type)"
                @pointermove="onPointerMove"
                @pointerup="onPointerUp"
                @pointercancel="cancelPress"
            >
                <canvas
                    ref="canvases"
                    class="absolute inset-0 size-full transition-opacity duration-100"
                    :class="active === type ? '' : 'opacity-35'"
                    :style="{ color: `var(--color-${type})` }"
                    role="img"
                    :aria-label="`${TRACK_LABELS[type]}の波形`"
                ></canvas>
            </div>
        </div>
        <div
            v-if="ready"
            class="pointer-events-none absolute inset-y-0 w-1 -translate-x-1/2 border-x border-backdrop bg-reference"
            :style="{ left: percent(playhead - view.start) }"
        ></div>
        <p v-else-if="!error" class="absolute top-0 left-2 text-xs leading-4 text-sub">音を読み込んでいます…</p>
        <!-- キーボードで再生位置を動かすためのもの。マウスの操作は波形が受け取る -->
        <input
            type="range"
            class="pointer-events-none absolute inset-0 size-full opacity-0"
            min="0"
            step="0.01"
            :max="durations[active]"
            :value="position"
            :disabled="!ready"
            aria-label="再生位置"
            :aria-valuetext="clock(position)"
            @input="seekByKey(Number(($event.target as HTMLInputElement).value))"
            @keydown.left.exact.prevent="seekByKey(position - SKIP_SECONDS)"
            @keydown.right.exact.prevent="seekByKey(position + SKIP_SECONDS)"
        />
    </div>
</template>
