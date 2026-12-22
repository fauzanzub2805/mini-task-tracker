<?php

namespace App\Mail;

use App\Models\Invitation;
use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * Email undangan: satu-satunya tempat token muncul (tautan registrasi).
 * Bahasa mengikuti preferensi admin pengundang (en | id).
 */
class InvitationMail extends Mailable
{
    use Queueable, SerializesModels;

    /** Nama produk di email; sama dengan yang tampil di aplikasi (APP_NAME bisa masih bawaan). */
    public const BRAND = 'Rekayasa Task Tracker';

    public function __construct(
        public Invitation $invitation,
        public ?User $inviter,
        public int $ttlMinutes,
    ) {}

    /** Tautan registrasi yang membawa token undangan. */
    public function url(): string
    {
        return url('/register?token='.$this->invitation->token);
    }

    public function envelope(): Envelope
    {
        return new Envelope(subject: $this->copy()['subject']);
    }

    public function content(): Content
    {
        return new Content(markdown: 'mail.invitation', with: [
            'copy' => $this->copy(),
            'brand' => self::BRAND,
            'url' => $this->url(),
        ]);
    }

    /** @return array<string, string> */
    private function copy(): array
    {
        $app = self::BRAND;
        $inviter = $this->inviter?->name;
        $role = $this->invitation->role?->name ?? 'staff';
        $minutes = $this->ttlMinutes;
        $locale = in_array($this->inviter?->locale, User::LOCALES, true) ? $this->inviter->locale : config('app.locale');

        if ($locale === 'id') {
            $roles = ['admin' => 'Admin', 'manager' => 'Manajer', 'staff' => 'Staf'];

            return [
                'subject' => "Undangan bergabung ke {$app}",
                'heading' => 'Anda diundang',
                'intro' => ($inviter ? "{$inviter} mengundang Anda" : 'Anda diundang')
                    ." bergabung ke {$app} sebagai ".($roles[$role] ?? $role).'.',
                'action' => 'Buat akun',
                'expiry' => "Tautan ini berlaku {$minutes} menit dan hanya bisa dipakai satu kali. Bila sudah kedaluwarsa, minta admin mengirim ulang undangan.",
                'ignore' => 'Jika Anda tidak merasa diundang, abaikan email ini.',
            ];
        }

        $roles = ['admin' => 'Admin', 'manager' => 'Manager', 'staff' => 'Staff'];

        return [
            'subject' => "You're invited to {$app}",
            'heading' => "You're invited",
            'intro' => ($inviter ? "{$inviter} invited you" : 'You have been invited')
                ." to join {$app} as ".($roles[$role] ?? $role).'.',
            'action' => 'Create your account',
            'expiry' => "This link is valid for {$minutes} minutes and can be used once. If it has expired, ask your admin to resend the invitation.",
            'ignore' => 'If you were not expecting this invitation, you can ignore this email.',
        ];
    }
}
