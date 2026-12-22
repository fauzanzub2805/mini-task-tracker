<?php

namespace Tests\Feature;

use App\Http\Controllers\InvitationController;
use App\Mail\InvitationMail;
use App\Models\Invitation;
use App\Models\User;
use Illuminate\Support\Facades\Mail;
use RuntimeException;
use Spatie\Permission\Models\Role;

/** Halaman Invitation (admin), email undangan, dan halaman registrasi. */
class InvitationPageTest extends ApiTestCase
{
    private function invitation(string $email, array $attributes = []): Invitation
    {
        return Invitation::create($attributes + [
            'email' => $email,
            'token' => bin2hex(random_bytes(32)),
            'role_id' => Role::findByName('staff', 'web')->id,
            'status' => 'pending',
            'expires_at' => now()->addMinutes(10),
        ]);
    }

    // ---------- Halaman admin ----------

    public function test_admin_opens_the_invitation_page_and_gets_the_menu_flag(): void
    {
        $this->actingAs($this->makeUser('admin'))
            ->get('/invitations', ['Accept' => 'text/html'])
            ->assertOk()
            ->assertViewIs('dashboard')
            ->assertSee('Invitations · Rekayasa Task Tracker')
            ->assertSee('"page":"invitations"', false)
            ->assertSee('"can":{"invite":true}', false);
    }

    public function test_non_admins_cannot_open_the_page_and_get_no_menu_flag(): void
    {
        foreach (['manager', 'staff'] as $role) {
            $this->actingAs($this->makeUser($role));
            $this->get('/invitations', ['Accept' => 'text/html'])->assertForbidden();
            $this->get('/dashboard')->assertOk()->assertSee('"can":{"invite":false}', false);
        }
    }

    public function test_guest_cannot_open_the_invitation_page(): void
    {
        // Sama seperti halaman lain di aplikasi ini: tamu menerima 401.
        $this->get('/invitations', ['Accept' => 'text/html'])->assertUnauthorized();
    }

    // ---------- Daftar ----------

    public function test_list_reports_display_state_inviter_counts_and_ttl(): void
    {
        $admin = $this->makeUser('admin');
        $this->invitation('aktif@example.com', ['invited_by_id' => $admin->id]);
        $this->invitation('telat@example.com', ['expires_at' => now()->subMinute()]);
        $this->invitation('gabung@example.com', ['status' => 'accepted', 'accepted_at' => now()]);
        $this->invitation('batal@example.com', ['status' => 'revoked']);

        $res = $this->actingAs($admin)->getJson('/invitations')->assertOk()
            ->assertJsonCount(4, 'data')
            ->assertJsonPath('counts', ['all' => 4, 'pending' => 1, 'expired' => 1, 'accepted' => 1, 'revoked' => 1])
            ->assertJsonPath('ttl_minutes', InvitationController::TTL_MINUTES)
            ->assertJsonMissingPath('data.0.token');

        $rows = collect($res->json('data'))->keyBy('email');
        $this->assertSame('pending', $rows['aktif@example.com']['state']);
        $this->assertSame($admin->name, $rows['aktif@example.com']['invited_by']['name']);
        $this->assertSame('expired', $rows['telat@example.com']['state']);
        $this->assertSame('pending', $rows['telat@example.com']['status']);
        $this->assertNull($rows['telat@example.com']['invited_by']);
        $this->assertSame('accepted', $rows['gabung@example.com']['state']);
        $this->assertSame('revoked', $rows['batal@example.com']['state']);
    }

    public function test_list_filters_by_display_state_and_searches_email(): void
    {
        $this->invitation('aktif@example.com');
        $this->invitation('telat@example.com', ['expires_at' => now()->subMinute()]);
        $this->invitation('a_b@example.com', ['status' => 'revoked']);
        $this->actingAs($this->makeUser('admin'));

        $this->getJson('/invitations?status=pending')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.email', 'aktif@example.com');
        $this->getJson('/invitations?status=expired')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.email', 'telat@example.com');
        $this->getJson('/invitations?status=unknown')->assertUnprocessable();

        $this->getJson('/invitations?q=TELAT')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.email', 'telat@example.com')
            // Hitungan tab tidak ikut tersaring.
            ->assertJsonPath('counts.all', 3);
        // "_" dan "%" dicari apa adanya, bukan sebagai wildcard.
        $this->getJson('/invitations?q=a_b')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/invitations?q=%25')->assertOk()->assertJsonCount(0, 'data');
    }

    // ---------- Kirim & kirim ulang ----------

    public function test_invite_by_role_name_sends_the_registration_link_by_email(): void
    {
        Mail::fake();
        $admin = $this->makeUser('admin');

        $this->actingAs($admin)->postJson('/invitations', ['email' => 'Baru@Example.com', 'role' => 'manager'])
            ->assertCreated()
            ->assertJsonPath('data.email', 'baru@example.com')
            ->assertJsonPath('data.role.name', 'manager')
            ->assertJsonPath('data.state', 'pending')
            ->assertJsonPath('data.invited_by.id', $admin->id)
            ->assertJsonPath('meta.mail_sent', true)
            ->assertJsonMissingPath('data.token');

        $invitation = Invitation::where('email', 'baru@example.com')->firstOrFail();
        Mail::assertSent(InvitationMail::class, fn (InvitationMail $mail) => $mail->hasTo('baru@example.com')
            && $mail->url() === url('/register?token='.$invitation->token));
    }

