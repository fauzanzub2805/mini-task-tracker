<?php

namespace App\Ai\Tools;

use Closure;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Validation\ValidationException;
use Laravel\Ai\Contracts\Tool;
use Laravel\Ai\Tools\Request;
use Stringable;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

/**
 * Tool chatbot generik: nama, deskripsi, skema, dan handler diberikan saat
 * dibuat. Penolakan izin, data tidak ditemukan, dan galat validasi dikirim
 * balik ke model sebagai teks agar ia bisa menjelaskannya ke user.
 */
class ActionTool implements Tool
{
    /**
     * @param  Closure(JsonSchema): array  $schema
     * @param  Closure(Request): mixed  $handler
     */
    private ?Closure $onRun = null;

    public function __construct(
        private string $name,
        private string $description,
        private Closure $schema,
        private Closure $handler,
    ) {}

    /** Dipanggil setiap kali tool ini benar-benar dijalankan oleh model. */
    public function onRun(Closure $callback): static
    {
        $this->onRun = $callback;

        return $this;
    }

    public function name(): string
    {
        return $this->name;
    }

    public function description(): Stringable|string
    {
        return $this->description;
    }

    public function schema(JsonSchema $schema): array
    {
        return ($this->schema)($schema);
    }

    public function handle(Request $request): Stringable|string
    {
        if ($this->onRun) {
            ($this->onRun)();
        }

        try {
            $result = ($this->handler)($request);
        } catch (AuthorizationException) {
            return 'DITOLAK: user tidak punya izin untuk aksi ini berdasarkan perannya.';
        } catch (ModelNotFoundException) {
            return 'TIDAK DITEMUKAN: data dengan id tersebut tidak ada.';
        } catch (ValidationException $exception) {
            return 'VALIDASI GAGAL: '.implode(' ', $exception->validator->errors()->all());
        } catch (HttpExceptionInterface $exception) {
            return $exception->getStatusCode() === 403
                ? 'DITOLAK: user tidak punya izin untuk aksi ini berdasarkan perannya.'
                : 'GAGAL: '.($exception->getMessage() ?: 'permintaan tidak bisa diproses.');
        }

        return is_string($result) ? $result : json_encode($result, JSON_UNESCAPED_UNICODE);
    }
}
