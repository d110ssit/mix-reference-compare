import { onMounted, onUnmounted, reactive, type Ref } from 'vue';

/** 実際の大きさで描くために測る。拡大縮小に任せると、狭い画面で文字まで小さくなる */
export function useSize(element: Ref<HTMLElement | null>): { width: number; height: number } {
    const size = reactive({ width: 0, height: 0 });
    // 測った直後に高さが変わると警告が出るため、次の描画で反映する
    const observer = new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        requestAnimationFrame(() => Object.assign(size, { width, height }));
    });

    onMounted(() => element.value && observer.observe(element.value));
    onUnmounted(() => observer.disconnect());

    return size;
}
