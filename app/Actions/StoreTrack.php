<?php

namespace App\Actions;

use App\Enums\ComparisonStatus;
use App\Enums\TrackType;
use App\Jobs\AnalyzeComparison;
use App\Models\Comparison;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

class StoreTrack
{
    public function handle(Comparison $comparison, TrackType $type, UploadedFile $file): Comparison
    {
        $path = $file->storeAs(
            "comparisons/{$comparison->id}",
            Str::ulid().'.'.strtolower($file->getClientOriginalExtension()),
            'local',
        );

        // localディスクは失敗しても例外を出さず、falseを返すだけのため
        if ($path === false) {
            throw new RuntimeException('音源を保存できませんでした。');
        }

        try {
            [$comparison, $oldPath] = DB::transaction(
                fn () => $this->register($comparison, $type, $file, $path),
            );
        } catch (Throwable $e) {
            Storage::disk('local')->delete($path);

            throw $e;
        }

        // 先に消すと、DBの処理が失敗したときに元へ戻せない
        if ($oldPath !== null) {
            Storage::disk('local')->delete($oldPath);
        }

        return $comparison;
    }

    /** @return array{Comparison, ?string} */
    private function register(Comparison $comparison, TrackType $type, UploadedFile $file, string $path): array
    {
        // 2曲が同時に届いても、そろったかの判定がずれないようにする
        $comparison = Comparison::lockForUpdate()->findOrFail($comparison->id);

        abort_if($comparison->status !== ComparisonStatus::Uploading, 409, 'この比較は受付済みです。');

        $oldPath = $comparison->tracks()->where('type', $type)->value('path');

        $comparison->tracks()->updateOrCreate(['type' => $type], [
            'original_name' => Str::substr($file->getClientOriginalName(), 0, 255),
            'path' => $path,
        ]);

        if ($comparison->tracks()->count() === count(TrackType::cases())) {
            $comparison->update(['status' => ComparisonStatus::Received]);
            // キューも同じDBなので、受付済みなのに解析が始まらない状態を防げる
            AnalyzeComparison::dispatch($comparison);
        }

        return [$comparison, $oldPath];
    }
}
