<?php

namespace App\Models;

use App\Enums\TrackType;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

#[Fillable(['type', 'original_name', 'path', 'analysis'])]
class Track extends Model
{
    /** 試聴用に変換した音の場所 */
    public function previewPath(): string
    {
        return "comparisons/{$this->comparison_id}/{$this->type->value}-preview.m4a";
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'type' => TrackType::class,
            'analysis' => 'array',
        ];
    }
}
