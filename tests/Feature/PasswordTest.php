<?php

namespace Tests\Feature;

use App\Http\Controllers\PasswordController;
use App\Mail\PasswordLinkMail;
use App\Models\User;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\Schema;

class PasswordTest extends ApiTestCase
{
    private function userWithPassword(string $password = 'old-password'): User
    {
        $user = $this->makeUser();
        $user->forceFill(['password_hash' => $password])->save();

        return $user->refresh();
    }

    public function test_no_password_reset_table_is_created(): void
    {
        // Token reset disimpan di cache; ERD tidak punya password_reset_tokens.
        $this->assertFalse(Schema::hasTable('password_reset_tokens'));
        $this->assertSame('cache', config('auth.passwords.users.driver'));
    }

    // ---------- Ganti password lewat email (Settings) ----------

    public function test_guest_cannot_request_change_link(): void
    {
        $this->postJson('/settings/password/email')->assertUnauthorized();
    }

    public function test_change_link_is_emailed_to_the_signed_in_user(): void
    {
        Mail::fake();
        $user = $this->userWithPassword();
        $user->forceFill(['locale' => 'id'])->save();

        $this->actingAs($user)->postJson('/settings/password/email')
            ->assertOk()->assertJsonPath('email', $user->email);

        Mail::assertSent(PasswordLinkMail::class, function (PasswordLinkMail $mail) use ($user) {
            return $mail->hasTo($user->email)
                && $mail->purpose === PasswordLinkMail::CHANGE
                && $mail->hasSubject('Ganti password Rekayasa Task Tracker')
                && str_contains($mail->url(), '/reset-password/'.$mail->token);
        });
        // Password belum berubah sampai tautan dipakai.
        $this->assertTrue(Hash::check('old-password', $user->refresh()->password_hash));
    }

    public function test_change_link_token_sets_a_new_password(): void
    {
        Mail::fake();
        $user = $this->userWithPassword();
        $this->actingAs($user)->postJson('/settings/password/email')->assertOk();

        $token = null;
        Mail::assertSent(PasswordLinkMail::class, function (PasswordLinkMail $mail) use (&$token) {
            $token = $mail->token;

            return true;
        });

        $this->postJson('/auth/reset-password', [
            'token' => $token,
            'email' => $user->email,
            'password' => 'changed-pass-7',
            'password_confirmation' => 'changed-pass-7',
        ])->assertOk();

        $this->assertTrue(Hash::check('changed-pass-7', $user->refresh()->password_hash));
    }

    public function test_change_link_is_throttled(): void
    {
        Mail::fake();
        $user = $this->userWithPassword();

        $this->actingAs($user)->postJson('/settings/password/email')->assertOk();
        $this->actingAs($user)->postJson('/settings/password/email')->assertStatus(429);

        Mail::assertSentCount(1);
    }

    public function test_change_link_reports_mail_failure(): void
    {
        Mail::shouldReceive('to')->andThrow(new \RuntimeException('SMTP down'));
        $user = $this->userWithPassword();

        $this->actingAs($user)->postJson('/settings/password/email')->assertStatus(503);
    }

    // ---------- Lupa password ----------

    public function test_forgot_and_reset_pages_render(): void
    {
        $this->withoutVite();

        $this->get('/forgot-password')->assertOk()->assertSee('"mode":"forgot"', false);
        $this->get('/reset-password/abc123?email=dewi@example.com')->assertOk()
            ->assertSee('"mode":"reset"', false)
            ->assertSee('"token":"abc123"', false);
    }

    public function test_reset_link_is_sent_to_registered_email(): void
    {
        Mail::fake();
        $user = $this->userWithPassword();

        $this->postJson('/auth/forgot-password', ['email' => strtoupper($user->email)])
            ->assertOk()->assertJsonPath('message', PasswordController::LINK_SENT);

        Mail::assertSent(PasswordLinkMail::class, function (PasswordLinkMail $mail) use ($user) {
            return $mail->hasTo($user->email)
                && $mail->purpose === PasswordLinkMail::RESET
                && $mail->hasSubject('Reset your Rekayasa Task Tracker password')
                && str_contains($mail->url(), '/reset-password/'.$mail->token);
        });
    }

    public function test_reset_email_renders_with_the_link(): void
    {
        $user = $this->userWithPassword();
        $mail = new PasswordLinkMail($user, 'tok123', PasswordLinkMail::RESET);

        $mail->assertSeeInHtml('Set a new password');
        $mail->assertSeeInHtml('/reset-password/tok123', false);
    }

    public function test_unknown_email_gets_the_same_response(): void
    {
        Mail::fake();

        $this->postJson('/auth/forgot-password', ['email' => 'nobody@example.com'])
            ->assertOk()->assertJsonPath('message', PasswordController::LINK_SENT);

        Mail::assertNothingSent();
    }

    public function test_forgot_password_hides_mail_failures(): void
    {
        Mail::shouldReceive('to')->andThrow(new \RuntimeException('SMTP down'));
        $user = $this->userWithPassword();

        $this->postJson('/auth/forgot-password', ['email' => $user->email])
            ->assertOk()->assertJsonPath('message', PasswordController::LINK_SENT);
    }

    public function test_user_can_reset_password_with_valid_token(): void
    {
        $user = $this->userWithPassword();
        $token = Password::createToken($user);

        $this->postJson('/auth/reset-password', [
            'token' => $token,
            'email' => $user->email,
            'password' => 'brand-new-pass',
            'password_confirmation' => 'brand-new-pass',
        ])->assertOk();

        $this->assertTrue(Hash::check('brand-new-pass', $user->refresh()->password_hash));
        $this->assertGuest();

        // Token hanya sekali pakai.
        $this->postJson('/auth/reset-password', [
            'token' => $token,
            'email' => $user->email,
            'password' => 'another-pass-1',
            'password_confirmation' => 'another-pass-1',
        ])->assertUnprocessable()->assertJsonValidationErrors('token');

        $this->postJson('/auth/login', ['email' => $user->email, 'password' => 'brand-new-pass'])->assertOk();
    }

    public function test_invalid_token_is_rejected(): void
    {
        $user = $this->userWithPassword();

        $this->postJson('/auth/reset-password', [
            'token' => 'not-a-real-token',
            'email' => $user->email,
            'password' => 'brand-new-pass',
            'password_confirmation' => 'brand-new-pass',
        ])->assertUnprocessable()->assertJsonValidationErrors('token');

        $this->assertTrue(Hash::check('old-password', $user->refresh()->password_hash));
    }
}
