<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/** Body: { email }. Email dinormalisasi lowercase seperti saat login. */
class ForgotPasswordRequest extends FormRequest
{
    protected function prepareForValidation(): void
    {
        if (is_string($this->email)) {
            $this->merge(['email' => mb_strtolower(trim($this->email))]);
        }
    }

    public function rules(): array
    {
        return [
            'email' => ['required', 'string', 'email', 'max:255'],
        ];
    }
}
