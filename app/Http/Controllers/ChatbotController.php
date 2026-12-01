<?php

namespace App\Http\Controllers;

use App\Ai\Agents\TaskAssistant;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;
use Throwable;

/**
 * Endpoint AI Chatbot. Stateless: riwayat dikirim dari browser setiap kali,
 * tidak ada tabel tambahan. Semua aksi berjalan sebagai user yang login.
 */
class ChatbotController extends Controller
{
    public function message(Request $request): JsonResponse
    {
        $data = $request->validate([
            'message' => ['required', 'string', 'max:2000'],
            'history' => ['sometimes', 'array', 'max:20'],
            'history.*.role' => ['required', Rule::in(['user', 'assistant'])],
            'history.*.content' => ['required', 'string', 'max:4000'],
        ]);

        $provider = config('services.chatbot.provider');
        $model = config('services.chatbot.model') ?: null;

        if (blank(config("ai.providers.{$provider}.key"))) {
            return response()->json([
                'message' => 'AI Chatbot belum dikonfigurasi. Isi API key provider di file .env.',
            ], 503);
        }

        try {
            $response = (new TaskAssistant($request->user(), $data['history'] ?? []))
                ->prompt($data['message'], provider: $provider, model: $model);
        } catch (Throwable $exception) {
            Log::warning('Chatbot gagal', ['error' => $exception->getMessage()]);

            return response()->json([
                'message' => 'AI sedang tidak bisa dihubungi. Coba lagi sebentar lagi.',
            ], 502);
        }

        return response()->json(['reply' => trim((string) $response->text)]);
    }
}
