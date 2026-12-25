<?php

namespace App\Http\Controllers;

use App\Enums\ComparisonStatus;
use App\Models\Comparison;
use App\Models\Track;
use Illuminate\Http\JsonResponse;

class ComparisonController extends Controller
{
    public function store(): JsonResponse
    {
        $comparison = Comparison::create();

        return response()->json($comparison->only('id', 'status'), 201);
    }

    public function show(Comparison $comparison): JsonResponse
    {
        $completed = $comparison->status === ComparisonStatus::Completed;
        $fields = $completed ? ['original_name', 'analysis'] : ['original_name'];

        return response()->json([
            ...$comparison->only('id', 'status', 'error_message', ...($completed ? ['alignment'] : [])),
            'tracks' => $comparison->tracks->mapWithKeys(
                fn (Track $track) => [$track->type->value => $track->only($fields)],
            ),
        ]);
    }
}
