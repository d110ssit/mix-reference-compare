export type TrackType = 'mix' | 'reference';

interface Comparison {
    id: string;
    status: 'uploading' | 'received' | 'analyzing' | 'completed' | 'failed';
}

export interface Analysis {
    lufs: number;
    true_peak: number;
    plr: number;
    // 短い曲では計算できない
    lra: number | null;
    correlation: number;
    width: number;
    curve: number[];
    bands: number[];
    waveform: number[];
}

interface AnalyzedTrack {
    original_name: string;
    analysis: Analysis;
}

/** お手本の中の時刻 = MIXの中の時刻 + offset(秒) */
export interface Alignment {
    offset: number;
    confidence: number;
}

export type AnalyzedTracks = Record<TrackType, AnalyzedTrack>;

export type ComparisonDetail =
    | (Comparison & { status: 'completed'; error_message: null; alignment: Alignment | null; tracks: AnalyzedTracks })
    | (Comparison & { status: 'uploading' | 'received' | 'analyzing' | 'failed'; error_message: string | null });

export class ApiError extends Error {
    // 通信が切れて返事がないときは、statusを0にする
    constructor(
        readonly status: number,
        message: string,
    ) {
        super(message);
    }
}

export class FileChangedError extends Error {
    constructor() {
        super('ファイルが変更されています。選び直してください。');
    }
}

// 選んだあとに変更されたファイルは、ブラウザが読ませてくれない
async function isReadable(file: File): Promise<boolean> {
    try {
        await file.slice(0, 1).arrayBuffer();

        return true;
    } catch {
        return false;
    }
}

function toApiError(status: number, body: unknown): ApiError {
    switch (status) {
        case 0:
            return new ApiError(status, '通信が切れました。接続を確認して、再送してください。');
        case 404:
            return new ApiError(status, '送信先が見つかりません。最初からやり直してください。');
        case 413:
            return new ApiError(status, 'ファイルは200MB以下にしてください。');
        case 422: {
            const errors = (body as { errors?: Record<string, string[]> } | null)?.errors;
            return new ApiError(status, Object.values(errors ?? {})[0]?.[0] ?? 'このファイルは送信できません。');
        }
        case 429:
            return new ApiError(status, '送信回数が多すぎます。1分ほど待ってから、再送してください。');
        default:
            return new ApiError(status, 'サーバーで問題が起きました。時間をおいて、再送してください。');
    }
}

export async function createComparison(): Promise<Comparison> {
    let response: Response;

    try {
        response = await fetch('/api/comparisons', { method: 'POST', headers: { Accept: 'application/json' } });
    } catch {
        throw toApiError(0, null);
    }

    const body: unknown = await response.json().catch(() => null);

    if (!response.ok || body === null) {
        throw toApiError(response.status, body);
    }

    return body as Comparison;
}

async function get(url: string, signal: AbortSignal): Promise<Response> {
    const response = await fetch(url, { headers: { Accept: 'application/json' }, signal });

    if (!response.ok) {
        throw new ApiError(response.status, '読み込めませんでした。');
    }

    return response;
}

export async function fetchComparison(id: string, signal: AbortSignal): Promise<ComparisonDetail> {
    return (await get(`/api/comparisons/${id}`, signal)).json();
}

export async function fetchAudio(id: string, type: TrackType, signal: AbortSignal): Promise<Blob> {
    return (await get(`/api/comparisons/${id}/tracks/${type}/audio`, signal)).blob();
}

export function uploadTrack(
    comparisonId: string,
    type: TrackType,
    file: File,
    onProgress: (percent: number) => void,
    signal: AbortSignal,
): Promise<Comparison> {
    const form = new FormData();
    form.append('type', type);
    form.append('file', file);

    return new Promise((resolve, reject) => {
        // fetchでは、送信の進み具合を取れないため
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `/api/comparisons/${comparisonId}/tracks`);
        xhr.setRequestHeader('Accept', 'application/json');
        xhr.responseType = 'json';

        xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) {
                onProgress(Math.floor((event.loaded / event.total) * 100));
            }
        };
        xhr.onload = () => {
            // 200でもJSONでなければ、保存できたとはみなさない
            if (xhr.status === 200 && xhr.response !== null) {
                resolve(xhr.response as Comparison);
            } else {
                reject(toApiError(xhr.status, xhr.response));
            }
        };
        // ファイルの変更も通信の失敗と同じonerrorになるため、読めるかどうかで見分ける
        xhr.onerror = async () => {
            reject((await isReadable(file)) ? toApiError(0, null) : new FileChangedError());
        };
        xhr.onabort = () => reject(toApiError(0, null));
        signal.addEventListener('abort', () => xhr.abort(), { once: true });

        xhr.send(form);
    });
}
