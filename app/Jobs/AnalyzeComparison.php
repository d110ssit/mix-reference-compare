<?php

namespace App\Jobs;

use App\Enums\ComparisonStatus;
use App\Enums\TrackType;
use App\Exceptions\AnalysisException;
use App\Models\Comparison;
use App\Models\Track;
use App\Rules\AudioFile;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Process\Exceptions\ProcessTimedOutException;
use Illuminate\Queue\TimeoutExceededException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use Throwable;

class AnalyzeComparison implements ShouldQueue
{
    use Queueable;

    // 細工したファイルに、ほかのファイルやURLを読ませないため
    private const SAFE_INPUT = ['-protocol_whitelist', 'file', '-format_whitelist', 'wav,mp3,flac,mov'];

    // 2曲で9回動かしても、ジョブの上限に届かない長さにする
    private const COMMAND_TIMEOUT = 65;

    // ヘッダーの長さは実際と少しずれるため、受付の検証より余裕を持たせる
    private const MAX_SECONDS = AudioFile::MAX_SECONDS + 5;

    // 48kHz、2チャンネル、32bit
    private const WAV_BYTES_PER_SECOND = 48000 * 2 * 4;

    // analysis/analyze.pyの終了コードと合わせる
    private const EXIT_TOO_SHORT = 10;

    private const EXIT_SILENT = 11;

    public int $tries = 1;

    public int $timeout = 600;

    public function __construct(public Comparison $comparison) {}

    public function handle(): void
    {
        $this->comparison->update(['status' => ComparisonStatus::Analyzing]);

        $tracks = $this->comparison->tracks()->get();

        try {
            $results = $tracks->map(fn (Track $track) => $this->process($track));
            $alignment = $this->align();
        } finally {
            // 位置合わせに2曲とも使うため、最後にまとめて消す
            Storage::disk('local')->delete(array_map($this->wavPath(...), TrackType::cases()));
        }

        // 片方の結果だけがある状態を見せないため、まとめて保存する
        DB::transaction(function () use ($tracks, $results, $alignment) {
            $tracks->each(fn (Track $track, int $i) => $track->update(['analysis' => $results[$i]]));
            $this->comparison->update(['status' => ComparisonStatus::Completed, 'alignment' => $alignment]);
        });
    }

    public function failed(?Throwable $e): void
    {
        $this->comparison->update([
            'status' => ComparisonStatus::Failed,
            'error_message' => match (true) {
                $e instanceof AnalysisException => $e->getMessage(),
                $e instanceof ProcessTimedOutException,
                $e instanceof TimeoutExceededException => '解析に時間がかかりすぎたため、中止しました。',
                default => '解析できませんでした。別のファイルで試してください。',
            },
        ]);
    }

    /** @return array<string, mixed> */
    private function process(Track $track): array
    {
        $disk = Storage::disk('local');
        $wavPath = $this->wavPath($track->type);
        $wav = $disk->path($wavPath);

        $this->convertToWav($disk->path($track->path), $wav);

        // 長さの情報がないファイルや、偽ったファイルは、受付の検証では分からない
        if ($disk->size($wavPath) > self::MAX_SECONDS * self::WAV_BYTES_PER_SECOND) {
            throw new AnalysisException("「{$track->original_name}」は長すぎるため、解析できません。15分以下の曲を選んでください。");
        }

        $analysis = $this->analyze($track, $wav);

        $this->run([
            'ffmpeg', '-v', 'error', '-nostdin', '-y', '-i', $wav,
            '-c:a', 'aac', '-b:a', '128k', $disk->path($track->previewPath()),
        ]);

        return $analysis;
    }

    /** @return array{offset: float, confidence: float}|null */
    private function align(): ?array
    {
        $disk = Storage::disk('local');

        try {
            return json_decode($this->run([
                'python', base_path('analysis/align.py'),
                $disk->path($this->wavPath(TrackType::Mix)),
                $disk->path($this->wavPath(TrackType::Reference)),
            ]), true, flags: JSON_THROW_ON_ERROR);
        } catch (Throwable $e) {
            // 位置は手動でも合わせられるので、解析の結果は残す
            report($e);

            return null;
        }
    }

    private function wavPath(TrackType $type): string
    {
        return "comparisons/{$this->comparison->id}/{$type->value}-work.wav";
    }

    private function convertToWav(string $source, string $wav): void
    {
        $channels = (int) $this->run([
            'ffprobe', '-v', 'error', ...self::SAFE_INPUT,
            '-select_streams', 'a:0', '-show_entries', 'stream=channels', '-of', 'csv=p=0', $source,
        ]);

        $this->run([
            'ffmpeg', '-v', 'error', '-nostdin', '-y', ...self::SAFE_INPUT, '-i', $source, '-map', '0:a:0',
            // モノラルに-ac 2を使うと、音量が3dB下がるため
            ...($channels === 1 ? ['-af', 'pan=stereo|c0=c0|c1=c0'] : ['-ac', '2']),
            // 0dBを超える山を切らないよう、小数で保存する
            '-ar', '48000', '-c:a', 'pcm_f32le',
            // 小さなファイルが巨大なWAVになるのを防ぐ。超えたと分かるよう、上限より少し長く残す
            '-t', (string) (self::MAX_SECONDS + 1), $wav,
        ]);
    }

    /** @return array<string, mixed> */
    private function analyze(Track $track, string $wav): array
    {
        $result = Process::timeout(self::COMMAND_TIMEOUT)->run(['python', base_path('analysis/analyze.py'), $wav]);

        $reason = match ($result->exitCode()) {
            self::EXIT_TOO_SHORT => '短すぎるため、解析できません。0.5秒以上の曲を選んでください。',
            self::EXIT_SILENT => '音が入っていないため、解析できません。',
            default => null,
        };

        if ($reason !== null) {
            throw new AnalysisException("「{$track->original_name}」は{$reason}");
        }

        return json_decode($result->throw()->output(), true, flags: JSON_THROW_ON_ERROR);
    }

    /** @param  list<string>  $command */
    private function run(array $command): string
    {
        return Process::timeout(self::COMMAND_TIMEOUT)->run($command)->throw()->output();
    }
}
