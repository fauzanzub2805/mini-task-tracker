<?php

namespace Tests\Feature;

use App\Http\Controllers\PasswordController;
use App\Models\User;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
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

    // ---------- Ganti password (Settings) ----------

    public function test_guest_cannot_change_password(): void
    {
        $this->putJson('/settings/password', [])->assertUnauthorized();
    }

    public function test_user_can_change_password(): void
    {
        $user = $this->userWithPassword();

        $this->actingAs($user)->putJson('/settings/password', [
            'current_password' => 'old-password',
            'password' => 'new-password-123',
            'password_confirmation' => 'new-password-123',
        ])->assertOk()->assertJsonPath('message', 'Password updated.');

        $this->assertTrue(Hash::check('new-password-123', $user->refresh()->password_hash));
        $this->assertAuthenticatedAs($user);
    }

    public function test_change_password_requires_correct_current_password(): void
    {
        $user = $this->userWithPassword();

        $this->actingAs($user)->putJson('/settings/password', [
            'current_password' => 'wrong-password',
            'password' => 'new-password-123',
            'password_confirmation' => 'new-password-123',
        ])->assertUnprocessable()->assertJsonValidationErrors('current_password');

        $this->assertTrue(Hash::check('old-password', $user->refresh()->password_hash));
    }

    public function test_change_password_validates_new_password(): void
    {
        $user = $this->userWithPassword();
        $send = fn (array $body) => $this->actingAs($user)->putJson('/settings/password', $body + ['current_password' => 'old-password']);

        $send(['password' => 'short', 'password_confirmation' => 'short'])->assertJsonValidationErrors('password');
        $send(['password' => 'new-password-123', 'password_confirmation' => 'different-123'])->assertJsonValidationErrors('password');
        $send(['password' => 'old-password', 'password_confirmation' => 'old-password'])->assertJsonValidationErrors('password');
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
        Notification::fake();
        $user = $this->userWithPassword();

        $this->postJson('/auth/forgot-password', ['email' => strtoupper($user->email)])
            ->assertOk()->assertJsonPath('message', PasswordController::LINK_SENT);

        Notification::assertSentTo($user, ResetPassword::class, function (ResetPassword $notification) use ($user) {
            $url = $notification->toMail($user)->actionUrl;

            return str_contains($url, '/reset-password/'.$notification->token);
        });
    }

    public function test_unknown_email_gets_the_same_response(): void
    {
        Notification::fake();

        $this->postJson('/auth/forgot-password', ['email' => 'nobody@example.com'])
            ->assertOk()->assertJsonPath('message', PasswordController::LINK_SENT);

        Notification::assertNothingSent();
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
