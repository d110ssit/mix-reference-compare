<?php

namespace App\Console\Commands;

use App\Models\Comparison;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;

#[Signature('comparisons:delete-old')]
#[Description('保存する日数を過ぎた比較を、音のファイルごと消す')]
class DeleteOldComparisons extends Command
{
    public function handle(): int
    {
        $deleted = 0;
        $failed = 0;

        $old = Comparison::where('created_at', '<', now()->subDays(config('comparisons.keep_days')));

        foreach ($old->lazyById() as $comparison) {
            try {
                $this->delete($comparison);
                $deleted++;
            } catch (Throwable $e) {
                // 1つの失敗で、ほかの比較を残さないため
                report($e);
                $failed++;
            }
        }

        $this->info("消した比較: {$deleted}件、失敗: {$failed}件");

        return $failed === 0 ? self::SUCCESS : self::FAILURE;
    }

    private function delete(Comparison $comparison): void
    {
        DB::transaction(function () use ($comparison) {
            // 消している間に、新しい曲が登録されるのを防ぐ
            Comparison::lockForUpdate()->findOrFail($comparison->id);

            // 行を先に消すと、ファイルを消せなかったときに次の日に探せない
            // localディスクは失敗しても例外を出さず、falseを返すだけのため、ここで止める
            if (! Storage::disk('local')->deleteDirectory("comparisons/{$comparison->id}")) {
                throw new RuntimeException("比較{$comparison->id}の音のファイルを消せませんでした。");
            }

            $comparison->tracks()->delete();
            $comparison->delete();
        });
    }
}
