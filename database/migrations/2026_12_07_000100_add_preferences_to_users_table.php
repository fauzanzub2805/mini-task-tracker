<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Preferensi pribadi untuk halaman Settings: bahasa antarmuka dan saluran notifikasi.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('locale', 2)->default('en');
            $table->boolean('email_notifications')->default(true);
            $table->boolean('whatsapp_notifications')->default(false);
            $table->string('whatsapp_number', 20)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn(['locale', 'email_notifications', 'whatsapp_notifications', 'whatsapp_number']);
        });
    }
};
