<?php

namespace App\Http\Controllers;

use App\Http\Requests\UpdateSettingsRequest;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SettingsController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return response()->json(['data' => self::payload($request->user())]);
    }

    public function update(UpdateSettingsRequest $request): JsonResponse
    {
        $user = $request->user();
        $data = $request->validated();

        // Mengosongkan nomor otomatis mematikan notifikasi WhatsApp.
        if (array_key_exists('whatsapp_number', $data) && $data['whatsapp_number'] === null) {
            $data['whatsapp_notifications'] = false;
        }

        $user->forceFill($data)->save();

        return response()->json(['data' => self::payload($user)]);
    }

    /** @return array<string, mixed> */
    public static function payload(User $user): array
    {
        return [
            'locale' => $user->locale ?? 'en',
            'email_notifications' => (bool) ($user->email_notifications ?? true),
            'whatsapp_notifications' => (bool) ($user->whatsapp_notifications ?? false),
            'whatsapp_number' => $user->whatsapp_number,
        ];
    }
}
