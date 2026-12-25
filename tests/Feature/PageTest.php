<?php

namespace Tests\Feature;

use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\TestWith;
use Tests\TestCase;

class PageTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        // 画面をビルドしていない環境でも通るようにする
        $this->withoutVite();
    }

    public function test_最初の画面が開く(): void
    {
        $this->get('/')->assertOk()->assertSee('id="app"', false);
    }

    public function test_結果の画面を直接開ける(): void
    {
        $this->get('/comparisons/'.strtolower((string) Str::ulid()))->assertOk()->assertSee('id="app"', false);
    }

    #[TestWith(['/abc'])]
    #[TestWith(['/comparisons/abc'])]
    public function test_ないページは日本語の画面を404で返す(string $url): void
    {
        $this->get($url)
            ->assertNotFound()
            ->assertSee('MIXリファレンス比較')
            ->assertSee('ページが見つかりません。')
            ->assertSee('<a href="/"', false)
            ->assertSee('最初の画面へ')
            ->assertDontSee('Not Found');
    }

    #[TestWith(['/api/abc'])]
    #[TestWith(['/api/comparisons/abc/abc'])]
    public function test_ないデータを求めると画面ではなくエラーのデータを404で返す(string $url): void
    {
        $this->get($url)
            ->assertNotFound()
            ->assertHeader('Content-Type', 'application/json')
            ->assertJsonStructure(['message']);
    }
}
