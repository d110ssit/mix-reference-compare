import { computed, ref, watch } from 'vue';
import type { Player } from './usePlayer';

const MIN_LENGTH_SECONDS = 0.05;
// 表示が追いついたとき、再生位置を左端から少し離して置く
const FOLLOW_MARGIN = 0.1;

/** 時間軸の上の、見えている範囲(秒) */
interface View {
    start: number;
    length: number;
}

export type Timeline = ReturnType<typeof useTimeline>;

/** 波形の、拡大と表示位置 */
export function useTimeline(player: Player) {
    const { starts, durations, playhead, playing, ready } = player;
    // nullなら全体表示
    const zoomed = ref<View | null>(null);
    // ドラッグ中に縮尺が変わると、波形が指からずれるため固定する
    const held = ref<View | null>(null);
    // 利用者が別の場所を見ているときは、引き戻さない
    let following = true;

    const whole = computed<View>(() => {
        const start = Math.min(starts.mix, starts.reference);
        const end = Math.max(starts.mix + durations.mix, starts.reference + durations.reference);

        return { start, length: Math.max(end - start, 0.001) };
    });
    const view = computed(() => held.value ?? zoomed.value ?? whole.value);
    const isWhole = computed(() => zoomed.value === null);

    function isVisible(seconds: number): boolean {
        return seconds >= view.value.start && seconds <= view.value.start + view.value.length;
    }

    function show(start: number, length: number): void {
        const { start: first, length: longest } = whole.value;

        zoomed.value =
            length >= longest
                ? null
                : { start: Math.max(first, Math.min(start, first + longest - length)), length };
    }

    /** anchorの見た目の位置を変えずに拡大する */
    function zoom(factor: number, anchor?: number): void {
        if (!ready.value || held.value !== null) {
            return;
        }

        const { start, length } = view.value;
        const center = anchor ?? (isVisible(playhead.value) ? playhead.value : start + length / 2);
        const next = Math.max(MIN_LENGTH_SECONDS, length / factor);
        show(center - ((center - start) / length) * next, next);
        following = isVisible(playhead.value);
    }

    function pan(seconds: number): void {
        if (zoomed.value !== null && held.value === null) {
            show(zoomed.value.start + seconds, zoomed.value.length);
            following = isVisible(playhead.value);
        }
    }

    function showAll(): void {
        if (held.value === null) {
            zoomed.value = null;
            following = true;
        }
    }

    function follow(): void {
        if (held.value !== null) {
            return;
        }

        if (isVisible(playhead.value)) {
            following = true;
        } else if (following) {
            show(playhead.value - view.value.length * FOLLOW_MARGIN, view.value.length);
        }
    }

    /** 利用者が再生位置を動かしたときは、見ている場所に関係なく、そこを見せる */
    function reveal(): void {
        following = true;
        follow();
    }

    function hold(): void {
        held.value = view.value;
    }

    function release(): void {
        held.value = null;
        follow();
    }

    watch(playhead, follow);
    watch(playing, (now) => now && reveal());

    return { view, isWhole, zoom, pan, showAll, reveal, hold, release };
}
