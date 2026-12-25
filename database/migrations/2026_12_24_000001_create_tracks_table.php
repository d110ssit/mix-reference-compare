<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tracks', function (Blueprint $table) {
            $table->id();
            $table->foreignUlid('comparison_id')->constrained();
            $table->string('type');
            $table->string('original_name');
            $table->string('path');
            $table->timestamps();

            $table->unique(['comparison_id', 'type']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tracks');
    }
};
