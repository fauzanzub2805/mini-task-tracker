<?php

namespace App\Http\Controllers;

use App\Http\Requests\ChangePasswordRequest;
use App\Http\Requests\ForgotPasswordRequest;
use App\Http\Requests\ResetPasswordRequest;
use App\Models\User;
use Illuminate\Auth\Events\PasswordReset;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Password;
use Illuminate\Validation\ValidationException;
use Illuminate\View\View;

/**
 * Lupa password (tamu) dan ganti password (Settings).
 *
 * Token reset disimpan di cache (config/auth.php, driver "cache"), sehingga
 * tidak ada tabel password_reset_tokens dan ERD tetap 13 tabel.
 */
class PasswordController extends Controller
{
    /** Pesan sama untuk email terdaftar/tidak, agar tidak membocorkan akun. */
    public const LINK_SENT = 'If that email is registered, we have sent a password reset link to it.';

    public const INVALID_LINK = 'This password reset link is invalid or has expired.';

    public function forgotPage(): View
    {
        return view('auth.password', ['passwordOptions' => ['mode' => 'forgot']]);
    }

    public function resetPage(Request $request, string $token): View
    {
        return view('auth.password', ['passwordOptions' => [
            'mode' => 'reset',
            'token' => $token,
            'email' => (string) $request->query('email', ''),
        ]]);
    }

    public function sendResetLink(ForgotPasswordRequest $request): JsonResponse
    {
        // Status (terkirim / user tidak ada / dibatasi) sengaja tidak dibedakan.
        Password::sendResetLink($request->only('email'));

        return response()->json(['message' => self::LINK_SENT]);
    }

    public function reset(ResetPasswordRequest $request): JsonResponse
    {
        $status = Password::reset(
            $request->only('email', 'password', 'password_confirmation', 'token'),
            function (User $user, string $password) {
                // Cast "hashed" meng-hash nilai ini ke kolom password_hash.
                $user->forceFill(['password_hash' => $password])->save();
                event(new PasswordReset($user));
            },
        );

        if ($status !== Password::PASSWORD_RESET) {
            throw ValidationException::withMessages(['token' => self::INVALID_LINK]);
        }

        return response()->json(['message' => 'Your password has been reset. You can sign in now.']);
    }

    public function change(ChangePasswordRequest $request): JsonResponse
    {
        $request->user()->forceFill(['password_hash' => $request->validated('password')])->save();

        // ID sesi diganti setelah kredensial berubah; user tetap masuk.
        $request->session()->regenerate();

        return response()->json(['message' => 'Password updated.']);
    }
}
