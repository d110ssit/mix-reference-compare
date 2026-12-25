import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import type { AnalyzedTracks, TrackType } from '../api/comparisons';
import { SPECTRUM_FFT_SIZE, toCurve } from './spectrum';
import { createWaveform, type Waveform } from './waveform';

const MAX_LUFS = -14;
// 周波数カーブは、どの曲もこの音量にそろえて描いてある
const CURVE_LUFS = -14;
const SAMPLE_RATE = 48000;
// 約18ミリ秒で99%まで変わる。すぐに変えると、プチッと鳴るため
const FADE_TIME_CONSTANT = 0.004;
const FADE_SECONDS = 0.03;
// 過ぎた時刻を指定すると遅れて鳴り、位置がずれるため、少し先に予約する
const LOOKAHEAD_SECONDS = 0.03;
const MOVE_INTERVAL_MS = 50;
const MIN_OVERLAP_SECONDS = 0.1;
const WAVE_SAMPLES = 2048;

export const TRACK_TYPES: TrackType[] = ['mix', 'reference'];
export const TRACK_LABELS: Record<TrackType, string> = { mix: '自分のMIX', reference: 'お手本のMIX' };

interface Output {
    context: AudioContext;
    gains: Record<TrackType, GainNode>;
    analysers: AnalyserNode[];
    spectrumAnalysers: AnalyserNode[];
}

interface Voice {
    source: AudioBufferSourceNode;
    fade: GainNode;
}

export type LoadAudio = (type: TrackType, signal: AbortSignal) => Promise<Blob>;

export type Player = ReturnType<typeof usePlayer>;

/**
 * 2曲を1本の時間軸に置いて同時に鳴らし、聴く曲だけ音量を上げる
 *
 * 1ミリ秒の単位で位置を合わせるため、<audio>ではなく、展開した音を時刻を決めて鳴らす。
 */
