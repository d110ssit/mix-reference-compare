<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Process;
use Illuminate\Translation\PotentiallyTranslatedString;

class AudioFile implements ValidationRule
{
    // 長い曲は、解析でメモリと時間を使いすぎるため
    public const MAX_SECONDS = 15 * 60;

    private const FORMATS = [
        'wav' => 'wav',
        'mp3' => 'mp3',
        'flac' => 'flac',
        'm4a' => 'mov,mp4,m4a,3gp,3g2,mj2',
    ];

    /**
     * @param  UploadedFile  $value
     * @param  Closure(string, ?string=): PotentiallyTranslatedString  $fail
     */
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        $result = Process::timeout(30)->run([
            'ffprobe', '-v', 'error',
            // 細工したファイルに、ほかのファイルやURLを読ませないため
            '-protocol_whitelist', 'file',
            '-format_whitelist', 'wav,mp3,flac,mov',
            '-show_entries', 'format=format_name,duration:stream=codec_type:stream_disposition=attached_pic',
            '-of', 'json',
            $value->getRealPath(),
        ]);

        // 1は「読めないファイル」。それ以外はサーバー側の問題なので、利用者のせいにしない
        if ($result->failed() && $result->exitCode() !== 1) {
            $result->throw();
        }

        $info = json_decode($result->output(), true);
        $streams = collect($info['streams'] ?? []);

        if ($result->failed() || ! $streams->contains('codec_type', 'audio')) {
            $fail('音声として読み込めないファイルです。');

            return;
        }

        // ジャケット画像も映像として数えられるため、除いて調べる
        $hasVideo = $streams->contains(
            fn (array $stream) => ($stream['codec_type'] ?? null) === 'video'
                && ($stream['disposition']['attached_pic'] ?? 0) !== 1,
        );

        if ($hasVideo) {
            $fail('動画は使えません。音声ファイルを選んでください。');

            return;
        }

        $extension = strtolower($value->getClientOriginalExtension());

        if ($info['format']['format_name'] !== self::FORMATS[$extension]) {
            $fail('拡張子と中身の形式が違います。');

            return;
        }

        if ((float) ($info['format']['duration'] ?? 0) > self::MAX_SECONDS) {
            $fail('曲の長さは15分以下にしてください。');
        }
    }
}
