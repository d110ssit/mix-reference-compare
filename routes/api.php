<?php

use App\Http\Controllers\ComparisonController;
use App\Http\Controllers\TrackController;
use Illuminate\Support\Facades\Route;

// ログインなしで大きなファイルを送れるため、回数を制限する
Route::middleware('throttle:30,1')->group(function () {
    Route::post('/comparisons', [ComparisonController::class, 'store']);
    Route::post('/comparisons/{comparison}/tracks', [TrackController::class, 'store']);
});

// 名前(read)を付けないと、アップロードと同じ回数として数えられる
Route::middleware('throttle:120,1,read')->group(function () {
    Route::get('/comparisons/{comparison}', [ComparisonController::class, 'show']);
    Route::get('/comparisons/{comparison}/tracks/{type}/audio', [TrackController::class, 'audio']);
});