    public function test_invitation_email_follows_the_inviter_language(): void
    {
        $admin = $this->makeUser('admin');
        $invitation = $this->invitation('baru@example.com')->load('role');

        $english = new InvitationMail($invitation, $admin, 10);
        $english->assertHasSubject("You're invited to Rekayasa Task Tracker");
        $english->assertSeeInText($admin->name.' invited you');
        $english->assertSeeInText('as Staff');
        // Kop dan kaki email memakai nama produk, bukan APP_NAME bawaan.
        $english->assertSeeInHtml('© '.date('Y').' Rekayasa Task Tracker', false);
        $english->assertSeeInHtml('/register?token='.$invitation->token, false);

        $admin->forceFill(['locale' => 'id'])->save();
        $indonesian = new InvitationMail($invitation, $admin, 10);
        $indonesian->assertHasSubject('Undangan bergabung ke Rekayasa Task Tracker');
        $indonesian->assertSeeInText('berlaku 10 menit');
    }

    public function test_unknown_role_name_and_registered_email_are_rejected(): void
    {
        Mail::fake();
        $this->actingAs($this->makeUser('admin'));

        $this->postJson('/invitations', ['email' => 'x@example.com', 'role' => 'owner'])
            ->assertUnprocessable()->assertJsonValidationErrors('role_id');
        $this->postJson('/invitations', ['email' => $this->makeUser()->email, 'role' => 'staff'])
            ->assertUnprocessable()->assertJsonValidationErrors('email');

        Mail::assertNothingSent();
        $this->assertSame(0, Invitation::count());
    }

    public function test_resend_replaces_the_token_and_reopens_a_revoked_or_expired_invitation(): void
    {
        Mail::fake();
        $old = $this->invitation('ulang@example.com', ['status' => 'revoked', 'expires_at' => now()->subHour()]);
        $oldToken = $old->token;

        $this->actingAs($this->makeUser('admin'))
            ->postJson('/invitations', ['email' => 'ulang@example.com', 'role' => 'staff'])
            ->assertCreated()->assertJsonPath('data.id', $old->id)->assertJsonPath('data.state', 'pending');

        $this->assertSame(1, Invitation::count());
        $this->assertNotSame($oldToken, $old->fresh()->token);
        $this->getJson('/invitations/'.$oldToken)->assertNotFound();
        $this->getJson('/invitations/'.$old->fresh()->token)->assertOk();
    }

    public function test_invitation_is_kept_and_flagged_when_the_email_cannot_be_sent(): void
    {
        Mail::shouldReceive('to')->once()->andThrow(new RuntimeException('SMTP down'));

        $this->actingAs($this->makeUser('admin'))
            ->postJson('/invitations', ['email' => 'gagal@example.com', 'role' => 'staff'])
            ->assertCreated()->assertJsonPath('meta.mail_sent', false);

        $this->assertDatabaseHas('invitations', ['email' => 'gagal@example.com', 'status' => 'pending']);
    }

    // ---------- Halaman registrasi ----------

    public function test_register_page_shows_the_invited_email_and_role_for_a_valid_token(): void
    {
        $invitation = $this->invitation('baru@example.com');

        $this->get('/register?token='.$invitation->token)
            ->assertOk()
            ->assertViewIs('auth.register')
            ->assertHeader('Referrer-Policy', 'no-referrer')
            ->assertSee('data-register-app', false)
            ->assertSee('"valid":true', false)
            ->assertSee('"email":"baru@example.com"', false)
            ->assertSee('"role":"staff"', false)
            ->assertSee('"token":"'.$invitation->token.'"', false);
    }

    public function test_register_page_hides_invitation_details_for_unusable_tokens(): void
    {
        $tokens = [
            $this->invitation('telat@example.com', ['expires_at' => now()->subMinute()])->token,
            $this->invitation('batal@example.com', ['status' => 'revoked'])->token,
            $this->invitation('gabung@example.com', ['status' => 'accepted'])->token,
            'tidak-ada',
        ];

        foreach ($tokens as $token) {
            $this->get('/register?token='.$token)->assertOk()
                ->assertSee('"valid":false', false)
                ->assertSee('"email":""', false)
                ->assertDontSee('example.com');
        }
        $this->get('/register')->assertOk()->assertSee('"valid":false', false);
    }

    public function test_invited_person_registers_from_the_emailed_link_and_becomes_a_member(): void
    {
        Mail::fake();
        $this->actingAs($this->makeUser('admin'))
            ->postJson('/invitations', ['email' => 'baru@example.com', 'role' => 'manager'])->assertCreated();
        $this->postJson('/auth/logout')->assertOk();
        $token = Invitation::where('email', 'baru@example.com')->value('token');

        $this->get('/register?token='.$token)->assertOk()->assertSee('"valid":true', false);
        $this->postJson('/auth/register', ['token' => $token, 'name' => 'Peserta Baru', 'password' => 'rahasia123'])
            ->assertCreated();

        $user = User::where('email', 'baru@example.com')->firstOrFail();
        $this->assertTrue($user->hasRole('manager'));
        $this->assertAuthenticatedAs($user);
        $this->get('/register?token='.$token)->assertOk()->assertSee('"valid":false', false);
    }
}
