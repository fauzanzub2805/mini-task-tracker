<?php

namespace App\Http\Requests;

use App\Models\User;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** Pengaturan pribadi: setiap field opsional agar tiap toggle bisa disimpan sendiri. */
class UpdateSettingsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    protected function prepareForValidation(): void
    {
        if ($this->has('whatsapp_number')) {
            $number = preg_replace('/[\s\-+()]/', '', (string) $this->input('whatsapp_number'));
            $this->merge(['whatsapp_number' => $number === '' ? null : $number]);
        }
    }

    public function rules(): array
    {
        return [
            'locale' => ['sometimes', 'string', Rule::in(User::LOCALES)],
            'email_notifications' => ['sometimes', 'boolean'],
            'whatsapp_number' => ['sometimes', 'nullable', 'string', 'regex:/^[1-9][0-9]{7,14}$/'],
            'whatsapp_notifications' => ['sometimes', 'boolean'],
        ];
    }

    public function after(): array
    {
        return [function ($validator) {
            if (! $this->boolean('whatsapp_notifications')) {
                return;
            }
            $number = $this->has('whatsapp_number') ? $this->input('whatsapp_number') : $this->user()->whatsapp_number;
            if (blank($number)) {
                $validator->errors()->add('whatsapp_number', 'Add your WhatsApp number before turning WhatsApp notifications on.');
            }
        }];
    }

    public function messages(): array
    {
        return [
            'whatsapp_number.regex' => 'Use digits only with the country code, e.g. 628123456789.',
        ];
    }
}
