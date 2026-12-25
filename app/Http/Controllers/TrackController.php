<?php

namespace App\Http\Controllers;

use App\Actions\StoreTrack;
use App\Enums\ComparisonStatus;
use App\Enums\TrackType;
use App\Http\Requests\StoreTrackRequest;
use App\Models\Comparison;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class TrackController extends Controller
{
    public function store(StoreTrackRequest $request, Comparison $comparison, StoreTrack $storeTrack): JsonResponse
    {
        $comparison = $storeTrack->handle(
            $comparison,
            $request->enum('type', TrackType::class),
            $request->file('file'),
        );

        return response()->json($comparison->only('id', 'status'));
    }

    public function audio(Comparison $comparison, TrackType $type): BinaryFileResponse
    {
        abort_if($comparison->status !== ComparisonStatus::Completed, 404);

        $track = $comparison->tracks()->where('type', $type)->firstOrFail();
        $disk = Storage::disk('local');
        abort_unless($disk->exists($track->previewPath()), 404);

        return response()->file($disk->path($track->previewPath()), ['Content-Type' => 'audio/mp4']);
    }
}
