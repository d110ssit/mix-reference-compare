<?php

namespace Tests\Feature;

use App\Enums\ComparisonStatus;
use App\Jobs\AnalyzeComparison;
use App\Models\Comparison;
use App\Models\Track;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use League\Flysystem\UnableToWriteFile;
use Mockery;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\TestCase;

class UploadTrackTest extends TestCase
{
    use RefreshDatabase;

    private const SINE = ['-f', 'lavfi', '-i', 'sine=duration=1'];

    private string $tempDir;

    private Comparison $comparison;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');
        Queue::fake();
        $this->tempDir = sys_get_temp_dir().'/'.Str::ulid();
        File::makeDirectory($this->tempDir);
        $this->comparison = Comparison::create();
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->tempDir);

        parent::tearDown();
    }

    #[DataProvider('supportedNames')]
    public function test_対応する形式を保存できる(string $name, string $extension): void
    {
        $this->upload('mix', $this->audio($extension, $name))
            ->assertOk()
            ->assertExactJson(['id' => $this->comparison->id, 'status' => 'uploading']);

        $track = Track::sole();
        $this->assertSame($name, $track->original_name);
        $this->assertStringEndsWith(".$extension", $track->path);
        Storage::disk('local')->assertExists($track->path);
    }

    /** @return array<string, array{string, string}> */
    public static function supportedNames(): array
    {
        return [
            'WAV' => ['曲.wav', 'wav'],
            'MP3' => ['曲.mp3', 'mp3'],
            'FLAC' => ['曲.flac', 'flac'],
            'M4A' => ['曲.m4a', 'm4a'],
            '大文字の拡張子' => ['曲.WAV', 'wav'],
        ];
    }

    #[DataProvider('uploadOrders')]
    public function test_2曲そろうと受付完了になる(string $first, string $second): void
    {
        $this->upload($first, $this->audio())->assertOk()->assertJsonPath('status', 'uploading');
        Queue::assertNothingPushed();
        $this->upload($second, $this->audio())->assertOk()->assertJsonPath('status', 'received');

        $this->assertSame(ComparisonStatus::Received, $this->comparison->refresh()->status);
        $this->assertSame(2, $this->comparison->tracks()->count());
        Queue::assertPushedTimes(AnalyzeComparison::class, 1);
    }

    /** @return array<string, array{string, string}> */
    public static function uploadOrders(): array
    {
        return [
            'MIXが先' => ['mix', 'reference'],
            'お手本が先' => ['reference', 'mix'],
        ];
    }

    public function test_同じ種類を再送すると置き換わる(): void
    {
        $this->upload('mix', $this->audio(name: '前.wav'))->assertOk();
        $oldPath = Track::sole()->path;

        $this->upload('mix', $this->audio('mp3', '後.mp3'))->assertOk()->assertJsonPath('status', 'uploading');

        $track = Track::sole();
        $this->assertSame('後.mp3', $track->original_name);
        Storage::disk('local')->assertExists($track->path);
        Storage::disk('local')->assertMissing($oldPath);
    }

    public function test_受付完了後の再送は断る(): void
    {
        $this->upload('mix', $this->audio())->assertOk();
        $this->upload('reference', $this->audio())->assertOk();
        $paths = Track::pluck('path')->sort()->values()->all();

        $this->upload('mix', $this->audio())->assertConflict();

        $this->assertSame($paths, Track::pluck('path')->sort()->values()->all());
        $this->assertEqualsCanonicalizing($paths, Storage::disk('local')->allFiles());
    }

    public function test_ジャケット画像入りの曲を受け付ける(): void
    {
        $file = $this->ffmpeg('cover.mp3', [
            ...self::SINE, '-f', 'lavfi', '-i', 'color=size=64x64',
            '-map', '0', '-map', '1', '-frames:v', '1', '-c:v', 'mjpeg', '-disposition:v', 'attached_pic',
        ]);

        $this->upload('mix', $file)->assertOk();
    }

    public function test_容量の上限を超えるファイルは断る(): void
    {
        $this->assertRejected(
            UploadedFile::fake()->create('曲.wav', 204801),
            'ファイルは200MB以下にしてください。',
        );
    }

    public function test_対象外の拡張子は断る(): void
    {
        $this->assertRejected($this->audio(name: '曲.ogg'), 'WAV、MP3、FLAC、M4Aのファイルを選んでください。');
    }

    public function test_音声でない中身は断る(): void
    {
        $this->assertRejected(
            UploadedFile::fake()->createWithContent('曲.wav', 'これは音声ではありません'),
            '音声として読み込めないファイルです。',
        );
    }

    public function test_拡張子と中身の形式が違えば断る(): void
    {
        $this->assertRejected($this->audio('mp3', '曲.wav'), '拡張子と中身の形式が違います。');
    }

    public function test_拡張子を変えた動画は断る(): void
    {
        $file = $this->ffmpeg('video.mp4', [
            ...self::SINE, '-f', 'lavfi', '-i', 'color=size=64x64:duration=1', '-c:v', 'mpeg4',
        ], '曲.m4a');

        $this->assertRejected($file, '動画は使えません。音声ファイルを選んでください。');
    }

    public function test_15分を超える曲は断る(): void
    {
        // 小さいファイルで済むよう、サンプル数を減らす
        $file = $this->ffmpeg('long.wav', ['-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono', '-t', '901']);

        $this->assertRejected($file, '曲の長さは15分以下にしてください。');
    }

    public function test_ファイルがなければ断る(): void
    {
        $this->upload('mix', null)->assertJsonValidationErrors(['file' => 'ファイルを選んでください。']);
    }

    public function test_不正な種類は断る(): void
    {
        $this->upload('other', $this->audio())->assertJsonValidationErrors(['type' => '曲の種類が正しくありません。']);

        $this->assertNothingStored();
    }

    public function test_存在しない比較は404になる(): void
    {
        $this->comparison->id = strtolower((string) Str::ulid());

        $this->upload('mix', $this->audio())->assertNotFound();
    }

    public function test_音源の保存に失敗したら登録しない(): void
    {
        $this->failToStoreFiles();

        $this->upload('mix', $this->audio())->assertInternalServerError();

        $this->assertNothingStored();
        $this->assertSame(ComparisonStatus::Uploading, $this->comparison->refresh()->status);
    }

    public function test_保存に失敗した原因を記録する(): void
    {
        Exceptions::fake();
        $directory = "{$this->tempDir}/disk/comparisons/{$this->comparison->id}";
        File::makeDirectory($directory, recursive: true);
        File::chmod($directory, 0555);
        Storage::set('local', Storage::build([
            ...config('filesystems.disks.local'),
            'root' => "{$this->tempDir}/disk",
        ]));

        $this->upload('mix', $this->audio())->assertInternalServerError();

        Exceptions::assertReported(UnableToWriteFile::class);
        $this->assertDatabaseEmpty('tracks');
    }

    #[DataProvider('serverUploadErrors')]
    public function test_サーバー側の受信失敗は500にして記録する(int $error): void
    {
        Exceptions::fake();
        $file = new UploadedFile($this->audio()->getPathname(), '曲.wav', error: $error, test: true);

        $this->upload('mix', $file)->assertInternalServerError();

        Exceptions::assertReported(fn (RuntimeException $e) => $e->getMessage() === $file->getErrorMessage());
        $this->assertNothingStored();
    }

    /** @return array<string, array{int}> */
    public static function serverUploadErrors(): array
    {
        return [
            '一時フォルダがない' => [UPLOAD_ERR_NO_TMP_DIR],
            '書き込めない' => [UPLOAD_ERR_CANT_WRITE],
            '拡張機能が止めた' => [UPLOAD_ERR_EXTENSION],
        ];
    }

    public function test_phpの上限を超えたファイルは断る(): void
    {
        $file = new UploadedFile($this->audio()->getPathname(), '曲.wav', error: UPLOAD_ERR_INI_SIZE, test: true);

        $this->assertRejected($file, 'ファイルを受け取れませんでした。200MB以下か確認してください。');
    }

    public function test_置き換えの保存に失敗したら前の曲を残す(): void
    {
        $this->upload('mix', $this->audio(name: '前.wav'))->assertOk();
        $before = Track::sole();
        $this->failToStoreFiles();

        $this->upload('mix', $this->audio(name: '後.wav'))->assertInternalServerError();

        $this->assertSame($before->getAttributes(), Track::sole()->getAttributes());
        Storage::disk('local')->assertExists($before->path);
    }

    public function test_dbの処理に失敗したら音源を残さない(): void
    {
        Exceptions::fake();
        Track::creating(fn () => throw new RuntimeException('DBの失敗'));

        $this->upload('mix', $this->audio())->assertInternalServerError();

        Exceptions::assertReported(fn (RuntimeException $e) => $e->getMessage() === 'DBの失敗');
        $this->assertNothingStored();
    }

    public function test_音源は外から直接開けない(): void
    {
        $this->upload('mix', $this->audio())->assertOk();

        $this->get('/storage/'.Track::sole()->path)->assertNotFound();
    }

    private function upload(string $type, ?UploadedFile $file): TestResponse
    {
        return $this->post(
            "/api/comparisons/{$this->comparison->id}/tracks",
            array_filter(['type' => $type, 'file' => $file]),
        );
    }

    private function audio(string $extension = 'wav', ?string $name = null): UploadedFile
    {
        return $this->ffmpeg("audio.$extension", self::SINE, $name);
    }

    /** @param  list<string>  $arguments */
    private function ffmpeg(string $output, array $arguments, ?string $name = null): UploadedFile
    {
        $path = "{$this->tempDir}/$output";
        Process::run(['ffmpeg', '-v', 'error', '-y', ...$arguments, $path])->throw();

        return new UploadedFile($path, $name ?? $output, test: true);
    }

    private function failToStoreFiles(): void
    {
        $disk = Mockery::mock(Storage::disk('local'))->makePartial();
        $disk->shouldReceive('putFileAs')->once()->andReturnFalse();
        Storage::set('local', $disk);
    }

    private function assertRejected(UploadedFile $file, string $message): void
    {
        $this->upload('mix', $file)->assertUnprocessable()->assertJsonValidationErrors(['file' => $message]);

        $this->assertNothingStored();
    }

    private function assertNothingStored(): void
    {
        $this->assertDatabaseEmpty('tracks');
        $this->assertSame([], Storage::disk('local')->allFiles());
    }
}
