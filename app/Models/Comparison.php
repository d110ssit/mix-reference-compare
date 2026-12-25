<?php

namespace App\Models;

use App\Enums\ComparisonStatus;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Fillable(['status', 'error_message', 'alignment'])]
class Comparison extends Model
{
    use HasUlids;

    // DBの初期値は作成直後のモデルに入らないため、ここでも決める
    protected $attributes = [
        'status' => ComparisonStatus::Uploading->value,
    ];

    /** @return HasMany<Track, $this> */
    public function tracks(): HasMany
    {
        return $this->hasMany(Track::class);
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'status' => ComparisonStatus::class,
            'alignment' => 'array',
        ];
    }
}
