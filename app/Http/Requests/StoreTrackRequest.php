<?php

namespace App\Http\Requests;

use App\Enums\TrackType;
use App\Rules\AudioFile;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\UploadedFile;
use Illuminate\Validation\Rule;
use RuntimeException;

class StoreTrackRequest extends FormRequest
{
    protected function prepareForValidation(): void
    {
        $file = $this->file('file');
        $serverErrors = [UPLOAD_ERR_NO_TMP_DIR, UPLOAD_ERR_CANT_WRITE, UPLOAD_ERR_EXTENSION];

        // サーバー側の失敗を検証エラーにすると、利用者のせいに見え、ログにも残らないため
        if ($file instanceof UploadedFile && in_array($file->getError(), $serverErrors, true)) {
            throw new RuntimeException($file->getErrorMessage());
        }
    }

    /** @return array<string, array<mixed>> */
    public function rules(): array
    {
        return [
            'type' => ['required', Rule::in(TrackType::cases())],
            // 重いffprobeを無駄に動かさないため、先の検証で失敗したら止める
            'file' => ['bail', 'required', 'file', 'max:204800', 'extensions:wav,mp3,flac,m4a', new AudioFile],
        ];
    }

    /** @return array<string, string> */
    public function messages(): array
    {
        return [
            'type.required' => '曲の種類を指定してください。',
            'type.in' => '曲の種類が正しくありません。',
            'file.required' => 'ファイルを選んでください。',
            'file.file' => 'ファイルを選んでください。',
            // php.iniの上限を超えたときも、この検証で失敗する
            'file.uploaded' => 'ファイルを受け取れませんでした。200MB以下か確認してください。',
            'file.max' => 'ファイルは200MB以下にしてください。',
            'file.extensions' => 'WAV、MP3、FLAC、M4Aのファイルを選んでください。',
        ];
    }
}
