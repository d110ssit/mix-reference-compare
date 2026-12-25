<?php

use Illuminate\Support\Facades\Route;

Route::view('/', 'app');
Route::view('/comparisons/{id}', 'app')->whereUlid('id');
