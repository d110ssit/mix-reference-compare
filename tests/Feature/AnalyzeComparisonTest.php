<?php

namespace Tests\Feature;

use App\Enums\ComparisonStatus;
use App\Jobs\AnalyzeComparison;
use App\Models\Comparison;
use App\Models\Track;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Process\Exceptions\ProcessFailedException;
use Illuminate\Process\Exceptions\ProcessTimedOutException;
use Illuminate\Process\FakeProcessResult;
use Illuminate\Process\PendingProcess;
use Illuminate\Queue\TimeoutExceededException;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Symfony\Component\Process\Exception\ProcessTimedOutException as SymfonyTimeout;
use Symfony\Component\Process\Process as SymfonyProcess;
use Tests\TestCase;
use Throwable;

class AnalyzeComparisonTest extends TestCase
{
    use RefreshDatabase;

    // 左右に同じ音を入れると、-14 LUFSになる
    private const STEREO = 'aevalsrc=0.19953*sin(2*PI*997*t)|0.19953*sin(2*PI*997*t):s=44100:d=2';

    private const MONO = 'aevalsrc=0.19953*sin(2*PI*997*t):s=48000:d=2';

    private Comparison $comparison;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');
        $this->comparison = Comparison::create(['status' => ComparisonStatus::Received]);
    }

    public function test_解析が終わると結果と試聴用の音が残る(): void
    {
        $mix = $this->track('mix', self::STEREO);
        $reference = $this->track('reference', self::MONO);
        $statuses = [];
        Comparison::updated(function (Comparison $comparison) use (&$statuses) {
            $statuses[] = $comparison->status;
        });

        AnalyzeComparison::dispatchSync($this->comparison);

        $this->assertSame([ComparisonStatus::Analyzing, ComparisonStatus::Completed], $statuses);
        $this->assertNull($this->comparison->refresh()->error_message);
        $this->assertEqualsCanonicalizing(['offset', 'confidence'], array_keys($this->comparison->alignment));

        foreach ([$mix, $reference] as $track) {
            $analysis = $track->refresh()->analysis;
            // モノラルも、音量が下がらずに同じ値になる
            $this->assertEqualsWithDelta(-14, $analysis['lufs'], 0.05);
            $this->assertEqualsWithDelta(1, $analysis['correlation'], 0.001);
            $this->assertNull($analysis['lra']);
            $this->assertCount(480, $analysis['curve']);
            $this->assertCount(8, $analysis['bands']);
            $this->assertCount(1000, $analysis['waveform']);

            $this->assertSame('aac,48000,2', trim(Process::run([
                'ffprobe', '-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,channels', '-of', 'csv=p=0',
                Storage::disk('local')->path($track->previewPath()),
            ])->throw()->output()));
        }

        $this->assertNoWorkFiles();
    }

    public function test_お手本が遅れている長さを保存する(): void
    {
        // 間隔が不ぞろいな音を、0.25秒遅らせる
        $beats = 'aevalsrc=random(0)*0.5*exp(-20*mod(t*t\,1.3)):s=48000:d=12';
        $this->track('mix', $beats);
        $this->track('reference', "$beats,adelay=250");

        AnalyzeComparison::dispatchSync($this->comparison);

        $alignment = $this->comparison->refresh()->alignment;
        $this->assertEqualsWithDelta(0.25, $alignment['offset'], 0.0001);
        $this->assertGreaterThan(7, $alignment['confidence']);
    }

    public function test_位置合わせだけの失敗では結果を残す(): void
    {
        Exceptions::fake();
        $this->track('mix', self::STEREO);
        $this->track('reference', self::STEREO);
        $curve = ['lufs' => -14];
        Process::fake([
            '*align.py*' => Process::result(errorOutput: '失敗', exitCode: 1),
            '*analyze.py*' => Process::result(json_encode($curve)),
            '*ffprobe*' => Process::result('2'),
            '*' => function (PendingProcess $process) {
                file_put_contents(last($process->command), 'wav');

                return Process::result();
            },
        ]);

        AnalyzeComparison::dispatchSync($this->comparison);

        Exceptions::assertReported(ProcessFailedException::class);
        $this->assertSame(ComparisonStatus::Completed, $this->comparison->refresh()->status);
        $this->assertNull($this->comparison->alignment);
        $this->assertSame([$curve, $curve], $this->comparison->tracks->pluck('analysis')->all());
        $this->assertNoWorkFiles();
    }

    #[DataProvider('unusableSounds')]
    public function test_計算できない曲は理由を残して失敗にする(string $source, string $reason): void
    {
        $this->track('mix', self::STEREO);
        $this->track('reference', $source);

        $this->analyzeAndFail();

        $this->assertFailedWith("「reference.wav」は$reason");
    }

    /** @return array<string, array{string, string}> */
    public static function unusableSounds(): array
    {
        return [
            '無音' => ['anullsrc=d=2', '音が入っていないため、解析できません。'],
            '短すぎる' => ['sine=d=0.3', '短すぎるため、解析できません。0.5秒以上の曲を選んでください。'],
        ];
    }

    public function test_長さの情報がない15分超の曲は失敗にする(): void
    {
        $this->track('mix', self::STEREO);
        $long = $this->track('reference', self::STEREO);
        // 標準出力に書き出すと、FLACに長さの情報が入らない
        $flac = Process::run([
            'ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono', '-t', '1000', '-f', 'flac', '-',
        ])->throw()->output();
        $long->update(['path' => "comparisons/{$this->comparison->id}/long.flac"]);
        Storage::disk('local')->put($long->path, $flac);

        $this->analyzeAndFail();

        $this->assertFailedWith('「reference.wav」は長すぎるため、解析できません。15分以下の曲を選んでください。');
    }

    public function test_壊れたファイルは失敗にする(): void
    {
        $this->track('mix', self::STEREO);
        $broken = $this->track('reference', self::STEREO);
        Storage::disk('local')->put($broken->path, 'これは音声ではありません');

        $this->analyzeAndFail();

        $this->assertFailedWith('解析できませんでした。別のファイルで試してください。');
    }

    public function test_外部コマンドの時間切れは理由を残す(): void
    {
        $this->track('mix', self::STEREO);
        Process::fake(fn () => throw new ProcessTimedOutException(
            new SymfonyTimeout(new SymfonyProcess(['ffmpeg']), SymfonyTimeout::TYPE_GENERAL),
            new FakeProcessResult,
        ));

        $this->analyzeAndFail();

        $this->assertFailedWith('解析に時間がかかりすぎたため、中止しました。');
    }

    public function test_ジョブの時間切れは理由を残す(): void
    {
        (new AnalyzeComparison($this->comparison))->failed(new TimeoutExceededException);

        $this->assertFailedWith('解析に時間がかかりすぎたため、中止しました。');
    }

    public function test_想定外の失敗の詳細は利用者に見せない(): void
    {
        (new AnalyzeComparison($this->comparison))->failed(new RuntimeException('/var/www/html/秘密'));

        $this->assertFailedWith('解析できませんでした。別のファイルで試してください。');
    }

    public function test_キューの再実行はジョブの上限より後になる(): void
    {
        $this->assertGreaterThan(
            (new AnalyzeComparison($this->comparison))->timeout,
            config('queue.connections.database.retry_after'),
        );
    }

    private function track(string $type, string $source): Track
    {
        $path = "comparisons/{$this->comparison->id}/$type.wav";
        Storage::disk('local')->makeDirectory(dirname($path));
        Process::run([
            'ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', $source, Storage::disk('local')->path($path),
        ])->throw();

        return $this->comparison->tracks()->create(['type' => $type, 'original_name' => "$type.wav", 'path' => $path]);
    }

    private function analyzeAndFail(): void
    {
        try {
            AnalyzeComparison::dispatchSync($this->comparison);
        } catch (Throwable) {
            $this->assertNoWorkFiles();

            return;
        }

        $this->fail('解析が失敗しませんでした。');
    }

    private function assertFailedWith(string $message): void
    {
        $this->comparison->refresh();
        $this->assertSame(ComparisonStatus::Failed, $this->comparison->status);
        $this->assertSame($message, $this->comparison->error_message);
        $this->assertSame(0, $this->comparison->tracks()->whereNotNull('analysis')->count());
    }

    private function assertNoWorkFiles(): void
    {
        $this->assertSame([], preg_grep('/-work\.wav$/', Storage::disk('local')->allFiles()));
    }
}
