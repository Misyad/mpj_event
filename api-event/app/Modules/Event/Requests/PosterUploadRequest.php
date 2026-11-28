<?php

namespace App\Modules\Event\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\ValidationException;

class PosterUploadRequest extends FormRequest
{
    public function authorize(): bool { return true; }
    public function rules(): array { return []; }

    /** @return array{contents: string, extension: string} */
    public function validatedPoster(): array
    {
        $contentType = strtolower(trim(explode(';', (string) $this->header('content-type'), 2)[0]));
        $contents = $this->getContent();

        if ($contentType !== 'application/octet-stream') {
            throw ValidationException::withMessages(['poster' => 'Content-Type poster tidak valid.']);
        }
        if ($contents === '' || strlen($contents) > 4 * 1024 * 1024) {
            throw ValidationException::withMessages(['poster' => 'Poster wajib diisi dan maksimal 4 MB.']);
        }

        $image = @getimagesizefromstring($contents);
        $extensions = [
            'image/jpeg' => 'jpg',
            'image/png' => 'png',
            'image/webp' => 'webp',
        ];
        $mime = is_array($image) ? (string) ($image['mime'] ?? '') : '';
        if (!isset($extensions[$mime])) {
            throw ValidationException::withMessages(['poster' => 'Poster harus berupa JPG, PNG, atau WebP yang valid.']);
        }

        return ['contents' => $contents, 'extension' => $extensions[$mime]];
    }
}
