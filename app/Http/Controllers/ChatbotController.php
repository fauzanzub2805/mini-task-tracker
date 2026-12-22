<?php

namespace App\Http\Controllers;

use App\Ai\Agents\TaskAssistant;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;
use Laravel\Ai\Ai;
use Laravel\Ai\Exceptions\FailoverableException;
use Laravel\Ai\Responses\AgentResponse;
use Throwable;

/**
 * Endpoint AI Chatbot. Stateless: riwayat dikirim dari browser setiap kali,
 * tidak ada tabel tambahan. Semua aksi berjalan sebagai user yang login.
 */
class ChatbotController extends Controller
{
    /** Batas tunggu per panggilan ke provider; model yang macet cepat dilewati. */
    private const TIMEOUT_SECONDS = 25;

    public function message(Request $request): JsonResponse
    {
        $data = $request->validate([
            'message' => ['required', 'string', 'max:2000'],
            'history' => ['sometimes', 'array', 'max:20'],
            'history.*.role' => ['required', Rule::in(['user', 'assistant'])],
            'history.*.content' => ['required', 'string', 'max:4000'],
        ]);

        $provider = config('services.chatbot.provider');
        if (blank(config("ai.providers.{$provider}.key"))) {
            return response()->json([
                'message' => 'AI Chatbot belum dikonfigurasi. Isi API key provider di file .env.',
            ], 503);
        }

        try {
            $response = $this->ask($request->user(), $data, $provider);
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

    /**
     * Model utama = model teringan provider (paling cepat dan jarang penuh di
     * paket gratis); bila penuh, kena limit, atau timeout, coba sekali dengan
     * model cadangan. Tidak diulang bila aksi tulis sudah sempat jalan, supaya
     * tidak terjadi dua kali.
     *
     * @param  array{message: string, history?: list<array{role: string, content: string}>}  $data
     */
    private function ask(User $user, array $data, string $provider): AgentResponse
    {
        $models = array_values(array_unique([
            config('services.chatbot.model') ?: Ai::textProvider($provider)->cheapestTextModel(),
            config('services.chatbot.fallback_model') ?: Ai::textProvider($provider)->defaultTextModel(),
        ]));

        foreach ($models as $index => $model) {
            $assistant = new TaskAssistant($user, $data['history'] ?? []);

            try {
                return $assistant->prompt($data['message'], provider: $provider, model: $model, timeout: self::TIMEOUT_SECONDS);
            } catch (FailoverableException $exception) {
                if ($assistant->ranWriteTools() || ! isset($models[$index + 1])) {
                    throw $exception;
                }
                Log::info('Chatbot pindah ke model cadangan', ['from' => $model, 'to' => $models[$index + 1], 'reason' => $exception->getMessage()]);
            }
        }

        throw new \LogicException('Tidak ada model chatbot yang bisa dicoba.');
    }
}