export function usePlayer(loadAudio: LoadAudio, tracks: AnalyzedTracks) {
    const buffers: Partial<Record<TrackType, AudioBuffer>> = {};
    const waveforms: Partial<Record<TrackType, Waveform>> = {};
    const voices: Partial<Record<TrackType, Voice>> = {};
    const durations = reactive<Record<TrackType, number>>({ mix: 0, reference: 0 });
    // 時間軸の上で、それぞれの曲が始まる位置(秒)
    const starts = reactive<Record<TrackType, number>>({ mix: 0, reference: 0 });
    const active = ref<TrackType>('mix');
    const playing = ref(false);
    // 時間軸の上の再生位置(秒)
    const playhead = ref(0);
    const error = ref<string | null>(null);
    const ready = computed(() => TRACK_TYPES.every((type) => durations[type] > 0));
    const position = computed(() =>
        Math.max(0, Math.min(durations[active.value], playhead.value - starts[active.value])),
    );
    const shift = computed(() => starts.reference - starts.mix);
    const aborter = new AbortController();
    const waves = [0, 1].map(() => new Float32Array(WAVE_SAMPLES));
    const decibels = [0, 1].map(() => new Float32Array(SPECTRUM_FFT_SIZE / 2));
    let output: Output | null = null;
    let frame = 0;
    let moveTimer: number | undefined;
    let pendingMove: TrackType | null = null;
    let origin = { time: 0, playhead: 0 };
    // 最後まで鳴って止まった曲。2曲の終わりはずれるため、位置だけでは、曲を切り替えたあとに分からない
    let ended: TrackType | null = null;

    // 小さい曲を上げると音が割れることがあるため、小さいほうに合わせて下げるだけにする
    const targetLufs = Math.min(MAX_LUFS, ...TRACK_TYPES.map((type) => tracks[type].analysis.lufs));

    function gainDb(type: TrackType): number {
        return targetLufs - tracks[type].analysis.lufs;
    }

    function gain(type: TrackType): number {
        return 10 ** (gainDb(type) / 20);
    }

    function other(type: TrackType): TrackType {
        return type === 'mix' ? 'reference' : 'mix';
    }

    function endOf(type: TrackType): number {
        return starts[type] + durations[type];
    }

    function firstStart(): number {
        return Math.min(starts.mix, starts.reference);
    }

    // 利用者の操作より前に作ると、ブラウザに止められる
    function createOutput(): Output {
        const context = new AudioContext();
        const bus = context.createGain();
        const splitter = context.createChannelSplitter(2);
        const connectAnalysers = (fftSize: number): AnalyserNode[] =>
            [0, 1].map((channel) => {
                const analyser = context.createAnalyser();
                analyser.fftSize = fftSize;
                splitter.connect(analyser, channel);

                return analyser;
            });
        bus.connect(context.destination);
        bus.connect(splitter);

        // 電話の着信などで、ブラウザが音を止めることがある
        context.onstatechange = () => {
            if (playing.value && context.state !== 'running') {
                stop();
            }
        };

        const connect = (type: TrackType): GainNode => {
            const node = context.createGain();
            node.gain.value = type === active.value ? gain(type) : 0;
            node.connect(bus);

            return node;
        };

        return {
            context,
            gains: { mix: connect('mix'), reference: connect('reference') },
            analysers: connectAnalysers(WAVE_SAMPLES),
            spectrumAnalysers: connectAnalysers(SPECTRUM_FFT_SIZE),
        };
    }

    function fadeTo(type: TrackType): void {
        if (output === null) {
            return;
        }

        const { context, gains } = output;
        gains[type].gain.setTargetAtTime(gain(type), context.currentTime, FADE_TIME_CONSTANT);
        gains[other(type)].gain.setTargetAtTime(0, context.currentTime, FADE_TIME_CONSTANT);
    }

    function playheadAt(time: number): number {
        return origin.playhead + Math.max(0, time - origin.time);
    }

    function updatePlayhead(): void {
        if (playing.value && output !== null) {
            playhead.value = playheadAt(output.context.currentTime);
        }
    }

    function follow(): void {
        updatePlayhead();
        frame = requestAnimationFrame(follow);
    }

    function endVoice(type: TrackType, time: number): void {
        const voice = voices[type];

        if (!voice) {
            return;
        }

        delete voices[type];
        voice.fade.gain.setTargetAtTime(0, time, FADE_TIME_CONSTANT);
        voice.source.onended = () => voice.fade.disconnect();
        voice.source.stop(time + FADE_SECONDS);
    }

    /** 今の音を消しながら、正しい位置から鳴らし始める。音量の和は変わらないので、途切れない */
    function startVoice(type: TrackType, time: number): void {
        endVoice(type, time);
        const offset = playheadAt(time) - starts[type];

        if (output === null || offset >= durations[type]) {
            return;
        }

        const source = output.context.createBufferSource();
        const fade = output.context.createGain();
        source.buffer = buffers[type] ?? null;
        source.connect(fade).connect(output.gains[type]);
        // 予約だけだと、鳴り始めの1サンプルが元の音量1で漏れることがある
        fade.gain.value = 0;
        fade.gain.setValueAtTime(0, time);
        fade.gain.setTargetAtTime(1, time, FADE_TIME_CONSTANT);
        source.onended = () => {
            fade.disconnect();
            delete voices[type];

            // 聴いている曲が先に終わっていれば、もう一方が終わるまで無音のまま進める
            if (!voices[active.value]) {
                finish(type);
                playhead.value = endOf(type);
            }
        };
        source.start(time + Math.max(0, -offset), Math.max(0, offset));
        voices[type] = { source, fade };
    }

    function startAll(): void {
        if (output !== null) {
            const time = output.context.currentTime + LOOKAHEAD_SECONDS;
            origin = { time, playhead: playhead.value };
            TRACK_TYPES.forEach((type) => startVoice(type, time));
        }
    }

    function restart(type: TrackType): void {
        if (!playing.value || output === null) {
            return;
        }

        updatePlayhead();
        const sounding = voices[type] !== undefined;
        startVoice(type, output.context.currentTime + LOOKAHEAD_SECONDS);

        // 動かした結果、再生位置が曲の終わりを過ぎたとき
        if (sounding && !voices[type] && !voices[active.value]) {
            finish(type);
        }
    }

    function stop(): void {
        updatePlayhead();
        playing.value = false;
        cancelAnimationFrame(frame);
        TRACK_TYPES.forEach((type) => output && endVoice(type, output.context.currentTime));
    }

    /** 曲の終わりで止める */
    function finish(type: TrackType): void {
        stop();
        ended = type;
    }

    async function play(): Promise<void> {
        if (ended !== null) {
            // 切り替えた曲がまだ始まっていない位置だと、無音になるため
            playhead.value = Math.max(starts[ended], starts[active.value]);
        } else if (playhead.value >= endOf(active.value)) {
            playhead.value = starts[active.value];
        }

        ended = null;

        // 2曲とも後ろへ動かすと、再生位置が曲より前に残り、無音になるため
        playhead.value = Math.max(playhead.value, firstStart());

        output ??= createOutput();
        playing.value = true;
        error.value = null;
        startAll();
        cancelAnimationFrame(frame);
        follow();

        try {
            await output.context.resume();
        } catch {
            if (playing.value && !aborter.signal.aborted) {
                stop();
                error.value = '再生できませんでした。もう一度「再生」を押してください。';
            }
        }
    }

    function toggle(): void {
        if (!ready.value) {
            return;
        }

        if (playing.value) {
            stop();
        } else {
            void play();
        }
    }

    /** 時間軸の上の位置へ移る。聴いている曲が始まる前なら、始まるまで無音になる */
    function seekPlayhead(seconds: number): void {
        playhead.value = Math.max(firstStart(), Math.min(seconds, endOf(active.value)));
        ended = playhead.value >= endOf(active.value) ? active.value : null;

        if (!playing.value) {
            return;
        }

        if (ended !== null) {
            // stop()で、動かす前の位置に戻さない
            origin.playhead = playhead.value;
            origin.time = Infinity;
            stop();
        } else {
            startAll();
        }
    }

    function seek(seconds: number): void {
        seekPlayhead(starts[active.value] + Math.max(0, seconds));
    }

    function switchTo(type: TrackType): void {
        if (!ready.value || type === active.value) {
            return;
        }

        active.value = type;
        fadeTo(type);
        updatePlayhead();
    }

    // 重なりがなくなると、聴き比べができない
    function limited(type: TrackType, start: number): number {
        const min = starts[other(type)] - durations[type] + MIN_OVERLAP_SECONDS;
        const max = endOf(other(type)) - MIN_OVERLAP_SECONDS;

        return Math.max(min, Math.min(start, max));
    }

    function move(type: TrackType, start: number): void {
        if (!ready.value) {
            return;
        }

        starts[type] = limited(type, start);

        // ドラッグ中に何度も鳴らし直すと音が濁るため、間をあける。最後の位置は必ず反映する
        if (moveTimer === undefined) {
            restart(type);
            moveTimer = window.setTimeout(() => {
                moveTimer = undefined;

                if (pendingMove !== null) {
                    restart(pendingMove);
                    pendingMove = null;
                }
            }, MOVE_INTERVAL_MS);
        } else {
            if (pendingMove !== null && pendingMove !== type) {
                restart(pendingMove);
            }

            pendingMove = type;
        }
    }

    /** 聴いている曲を途切れさせないよう、もう一方だけを鳴らし直す */
    function setShift(seconds: number): void {
        if (!ready.value) {
            return;
        }

        updatePlayhead();
        const type = active.value;
        const before = starts[type];
        starts.mix = 0;
        starts.reference = limited('reference', seconds);
        // 聴いている曲の中の位置が変わらないよう、時間軸のほうを動かす
        origin.playhead += starts[type] - before;
        playhead.value += starts[type] - before;

        // 曲が始まる前にいると、再生位置が時間軸の外に出るため
        if (playhead.value < firstStart()) {
            seekPlayhead(playhead.value);
        } else {
            restart(other(type));
        }
    }

    function samples(): [Float32Array, Float32Array] | null {
        if (output === null) {
            return null;
        }

        output.analysers.forEach((analyser, channel) => analyser.getFloatTimeDomainData(waves[channel]));

        return [waves[0], waves[1]];
    }

    function peaks(): [number, number] {
        const [left, right] = (samples() ?? []).map((wave) =>
            wave.reduce((max, value) => Math.max(max, Math.abs(value)), 0),
        );

        return [left ?? 0, right ?? 0];
    }

    function spectrum(): number[] | null {
        if (output === null) {
            return null;
        }

        output.spectrumAnalysers.forEach((analyser, channel) => analyser.getFloatFrequencyData(decibels[channel]));

        return toCurve(decibels, output.context.sampleRate).map((db) => db + CURVE_LUFS - targetLufs);
    }

    async function load(type: TrackType): Promise<void> {
        const blob = await loadAudio(type, aborter.signal);
        // 再生用のAudioContextは操作の前に作れないため、展開だけできるものを使う
        const buffer = await new OfflineAudioContext(2, 1, SAMPLE_RATE).decodeAudioData(await blob.arrayBuffer());

        if (!aborter.signal.aborted) {
            buffers[type] = buffer;
            waveforms[type] = createWaveform(buffer);
            durations[type] = buffer.duration;
        }
    }

    onMounted(async () => {
        try {
            await Promise.all(TRACK_TYPES.map(load));
        } catch (e) {
            if (!aborter.signal.aborted) {
                error.value =
                    e instanceof DOMException || e instanceof RangeError
                        ? '試聴用の音を展開できませんでした。長い曲では、メモリが足りないことがあります。'
                        : '試聴用の音を読み込めませんでした。ページを開き直してください。';
            }
        }
    });

    onUnmounted(() => {
        aborter.abort();
        stop();
        clearTimeout(moveTimer);
        TRACK_TYPES.forEach((type) => {
            delete buffers[type];
            delete waveforms[type];
        });
        void output?.context.close();
    });

    return {
        durations,
        starts,
        active,
        playing,
        playhead,
        position,
        shift,
        error,
        ready,
        targetLufs,
        gainDb,
        gain,
        toggle,
        seek,
        seekPlayhead,
        switchTo,
        move,
        setShift,
        samples,
        peaks,
        spectrum,
        waveform: (type: TrackType): Waveform | undefined => waveforms[type],
    };
}
