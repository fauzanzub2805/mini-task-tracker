<?php

namespace App\Http\Controllers;

use App\Http\Requests\ForgotPasswordRequest;
use App\Http\Requests\ResetPasswordRequest;
use App\Mail\PasswordLinkMail;
use App\Models\User;
use Illuminate\Auth\Events\PasswordReset;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Password;
use Illuminate\Validation\ValidationException;
use Illuminate\View\View;
use Throwable;

/**
 * Lupa password (tamu) dan ganti password (Settings). Keduanya lewat email:
 * user menerima tautan sekali pakai lalu membuat password baru di
 * /reset-password/{token}.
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
        try {
            Password::sendResetLink($request->only('email'));
        } catch (Throwable $e) {
            // Gagal kirim (mis. SMTP mati) tidak boleh membocorkan apakah akun ada.
            report($e);
        }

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

    /**
     * Ganti password dari Settings: tautan dikirim ke email user yang sedang
     * login, bukan memakai password lama.
     */
    public function sendChangeLink(Request $request): JsonResponse
    {
        $user = $request->user();

        try {
            $status = Password::sendResetLink(
                ['email' => $user->email],
                fn (User $user, string $token) => Mail::to($user->email)
                    ->send(new PasswordLinkMail($user, $token, PasswordLinkMail::CHANGE)),
            );
        } catch (Throwable $e) {
            report($e);

            return response()->json(['message' => 'The email could not be sent. Try again later.'], 503);
        }

        if ($status === Password::RESET_THROTTLED) {
            return response()->json(['message' => 'A link was sent recently. Check your inbox or wait a minute.'], 429);
        }

        return response()->json(['message' => 'We sent a link to change your password to your email.', 'email' => $user->email]);
    }
}
