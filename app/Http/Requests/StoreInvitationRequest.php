<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Spatie\Permission\Models\Role;

class StoreInvitationRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()->can('invitation.create');
    }

    protected function prepareForValidation(): void
    {
        if (is_string($this->email)) {
            $this->merge(['email' => mb_strtolower(trim($this->email))]);
        }

        // Halaman Invitation mengirim nama peran (admin | manager | staff); API tetap menerima role_id.
        if (! $this->has('role_id') && is_string($this->input('role'))) {
            $this->merge(['role_id' => Role::where('name', $this->input('role'))->where('guard_name', 'web')->value('id')]);
        }
    }

    public function rules(): array
    {
        return [
            // Undangan ditolak bila email sudah terdaftar di users (TSD 4.9 langkah 1).
            'email' => ['required', 'string', 'email', 'max:255', Rule::unique('users', 'email')],
            'role_id' => ['required', 'integer', Rule::exists('roles', 'id')->where('guard_name', 'web')],
        ];
    }

    public function messages(): array
    {
        return ['email.unique' => 'Email ini sudah terdaftar sebagai pengguna.'];
    }
}
