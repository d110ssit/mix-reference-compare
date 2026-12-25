<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import type { Alignment, AnalyzedTracks } from '../api/comparisons';
import { TRACK_LABELS, TRACK_TYPES, type Player } from '../audio/usePlayer';
import { useTimeline } from '../audio/useTimeline';
import { signed } from '../format';
import AlignControls from './AlignControls.vue';
import HintLabel from './HintLabel.vue';
import LevelMeter from './LevelMeter.vue';
import StereoField from './StereoField.vue';
import WaveformLanes from './WaveformLanes.vue';

const props = defineProps<{ tracks: AnalyzedTracks; alignment: Alignment | null; player: Player }>();

const BUTTON_ZOOM = 2;

const root = ref<HTMLElement | null>(null);
const { durations, active, playing, position, error, ready, targetLufs, gainDb, toggle, switchTo, peaks, samples } =
    props.player;
const timeline = useTimeline(props.player);
const { isWhole, zoom, showAll } = timeline;

function clock(seconds: number): string {
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

// Spaceで動く、プレーヤーの外のボタンの操作は奪わない。用語の説明は選ぶだけで開くので、再生に使う
function isOurSpace(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement;

    return event.code === 'Space' && (root.value?.contains(target) || target.closest('button:not([data-hint]), a') === null);
}

function onKeydown(event: KeyboardEvent): void {
    const typing = (event.target as HTMLElement).closest('input:not([type="range"]), textarea, select') !== null;

    if (typing || event.ctrlKey || event.metaKey || event.altKey) {
        return;
    }

    if (isOurSpace(event)) {
        // 画面が動いたり、選択中のボタンが押されたりするのを防ぐ
        event.preventDefault();

        if (!event.repeat && !event.shiftKey) {
            toggle();
        }
    } else if (event.code === 'KeyX' && !event.repeat) {
        switchTo(active.value === 'mix' ? 'reference' : 'mix');
    } else if (event.code === 'KeyF' && !event.shiftKey) {
        showAll();
    }
}

// Firefoxは、キーを離したときにもボタンを押したことにする
function onKeyup(event: KeyboardEvent): void {
    if (isOurSpace(event)) {
        event.preventDefault();
    }
}

onMounted(() => {
    addEventListener('keydown', onKeydown);
    addEventListener('keyup', onKeyup);
});
onUnmounted(() => {
    removeEventListener('keydown', onKeydown);
    removeEventListener('keyup', onKeyup);
});
</script>

<template>
    <section ref="root" class="contents" aria-label="聴き比べ">
        <div class="min-w-0 max-md:px-4 max-md:pt-4 md:col-span-2 md:py-3.5 md:pr-5 md:pl-7 lg:col-span-1">
            <div
                class="flex border-ink max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-20 max-md:h-17 max-md:border-t max-md:bg-backdrop md:h-15 md:border"
            >
                <button
                    type="button"
                    class="grid w-18 shrink-0 place-items-center focus-visible:-outline-offset-4 hover:bg-grid disabled:opacity-50"
                    :aria-label="playing ? '停止' : '再生'"
                    title="Spaceキー"
                    aria-keyshortcuts="Space"
                    :disabled="!ready"
                    @click="toggle"
                >
                    <svg viewBox="0 0 12 12" class="size-5" fill="currentColor" aria-hidden="true">
                        <path :d="playing ? 'M2 1h2.7v10H2zM7.3 1H10v10H7.3z' : 'M2 0.5l9 5.5-9 5.5z'" />
                    </svg>
                </button>
                <div class="flex min-w-0 flex-1" role="group" aria-label="聴く曲" aria-keyshortcuts="X">
                    <button
                        v-for="type in TRACK_TYPES"
                        :key="type"
                        type="button"
                        class="min-w-0 flex-1 basis-0 px-4 leading-snug focus-visible:-outline-offset-4 focus-visible:outline-current disabled:opacity-50 md:text-left"
                        :class="active === type ? 'bg-ink text-backdrop' : 'hover:bg-grid'"
                        :title="active === type ? undefined : 'Xキーで切り替え'"
                        :aria-pressed="active === type"
                        :disabled="!ready"
                        @click="switchTo(type)"
                    >
                        <span class="block text-lg font-bold whitespace-nowrap max-md:text-base">{{ TRACK_LABELS[type] }}</span>
                        <span
                            class="block truncate text-xs max-md:hidden"
                            :class="active === type ? '' : 'text-sub'"
                            :title="tracks[type].original_name"
                        >
                            {{ tracks[type].original_name }}
                        </span>
                    </button>
                </div>
            </div>
            <p v-if="error" class="alert mb-2 text-sm md:mt-2" role="alert">{{ error }}</p>

            <WaveformLanes class="md:mt-2.5" :tracks="tracks" :player="player" :timeline="timeline" :clock="clock" />

            <div
                class="relative mt-2.5 gap-x-2.5 gap-y-2 text-sm max-md:grid max-md:grid-cols-4 md:flex md:flex-wrap md:items-center"
            >
                <p class="num whitespace-nowrap max-md:col-span-2">
                    <span class="font-bold">{{ clock(position) }}</span>
                    <span class="text-sub"> / {{ clock(durations[active]) }}</span>
                </p>
                <div class="flex max-md:order-3 max-md:col-span-3" role="group" aria-label="波形の拡大">
                    <button
                        type="button"
                        class="button min-w-8 max-md:flex-1"
                        aria-label="波形を縮小"
                        :disabled="!ready || isWhole"
                        @click="zoom(1 / BUTTON_ZOOM)"
                    >
                        −
                    </button>
                    <button
                        type="button"
                        class="button min-w-8 max-md:flex-1"
                        aria-label="波形を拡大"
                        :disabled="!ready"
                        @click="zoom(BUTTON_ZOOM)"
                    >
                        +
                    </button>
                    <button
                        type="button"
                        class="button max-md:flex-1"
                        aria-label="波形の全体を表示"
                        title="Fキー"
                        aria-keyshortcuts="F"
                        :disabled="!ready || isWhole"
                        @click="showAll"
                    >
                        全体
                    </button>
                </div>
                <AlignControls :alignment="alignment" :player="player" />
            </div>
        </div>

        <div class="flex flex-col justify-between gap-3 border-line px-3 py-3 max-md:hidden max-lg:border-t max-lg:pl-7 lg:border-l">
            <div>
                <HintLabel note="再生中の音を点で表します。横に広いほどステレオです">
                    <span class="text-xs text-sub">左右の広がり</span>
                </HintLabel>
                <StereoField
                    class="mx-auto mt-1 w-full max-w-40 2xl:max-w-52"
                    :read="samples"
                    :playing="playing"
                    :type="active"
                    :target-lufs="targetLufs"
                />
            </div>
            <div>
                <HintLabel
                    :note="`2曲を${targetLufs.toFixed(1)} LUFSにそろえた音の大きさ。この曲は${signed(gainDb(active))}dB調整しています`"
                >
                    <span class="text-xs text-sub">レベル dBFS</span>
                </HintLabel>
                <LevelMeter class="mt-1" :read="peaks" :playing="playing" :type="active" />
            </div>
        </div>
    </section>
</template>
