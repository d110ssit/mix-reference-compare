<script setup lang="ts">
import { BANDS, isNotable } from '../charts/bands';
import { freqLabel, ratioOfFreq } from '../charts/frequencyAxis';
import { signed } from '../format';
import HintLabel from './HintLabel.vue';

defineProps<{ diffs: number[] }>();

// 広い画面では、上のグラフの帯域と横の位置をそろえる
const columns = BANDS.map(({ low, high }) => `minmax(0,${(ratioOfFreq(high) - ratioOfFreq(low)).toFixed(4)}fr)`).join(' ');
</script>

<template>
    <ul
        class="grid grid-cols-4 border-b border-line md:grid-cols-8 lg:grid-cols-(--columns)"
        :style="{ '--columns': columns }"
        aria-label="8帯域の差(自分のMIX − お手本のMIX、dB)"
    >
        <li
            v-for="({ name, low, high }, i) in BANDS"
            :key="name"
            class="flex border-t border-line leading-tight max-md:flex-col max-md:items-start max-md:py-2 max-md:pl-4 md:min-h-11 md:flex-wrap md:content-center md:items-baseline md:px-2 md:not-first:border-l lg:max-2xl:nth-7:px-1 lg:max-2xl:nth-7:tracking-tighter"
        >
            <HintLabel :note="`${freqLabel(low)}〜${freqLabel(high)}Hzの音の差`" :side="i % 4 === 3 ? 'right' : 'left'">
                <span class="text-xs whitespace-nowrap text-sub">{{ name }}</span>
            </HintLabel>
            <span class="num max-md:text-lg md:ml-auto md:text-[15px]" :class="isNotable(diffs[i]) ? 'font-bold' : ''">
                {{ signed(diffs[i]) }}
            </span>
        </li>
    </ul>
</template>
