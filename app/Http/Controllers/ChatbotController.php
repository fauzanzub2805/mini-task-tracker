<?php

namespace App\Http\Controllers;

use App\Ai\Agents\TaskAssistant;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;
use Laravel\Ai\Ai;
use Laravel\Ai\Exceptions\FailoverableException;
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

        $assistant = new TaskAssistant($request->user(), $data['history'] ?? []);

        try {
            try {
                $response = $assistant->prompt($data['message'], provider: $provider, model: $model);
            } catch (FailoverableException $exception) {
                // Model utama sedang penuh/kena limit: coba sekali lagi dengan model
                // teringan dari provider yang sama. Tidak diulang bila tool sudah
                // sempat jalan, supaya aksi tulis tidak terjadi dua kali.
                $fallback = config('services.chatbot.fallback_model') ?: Ai::textProvider($provider)->cheapestTextModel();
                if ($assistant->ranTools() || $fallback === $model) {
                    throw $exception;
                }
                Log::info('Chatbot pindah ke model cadangan', ['model' => $fallback, 'reason' => $exception->getMessage()]);
                $response = (new TaskAssistant($request->user(), $data['history'] ?? []))
                    ->prompt($data['message'], provider: $provider, model: $fallback);
            }
        } catch (Throwable $exception) {
            Log::warning('Chatbot gagal', ['error' => $exception->getMessage()]);

            return response()->json([
                'message' => $exception instanceof FailoverableException
                    ? 'Layanan AI sedang sibuk. Coba lagi sebentar lagi.'
                    : 'AI sedang tidak bisa dihubungi. Coba lagi sebentar lagi.',
            ], 502);
        }

        return response()->json(['reply' => trim((string) $response->text)]);
    }
}
