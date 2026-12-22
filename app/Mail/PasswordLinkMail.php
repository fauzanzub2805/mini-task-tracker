<?php

namespace App\Mail;

use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * Email berisi tautan untuk membuat password baru.
 *  - purpose "reset": dari halaman Lupa password (tamu).
 *  - purpose "change": diminta user yang sedang login dari halaman Settings.
 * Bahasa mengikuti preferensi user (en | id).
 */
class PasswordLinkMail extends Mailable
{
    use Queueable, SerializesModels;

    public const RESET = 'reset';

    public const CHANGE = 'change';

    public function __construct(
        public User $user,
        public string $token,
        public string $purpose = self::RESET,
    ) {}

    /** Tautan ke halaman reset password yang membawa token. */
    public function url(): string
    {
        return route('password.reset', ['token' => $this->token, 'email' => $this->user->email]);
    }

    public function envelope(): Envelope
    {
        return new Envelope(subject: $this->copy()['subject']);
    }

    public function content(): Content
    {
        return new Content(markdown: 'mail.password-link', with: [
            'copy' => $this->copy(),
            'brand' => InvitationMail::BRAND,
            'url' => $this->url(),
        ]);
    }

    /** @return array<string, string> */
    private function copy(): array
    {
        $app = InvitationMail::BRAND;
        $minutes = (int) config('auth.passwords.users.expire', 60);
        $change = $this->purpose === self::CHANGE;
        $locale = in_array($this->user->locale, User::LOCALES, true) ? $this->user->locale : config('app.locale');

        if ($locale === 'id') {
            return [
                'subject' => $change ? "Ganti password {$app}" : "Reset password {$app}",
                'heading' => $change ? 'Ganti password Anda' : 'Reset password Anda',
                'intro' => "Halo {$this->user->name}, ".($change
                    ? 'Anda meminta penggantian password dari halaman Pengaturan.'
                    : 'kami menerima permintaan reset password untuk akun Anda.'),
                'action' => 'Buat password baru',
                'expiry' => "Tautan ini berlaku {$minutes} menit dan hanya bisa dipakai satu kali.",
                'ignore' => 'Jika Anda tidak memintanya, abaikan email ini. Password Anda tidak akan berubah.',
            ];
        }

        return [
            'subject' => $change ? "Change your {$app} password" : "Reset your {$app} password",
            'heading' => $change ? 'Change your password' : 'Reset your password',
            'intro' => "Hi {$this->user->name}, ".($change
                ? 'you asked to change your password from the Settings page.'
                : 'we received a request to reset the password for your account.'),
            'action' => 'Set a new password',
            'expiry' => "This link is valid for {$minutes} minutes and can be used once.",
            'ignore' => 'If you did not ask for this, you can ignore this email. Your password will not change.',
        ];
    }
}
