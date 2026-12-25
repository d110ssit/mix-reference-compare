<?php

namespace Tests\Feature;

use App\Enums\ComparisonStatus;
use App\Models\Comparison;
use App\Models\Track;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class ShowComparisonTest extends TestCase
{
    use RefreshDatabase;

    private Comparison $comparison;

    private Track $track;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');
        $this->comparison = Comparison::create([
            'status' => ComparisonStatus::Completed,
            'alignment' => ['offset' => 0.25, 'confidence' => 12.5],
        ]);
        $this->track = $this->comparison->tracks()->create([
            'type' => 'mix', 'original_name' => '曲.wav', 'path' => 'secret.wav', 'analysis' => ['lufs' => -9.5],
        ]);
        Storage::disk('local')->put($this->track->previewPath(), 'audio');
    }

    public function test_完了したら結果を返す(): void
    {
        $this->getJson($this->url())->assertOk()->assertExactJson([
            'id' => $this->comparison->id,
            'status' => 'completed',
            'error_message' => null,
            'alignment' => ['offset' => 0.25, 'confidence' => 12.5],
            'tracks' => ['mix' => ['original_name' => '曲.wav', 'analysis' => ['lufs' => -9.5]]],
        ]);
    }

    #[DataProvider('unfinishedStatuses')]
    public function test_完了するまで結果と音を返さない(ComparisonStatus $status): void
    {
        $this->comparison->update(['status' => $status]);

        $this->getJson($this->url())
            ->assertOk()
            ->assertJsonPath('status', $status->value)
            ->assertJsonMissingPath('alignment')
            ->assertJsonMissingPath('tracks.mix.analysis');
        $this->getJson($this->url().'/tracks/mix/audio')->assertNotFound();
    }

    /** @return array<string, array{ComparisonStatus}> */
    public static function unfinishedStatuses(): array
    {
        return [
            '受付済み' => [ComparisonStatus::Received],
            '解析中' => [ComparisonStatus::Analyzing],
            '失敗' => [ComparisonStatus::Failed],
        ];
    }

    public function test_失敗の理由を返す(): void
    {
        $this->comparison->update(['status' => ComparisonStatus::Failed, 'error_message' => '理由']);

        $this->getJson($this->url())->assertOk()->assertJsonPath('error_message', '理由');
    }

    public function test_試聴用の音を返す(): void
    {
        $response = $this->get($this->url().'/tracks/mix/audio')->assertOk()->assertHeader('Content-Type', 'audio/mp4');

        $this->assertSame('audio', $response->streamedContent());
    }

    public function test_ないものは404になる(): void
    {
        $this->getJson('/api/comparisons/'.strtolower((string) Str::ulid()))->assertNotFound();
        $this->getJson($this->url().'/tracks/reference/audio')->assertNotFound();
        $this->getJson($this->url().'/tracks/other/audio')->assertNotFound();

        Storage::disk('local')->delete($this->track->previewPath());
        $this->getJson($this->url().'/tracks/mix/audio')->assertNotFound();
    }

    public function test_状態を何度も聞いてもアップロードは止まらない(): void
    {
        for ($i = 0; $i < 31; $i++) {
            $this->getJson($this->url())->assertOk();
        }

        $this->postJson('/api/comparisons')->assertCreated();
    }

    private function url(): string
    {
        return "/api/comparisons/{$this->comparison->id}";
    }
}
