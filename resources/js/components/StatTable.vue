<script setup lang="ts">
import type { Analysis } from '../api/comparisons';
import { TRACK_LABELS } from '../audio/usePlayer';
import { signed } from '../format';
import HintLabel from './HintLabel.vue';

const props = defineProps<{ mix: Analysis; reference: Analysis }>();

const STATS = [
    { key: 'lufs', label: '音量', unit: 'LUFS', digits: 1, note: '人の耳の感じ方に合わせた、曲全体の音量' },
    { key: 'true_peak', label: 'ピーク', unit: 'dBTP', digits: 1, note: '再生時に届く、いちばん大きい音' },
    { key: 'plr', label: 'PLR', unit: 'dB', digits: 1, note: '最大の音と音量の差。小さいほど音圧が高い' },
    { key: 'lra', label: 'LRA', unit: 'LU', digits: 1, note: '静かな部分と大きい部分の差' },
    { key: 'correlation', label: '位相の相関', unit: '', digits: 2, note: 'マイナスだと、モノラルで音が消えやすい' },
    { key: 'width', label: '広がり', unit: 'dB', digits: 1, note: '大きいほど左右に広い' },
] as const;

type Stat = (typeof STATS)[number];

function show(value: number | null, digits: number): string {
    return value === null ? '—' : value.toFixed(digits);
}

function diff(stat: Stat): string {
    const mix = props.mix[stat.key];
    const reference = props.reference[stat.key];

    return mix === null || reference === null ? '—' : signed(mix - reference, stat.digits);
}
</script>

<template>
    <section aria-label="数値の比較">
        <table class="w-full text-right">
            <thead class="text-xs text-sub">
                <tr class="border-b border-line">
                    <td></td>
                    <th scope="col" class="pb-1.5 font-normal whitespace-nowrap">{{ TRACK_LABELS.mix }}</th>
                    <th scope="col" class="pb-1.5 pl-2 font-normal whitespace-nowrap">{{ TRACK_LABELS.reference }}</th>
                    <th scope="col" class="pb-1.5 font-normal">差</th>
                </tr>
            </thead>
            <tbody class="text-[15px]">
                <tr v-for="stat in STATS" :key="stat.key" class="h-10.5 border-b border-line md:h-9 2xl:h-11 md:last:border-0">
                    <th scope="row" class="text-left font-normal whitespace-nowrap">
                        <HintLabel :note="stat.note">
                            {{ stat.label }} <span class="text-[13px] text-sub">{{ stat.unit }}</span>
                        </HintLabel>
                    </th>
                    <td class="num">{{ show(mix[stat.key], stat.digits) }}</td>
                    <td class="num">{{ show(reference[stat.key], stat.digits) }}</td>
                    <td class="num pl-3 font-bold">{{ diff(stat) }}</td>
                </tr>
            </tbody>
        </table>
    </section>
</template>
