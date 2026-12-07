<?php

namespace Tests\Feature;

class SettingsTest extends ApiTestCase
{
    public function test_guests_are_redirected_and_api_returns_401(): void
    {
        $this->get('/settings')->assertRedirect('/login');
        $this->getJson('/settings/preferences')->assertUnauthorized();
        $this->patchJson('/settings/preferences', ['locale' => 'id'])->assertUnauthorized();
    }

    public function test_settings_page_renders_with_preferences_and_locale(): void
    {
        $this->withoutVite();
        $user = $this->makeUser('staff');
        $user->forceFill(['locale' => 'id'])->save();

        $this->actingAs($user)->get('/settings')
            ->assertOk()
            ->assertViewIs('dashboard')
            ->assertSee('Settings · Rekayasa Task Tracker')
            ->assertSee('<html lang="id">', false)
            ->assertSee('"page":"settings"', false)
            ->assertSee('"locale":"id"', false)
            ->assertSee('"email_notifications":true', false);
    }

    public function test_defaults_are_returned(): void
    {
        $user = $this->makeUser();

        $this->actingAs($user)->getJson('/settings/preferences')
            ->assertOk()
            ->assertExactJson(['data' => [
                'locale' => 'en',
                'email_notifications' => true,
                'whatsapp_notifications' => false,
                'whatsapp_number' => null,
            ]]);
    }

    public function test_user_can_update_each_preference(): void
    {
        $user = $this->makeUser();

        $this->actingAs($user)->patchJson('/settings/preferences', ['locale' => 'id'])
            ->assertOk()->assertJsonPath('data.locale', 'id');
        $this->actingAs($user)->patchJson('/settings/preferences', ['email_notifications' => false])
            ->assertOk()->assertJsonPath('data.email_notifications', false);
        $this->actingAs($user)->patchJson('/settings/preferences', ['whatsapp_number' => '+62 811-1280-528'])
            ->assertOk()->assertJsonPath('data.whatsapp_number', '628111280528');
        $this->actingAs($user)->patchJson('/settings/preferences', ['whatsapp_notifications' => true])
            ->assertOk()->assertJsonPath('data.whatsapp_notifications', true);

        $user->refresh();
        $this->assertSame('id', $user->locale);
        $this->assertFalse($user->email_notifications);
        $this->assertTrue($user->whatsapp_notifications);
    }

    public function test_invalid_values_are_rejected(): void
    {
        $user = $this->makeUser();

        $this->actingAs($user)->patchJson('/settings/preferences', ['locale' => 'fr'])
            ->assertUnprocessable()->assertJsonValidationErrors('locale');
        $this->actingAs($user)->patchJson('/settings/preferences', ['whatsapp_number' => '0812abc'])
            ->assertUnprocessable()->assertJsonValidationErrors('whatsapp_number');
    }

    public function test_whatsapp_needs_a_number_and_clearing_it_turns_whatsapp_off(): void
    {
        $user = $this->makeUser();

        $this->actingAs($user)->patchJson('/settings/preferences', ['whatsapp_notifications' => true])
            ->assertUnprocessable()->assertJsonValidationErrors('whatsapp_number');

        $this->actingAs($user)->patchJson('/settings/preferences', ['whatsapp_number' => '628123456789', 'whatsapp_notifications' => true])
            ->assertOk();
        $this->actingAs($user)->patchJson('/settings/preferences', ['whatsapp_number' => ''])
            ->assertOk()
            ->assertJsonPath('data.whatsapp_number', null)
            ->assertJsonPath('data.whatsapp_notifications', false);
    }
}
