<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import type { Player } from '../audio/usePlayer';

const props = defineProps<{
    player: Player;
    x: (ratio: number) => number;
    y: (db: number) => number;
    bottom: number;
}>();

const { playing, spectrum } = props.player;
const path = ref<SVGPathElement | null>(null);
let frame = 0;

// 毎回の描画でVueに全体を比べさせないよう、直接書き換える
function draw(): void {
    const curve = spectrum();

    if (curve !== null) {
        const last = curve.length - 1;
        const points = curve.map((db, i) => `${props.x(i / last).toFixed(1)},${props.y(db).toFixed(1)}`);
        path.value?.setAttribute('d', `M${props.x(0)},${props.bottom}L${points.join('L')}L${props.x(1)},${props.bottom}Z`);
    }

    frame = requestAnimationFrame(draw);
}

// 停止したら最後の形のまま止め、CSSで薄くして消す
function update(): void {
    cancelAnimationFrame(frame);

    if (playing.value) {
        draw();
    }
}

watch(playing, update);
onMounted(update);
onUnmounted(() => cancelAnimationFrame(frame));
</script>

<template>
    <path
        ref="path"
        class="transition-opacity ease-out"
        :class="playing ? 'opacity-40 duration-150' : 'opacity-0 duration-700'"
        fill="var(--color-line)"
    />
</template>
