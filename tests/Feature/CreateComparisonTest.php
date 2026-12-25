<?php

namespace Tests\Feature;

use App\Models\Comparison;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class CreateComparisonTest extends TestCase
{
    use RefreshDatabase;

    public function test_比較を作るとidと状態が返る(): void
    {
        $response = $this->postJson('/api/comparisons');

        $comparison = Comparison::sole();
        $response->assertCreated()->assertExactJson(['id' => $comparison->id, 'status' => 'uploading']);
        $this->assertTrue(Str::isUlid($comparison->id));
    }
}
