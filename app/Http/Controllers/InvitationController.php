<?php

namespace App\Http\Controllers;

use App\Http\Requests\StoreInvitationRequest;
use App\Http\Resources\InvitationResource;
use App\Mail\InvitationMail;
use App\Models\Invitation;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Throwable;

class InvitationController extends Controller
{
    /** Masa berlaku token undangan (menit). */
    public const TTL_MINUTES = 10;

    /**
     * Halaman Invitation (HTML, khusus admin) dan daftar undangan (JSON)
     * berbagi URL. Filter `status` memakai keadaan tampilan: pending berarti
     * masih berlaku, expired berarti pending yang sudah lewat expires_at.
     */
    public function index(Request $request)
    {
        Gate::authorize('invitation.view');

        if ($this->wantsHtml($request)) {
            return view('dashboard');
        }

        $request->validate([
            'status' => ['nullable', Rule::in(Invitation::STATES)],
            'q' => ['nullable', 'string', 'max:255'],
        ]);

        $search = mb_strtolower(trim((string) $request->query('q', '')));

        $invitations = Invitation::query()
            ->with(['role', 'invitedBy'])
            ->when($request->filled('status'), fn ($q) => $q->inState($request->status))
            // Email disimpan lowercase; wildcard LIKE dari input di-escape.
            ->when($search !== '', fn ($q) => $q->where('email', 'like', '%'.addcslashes($search, '%_\\').'%'))
            ->orderByDesc('created_at')->orderByDesc('id')
            ->paginate(25);

        return InvitationResource::collection($invitations)->additional([
            'counts' => $this->counts(),
            'ttl_minutes' => self::TTL_MINUTES,
        ]);
    }

    public function store(StoreInvitationRequest $request): JsonResponse
    {
        Gate::authorize('invitation.create');

        // invitations.email UNIQUE: satu baris per alamat, undangan ulang menyegarkan baris yang sama.
        $invitation = Invitation::firstOrNew(['email' => $request->email]);

        if ($invitation->exists && $invitation->status === Invitation::STATUS_ACCEPTED) {
            throw ValidationException::withMessages(['email' => 'Undangan untuk email ini sudah diterima.']);
        }

        $invitation->fill([
            'token' => bin2hex(random_bytes(32)), // 64 karakter hex dari CSPRNG
            'invited_by_id' => $request->user()->id,
            'role_id' => $request->role_id,
            'status' => Invitation::STATUS_PENDING,
            'expires_at' => now()->addMinutes(self::TTL_MINUTES),
            'accepted_at' => null,
        ])->save();

        $invitation->load(['role', 'invitedBy']);

        // Undangan tetap tersimpan walau email gagal terkirim; admin bisa mengirim ulang.
        $mailSent = true;
        try {
            Mail::to($invitation->email)->send(new InvitationMail($invitation, $request->user(), self::TTL_MINUTES));
        } catch (Throwable $e) {
            report($e);
            $mailSent = false;
        }

        return (new InvitationResource($invitation))
            ->additional(['meta' => ['mail_sent' => $mailSent]])
            ->response()->setStatusCode(201);
    }

    /** Publik: memvalidasi token sebelum form registrasi ditampilkan. */
    public function show(string $token): JsonResponse
    {
        $invitation = Invitation::with('role')->where('token', $token)->first();

        abort_if(! $invitation, 404, 'Undangan tidak ditemukan.');

        if (! $invitation->isUsable()) {
            return response()->json(['message' => 'Undangan sudah terpakai, dicabut, atau kedaluwarsa.'], 422);
        }

        return response()->json(['data' => [
            'email' => $invitation->email,
            'role' => $invitation->role->name,
            'expires_at' => $invitation->expires_at,
        ]]);
    }

    /**
     * Publik: halaman registrasi dari tautan email (/register?token=...).
     * Token diperiksa di server; tautan yang tidak berlaku tidak membocorkan
     * email atau peran undangan.
     */
    public function registerPage(Request $request): Response
    {
        $token = (string) $request->query('token', '');
        $invitation = $token !== '' ? Invitation::with('role')->where('token', $token)->first() : null;
        $usable = (bool) $invitation?->isUsable();

        return response()
            ->view('auth.register', ['registerOptions' => [
                'valid' => $usable,
                'token' => $usable ? $token : '',
                'email' => $usable ? $invitation->email : '',
                'role' => $usable ? $invitation->role->name : null,
            ]])
            // Token ada di query string: jangan ikut terkirim sebagai Referer.
            ->header('Referrer-Policy', 'no-referrer');
    }

    /** Hanya undangan pending yang bisa dicabut. */
    public function destroy(Invitation $invitation): InvitationResource
    {
        Gate::authorize('invitation.revoke');

        if ($invitation->status !== Invitation::STATUS_PENDING) {
            throw ValidationException::withMessages(['invitation' => 'Hanya undangan berstatus pending yang bisa dicabut.']);
        }

        $invitation->update(['status' => Invitation::STATUS_REVOKED]);

        return new InvitationResource($invitation->load(['role', 'invitedBy']));
    }

    /**
     * Jumlah undangan per keadaan tampilan untuk tab filter.
     *
     * @return array<string, int>
     */
    private function counts(): array
    {
        $byStatus = Invitation::query()->selectRaw('status, count(*) as total')->groupBy('status')->pluck('total', 'status');
        $expired = Invitation::query()->inState(Invitation::STATE_EXPIRED)->count();
        $pendingRows = (int) ($byStatus[Invitation::STATUS_PENDING] ?? 0);

        return [
            'all' => (int) $byStatus->sum(),
            Invitation::STATUS_PENDING => $pendingRows - $expired,
            Invitation::STATE_EXPIRED => $expired,
            Invitation::STATUS_ACCEPTED => (int) ($byStatus[Invitation::STATUS_ACCEPTED] ?? 0),
            Invitation::STATUS_REVOKED => (int) ($byStatus[Invitation::STATUS_REVOKED] ?? 0),
        ];
    }
}
