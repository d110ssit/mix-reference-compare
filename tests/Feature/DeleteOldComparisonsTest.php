<?php

namespace Tests\Feature;

use App\Enums\ComparisonStatus;
use App\Models\Comparison;
use Carbon\CarbonInterface;
use Illuminate\Console\Scheduling\Event;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Tests\TestCase;

class DeleteOldComparisonsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');
        $this->freezeSecond();
    }

    public function test_7日を過ぎた比較だけを音のファイルごと消す(): void
    {
        $old = $this->comparison(now()->subDays(7)->subSecond());
        $new = $this->comparison(now()->subDays(7));

        $this->artisan('comparisons:delete-old')->assertSuccessful();

        $this->assertDeleted($old);
        $this->assertKept($new);
    }

    public function test_送信の途中で止まった比較も消す(): void
    {
        $empty = Comparison::forceCreate(['created_at' => now()->subDays(8)]);
        $half = $this->comparison(now()->subDays(8), ComparisonStatus::Uploading);

        $this->artisan('comparisons:delete-old')->assertSuccessful();

        $this->assertModelMissing($empty);
        $this->assertDeleted($half);
    }

    public function test_日数をconfigで変えられる(): void
    {
        config(['comparisons.keep_days' => 3]);
        $old = $this->comparison(now()->subDays(4));
        $new = $this->comparison(now()->subDays(2));

        $this->artisan('comparisons:delete-old')->assertSuccessful();

        $this->assertDeleted($old);
        $this->assertKept($new);
    }

    public function test_ファイルを消せなければ行を残し、ほかは続けて、次の日にもう一度試す(): void
    {
        Exceptions::fake();
        $locked = $this->comparison(now()->subDays(8));
        $other = $this->comparison(now()->subDays(8));
        $directory = Storage::disk('local')->path("comparisons/{$locked->id}");
        File::chmod($directory, 0555);

        try {
            $this->artisan('comparisons:delete-old')->assertFailed();
        } finally {
            // 残すと、次のテストの片付けが失敗するため
            File::chmod($directory, 0755);
        }

        $this->assertKept($locked);
        $this->assertDeleted($other);
        Exceptions::assertReported(fn (RuntimeException $e) => str_contains($e->getMessage(), $locked->id));

        $this->travel(1)->days();
        $this->artisan('comparisons:delete-old')->assertSuccessful();

        $this->assertDeleted($locked);
    }

    public function test_1日1回動かす(): void
    {
        // スケジュールは、artisanが起動したときに登録されるため
        $this->artisan('schedule:list')->assertSuccessful();

        $events = array_filter(
            app(Schedule::class)->events(),
            fn (Event $event) => str_contains((string) $event->command, 'comparisons:delete-old'),
        );

        $this->assertSame(['0 0 * * *'], array_column($events, 'expression'));
    }

    private function comparison(
        CarbonInterface $createdAt,
        ComparisonStatus $status = ComparisonStatus::Completed,
    ): Comparison {
        $comparison = Comparison::forceCreate(['status' => $status, 'created_at' => $createdAt]);
        $track = $comparison->tracks()->create([
            'type' => 'mix', 'original_name' => '曲.wav', 'path' => "comparisons/{$comparison->id}/mix.wav",
        ]);
        Storage::disk('local')->put($track->path, 'audio');
        Storage::disk('local')->put($track->previewPath(), 'audio');

        return $comparison;
    }

    private function assertDeleted(Comparison $comparison): void
    {
        $this->assertModelMissing($comparison);
        $this->assertDatabaseMissing('tracks', ['comparison_id' => $comparison->id]);
        Storage::disk('local')->assertMissing("comparisons/{$comparison->id}");
    }

    private function assertKept(Comparison $comparison): void
    {
        $this->assertModelExists($comparison);
        $this->assertDatabaseHas('tracks', ['comparison_id' => $comparison->id]);
        $this->assertCount(2, Storage::disk('local')->files("comparisons/{$comparison->id}"));
    }
}
