<script setup lang="ts">
import { computed } from 'vue';
import type { Alignment, AnalyzedTracks } from '../api/comparisons';
import { usePlayer, type LoadAudio } from '../audio/usePlayer';
import { BANDS, summarize } from '../charts/bands';
import BandDiff from './BandDiff.vue';
import ComparePlayer from './ComparePlayer.vue';
import FrequencyChart from './FrequencyChart.vue';
import StatTable from './StatTable.vue';

const props = defineProps<{ loadAudio: LoadAudio; tracks: AnalyzedTracks; alignment: Alignment | null }>();

// 聴き比べと周波数カーブの両方で使う
const player = usePlayer(props.loadAudio, props.tracks);
const diffs = computed(() =>
    BANDS.map((_, i) => props.tracks.mix.analysis.bands[i] - props.tracks.reference.analysis.bands[i]),
);
</script>

<template>
    <!-- スマホでは、画面の下に固定した再生ボタンの分を空ける -->
    <div class="flex flex-1 flex-col max-md:pb-24">
        <header class="flex flex-wrap items-center gap-x-7 border-line px-4 md:min-h-13 md:flex-nowrap md:border-b md:px-7">
            <h1 class="font-bold whitespace-nowrap">MIXリファレンス比較</h1>
            <!-- スマホでは、題名とボタンの下の段に大きく出す -->
            <p
                class="[word-break:auto-phrase] max-md:order-last max-md:-mx-4 max-md:basis-[calc(100%+2rem)] max-md:border-t max-md:border-line max-md:px-4 max-md:pt-4 max-md:text-2xl max-md:leading-snug max-md:font-bold"
            >
                {{ summarize(diffs) }}
            </p>
            <div class="ml-auto shrink-0 max-md:py-2"><slot name="actions" /></div>
        </header>

        <FrequencyChart
            class="md:flex-1"
            :mix="tracks.mix.analysis"
            :reference="tracks.reference.analysis"
            :player="player"
        />
        <BandDiff :diffs="diffs" />

        <div
            class="md:grid md:grid-cols-[200px_minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_160px_330px] 2xl:grid-cols-[minmax(0,1fr)_240px_460px]"
        >
            <ComparePlayer :tracks="tracks" :alignment="alignment" :player="player" />
            <StatTable
                class="max-md:px-4 max-md:pt-4 md:border-line md:max-lg:border-t lg:border-l md:py-3 md:pr-7 md:pl-4.5"
                :mix="tracks.mix.analysis"
                :reference="tracks.reference.analysis"
            />
        </div>
    </div>
</template>
