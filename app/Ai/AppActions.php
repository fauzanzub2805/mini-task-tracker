<?php

namespace App\Ai;

use App\Http\Controllers\ActivityController;
use App\Http\Controllers\CommentController;
use App\Http\Controllers\ProjectController;
use App\Http\Controllers\ProjectMemberController;
use App\Http\Controllers\TaskController;
use App\Http\Requests\ListTasksRequest;
use App\Http\Requests\StoreCommentRequest;
use App\Http\Requests\StoreProjectMemberRequest;
use App\Http\Requests\StoreProjectRequest;
use App\Http\Requests\StoreTaskRequest;
use App\Http\Requests\UpdateProjectMemberRequest;
use App\Http\Requests\UpdateProjectRequest;
use App\Http\Requests\UpdateTaskRequest;
use App\Http\Resources\TaskResource;
use App\Models\Priority;
use App\Models\Project;
use App\Models\Task;
use App\Models\User;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Routing\Route;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Spatie\Permission\Models\Role;

/**
 * Jembatan antara tools chatbot dan controller yang sudah ada.
 *
 * Setiap aksi dijalankan lewat Form Request + controller yang sama dengan UI,
 * sehingga pagar role (lapis 1 & 2), validasi, log aktivitas, dan notifikasi
 * berlaku persis sama. Chatbot tidak pernah menulis ke database sendiri.
 */
class AppActions
{
    /** Batas baris per jawaban tool agar hemat token. */
    private const LIST_LIMIT = 50;

    public function __construct(private User $user) {}

    public function user(): User
    {
        return $this->user;
    }

    /** @return list<array<string, mixed>> */
    public function listProjects(): array
    {
        $response = app(ProjectController::class)->index($this->request('GET'));

        return collect($response->response($this->request('GET'))->getData(true)['data'] ?? [])
            ->map(fn (array $project) => $this->compactProject($project))
            ->all();
    }

    /** @return array<string, mixed> */
    public function showProject(int $projectId): array
    {
        $project = Project::findOrFail($projectId);
        $resource = app(ProjectController::class)->show($this->request('GET'), $project);

        return $this->compactProject($this->resolve($resource));
    }

    /** @return array<string, mixed> */
    public function createProject(array $input): array
    {
        $form = $this->form(StoreProjectRequest::class, 'POST', $input);
        $response = app(ProjectController::class)->store($form);

        return $this->compactProject($response->getData(true)['data'] ?? $response->getData(true));
    }

    /** @return array<string, mixed> */
    public function updateProject(int $projectId, array $input): array
    {
        $project = Project::findOrFail($projectId);
        $form = $this->form(UpdateProjectRequest::class, 'PATCH', $input, ['project' => $project]);

        return $this->compactProject($this->resolve(app(ProjectController::class)->update($form, $project)));
    }

    public function deleteProject(int $projectId): string
    {
        $project = Project::findOrFail($projectId);
        $response = app(ProjectController::class)->destroy($project);

        return $response->getStatusCode() === 204
            ? "Project \"{$project->name}\" berhasil dihapus."
            : ($response->getData(true)['message'] ?? 'Project tidak bisa dihapus.');
    }

    /** @return list<array<string, mixed>> */
    public function listTasks(int $projectId, array $filters = []): array
    {
        $project = Project::findOrFail($projectId);
        $form = $this->form(ListTasksRequest::class, 'GET', $filters, ['project' => $project]);
        $collection = app(TaskController::class)->index($form, $project);

        return collect($collection->response($form)->getData(true)['data'] ?? [])
            ->map(fn (array $task) => $this->compactTask($task))
            ->all();
    }

    /**
     * Task yang ditugaskan ke user ini di semua project yang boleh ia lihat.
     *
     * @return list<array<string, mixed>>
     */
    public function myTasks(?string $status = null): array
    {
        return Task::query()
            ->with(['priority', 'project', 'assignees'])
            ->whereIn('project_id', Project::query()->visibleTo($this->user)->select('projects.id'))
            ->assignedTo($this->user->id)
            ->when($status, fn ($q) => $q->where('status', $status))
            ->orderByRaw('due_date is null, due_date asc')
            ->limit(50)
            ->get()
            ->filter(fn (Task $task) => $this->user->can('view', $task))
            ->map(fn (Task $task) => $this->compactTask($this->resolve(new TaskResource($task))))
            ->values()
            ->all();
    }

    /** @return array<string, mixed> */
    public function showTask(int $taskId): array
    {
        $task = Task::findOrFail($taskId);

        return $this->compactTask($this->resolve(app(TaskController::class)->show($task)), withDescription: true);
    }

    /** @return array<string, mixed> */
    public function createTask(int $projectId, array $input): array
    {
        $project = Project::findOrFail($projectId);
        $form = $this->form(StoreTaskRequest::class, 'POST', $input, ['project' => $project]);
        $response = app(TaskController::class)->store($form, $project);

        return $this->compactTask($response->getData(true)['data'] ?? $response->getData(true));
    }

    /** @return array<string, mixed> */
    public function updateTask(int $taskId, array $input): array
    {
        $task = Task::findOrFail($taskId);
        $form = $this->form(UpdateTaskRequest::class, 'PATCH', $input, ['task' => $task]);

        return $this->compactTask($this->resolve(app(TaskController::class)->update($form, $task)));
    }

    public function deleteTask(int $taskId): string
    {
        $task = Task::findOrFail($taskId);

        $this->asUser('DELETE', fn () => app(TaskController::class)->destroy($task));

        return "Task \"{$task->title}\" berhasil dihapus.";
    }

    // ---------------------------------------------------------------
    // Jadwal & tanggal
    // ---------------------------------------------------------------

    /**
     * Jadwal task (yang punya deadline) di semua project yang boleh dilihat
     * user, urut deadline. Bisa dibatasi rentang tanggal, project, status,
     * hanya yang terlambat, atau hanya milik user ini.
     *
     * @return array<string, mixed>
     */
    public function schedule(array $filters = []): array
    {
        $f = Validator::make($filters, [
            'project_id' => ['nullable', 'integer'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            'status' => ['nullable', Rule::in(Task::STATUSES)],
            'overdue_only' => ['nullable', 'boolean'],
            'mine_only' => ['nullable', 'boolean'],
        ])->validate();

        $today = now()->toDateString();
        $query = Task::query()
            ->with(['priority', 'project', 'assignees'])
            ->whereIn('project_id', Project::query()->visibleTo($this->user)->select('projects.id'))
            ->whereNotNull('due_date');

        if (! empty($f['project_id'])) {
            $project = Project::findOrFail((int) $f['project_id']);
            Gate::forUser($this->user)->authorize('viewAny', [Task::class, $project]);
            $query->where('project_id', $project->id);
        }

        $query
            ->when($f['from'] ?? null, fn ($q, $from) => $q->whereDate('due_date', '>=', $from))
            ->when($f['to'] ?? null, fn ($q, $to) => $q->whereDate('due_date', '<=', $to))
            ->when($f['status'] ?? null, fn ($q, $status) => $q->where('status', $status))
            ->when($f['overdue_only'] ?? false, fn ($q) => $q
                ->whereDate('due_date', '<', $today)
                ->where('status', '!=', Task::STATUS_DONE))
            ->when($f['mine_only'] ?? false, fn ($q) => $q->assignedTo($this->user->id));

        $tasks = $query->orderBy('due_date')->orderBy('id')->limit(self::LIST_LIMIT)->get()
            ->filter(fn (Task $task) => $this->user->can('view', $task))
            ->map(fn (Task $task) => $this->compactTask($this->resolve(new TaskResource($task)))
                + $this->deadlineInfo($task, $today))
            ->values()
            ->all();

        return ['today' => $today, 'count' => count($tasks), 'tasks' => $tasks];
    }

    /**
     * Ringkasan jadwal satu project. Project tidak punya kolom tanggal sendiri:
     * mulai = tanggal dibuat, selesai = deadline task paling akhir (sama
     * seperti Gantt chart di halaman Calendar).
     *
     * @return array<string, mixed>
     */
    public function projectSchedule(int $projectId): array
    {
        $project = Project::findOrFail($projectId);
        Gate::forUser($this->user)->authorize('viewAny', [Task::class, $project]);

        $today = now()->toDateString();
        $tasks = $project->tasks()->orderBy('due_date')->orderBy('id')
            ->get(['id', 'title', 'status', 'due_date', 'created_at']);
        $dated = $tasks->filter(fn (Task $task) => $task->due_date !== null);
        $open = $dated->filter(fn (Task $task) => $task->status !== Task::STATUS_DONE);
        $overdue = $open->filter(fn (Task $task) => $task->due_date->toDateString() < $today);
        $upcoming = $open->filter(fn (Task $task) => $task->due_date->toDateString() >= $today);

        $start = collect([$project->created_at])->merge($tasks->pluck('created_at'))->filter()->min();
        $end = $dated->max('due_date');
        $row = fn (Task $task) => [
            'id' => $task->id,
            'title' => $task->title,
            'status' => $task->status,
            'due_date' => $task->due_date->toDateString(),
        ] + $this->deadlineInfo($task, $today);

        return [
            'project_id' => $project->id,
            'project' => $project->name,
            'today' => $today,
            'start_date' => $start ? Carbon::parse($start)->toDateString() : null,
            'end_date' => $end?->toDateString(),
            'days_until_end' => $end ? (int) Carbon::parse($today)->diffInDays($end->toDateString(), false) : null,
            'tasks_total' => $tasks->count(),
            'tasks_by_status' => $tasks->countBy('status')->all(),
            'tasks_without_due_date' => $tasks->count() - $dated->count(),
            'overdue_count' => $overdue->count(),
            'overdue' => $overdue->take(10)->map($row)->values()->all(),
            'upcoming' => $upcoming->take(10)->map($row)->values()->all(),
        ];
    }

    /**
     * Menggeser deadline semua task ber-deadline di satu project sekian hari
     * (positif = mundur, negatif = maju). Butuh izin mengubah project, dan
     * tiap task tetap lewat alur update biasa (izin, log aktivitas, notifikasi).
     *
     * @return array<string, mixed>
     */
    public function shiftProjectDeadlines(int $projectId, int $days, bool $includeDone = false): array
    {
        $project = Project::findOrFail($projectId);
        Gate::forUser($this->user)->authorize('update', $project);

        Validator::make(['days' => $days], [
            'days' => ['integer', 'between:-365,365', 'not_in:0'],
        ], ['days.not_in' => 'Jumlah hari tidak boleh 0.'])->validate();

        $tasks = $project->tasks()->whereNotNull('due_date')
            ->when(! $includeDone, fn ($q) => $q->where('status', '!=', Task::STATUS_DONE))
            ->orderBy('due_date')->orderBy('id')->get();

        $changed = DB::transaction(fn () => $tasks->map(function (Task $task) use ($days) {
            $from = $task->due_date->toDateString();
            $to = $task->due_date->copy()->addDays($days)->toDateString();
            $this->updateTask($task->id, ['due_date' => $to]);

            return ['id' => $task->id, 'title' => $task->title, 'from' => $from, 'to' => $to];
        })->all());

        return ['project' => $project->name, 'shifted_days' => $days, 'changed_count' => count($changed), 'changed' => $changed];
    }

    // ---------------------------------------------------------------
    // Anggota project
    // ---------------------------------------------------------------

    /** @return list<array<string, mixed>> */
    public function listMembers(int $projectId): array
    {
        $project = Project::findOrFail($projectId);
        $collection = $this->asUser('GET', fn () => app(ProjectMemberController::class)->index($project));

        return $this->rows($collection, fn (array $member) => $this->compactMember($member));
    }

    /** @return array<string, mixed> */
    public function addMember(int $projectId, int $userId, string $role): array
    {
        $project = Project::findOrFail($projectId);
        $form = $this->form(StoreProjectMemberRequest::class, 'POST', [
            'user_id' => $userId,
            'role_id' => $this->projectRoleId($role),
        ], ['project' => $project]);

        return $this->compactMember($this->resolve(app(ProjectMemberController::class)->store($form, $project)));
    }

    /** @return array<string, mixed> */
    public function updateMemberRole(int $projectId, int $userId, string $role): array
    {
        $project = Project::findOrFail($projectId);
        $form = $this->form(UpdateProjectMemberRequest::class, 'PATCH', [
            'role_id' => $this->projectRoleId($role),
        ], ['project' => $project]);

        return $this->compactMember($this->resolve(app(ProjectMemberController::class)->update($form, $project, $userId)));
    }

    public function removeMember(int $projectId, int $userId): string
    {
        $project = Project::findOrFail($projectId);
        $name = User::whereKey($userId)->value('name') ?? "user {$userId}";
        $this->asUser('DELETE', fn () => app(ProjectMemberController::class)->destroy($project, $userId));

        return "{$name} berhasil dikeluarkan dari project \"{$project->name}\".";
    }

    /**
     * Cari user (calon anggota project) berdasarkan nama.
     *
     * @return list<array<string, mixed>>
     */
    public function searchUsers(?string $q = null): array
    {
        $term = mb_strtolower(trim((string) $q));

        return User::query()->with('roles')
            ->when($term !== '', fn ($query) => $query->whereRaw('lower(name) like ?', ['%'.addcslashes($term, '%_\\').'%']))
            ->orderBy('name')->orderBy('id')->limit(20)->get()
            ->map(fn (User $user) => [
                'id' => $user->id,
                'name' => $user->name,
                'global_role' => $user->getRoleNames()->implode(', '),
            ])
            ->all();
    }

    // ---------------------------------------------------------------
    // Komentar & riwayat aktivitas
    // ---------------------------------------------------------------

    /** @return list<array<string, mixed>> */
    public function listComments(int $taskId): array
    {
        $task = Task::findOrFail($taskId);
        $collection = $this->asUser('GET', fn () => app(CommentController::class)->index($task));

        return $this->rows($collection, fn (array $comment) => $this->compactComment($comment));
    }

    /** @return array<string, mixed> */
    public function addComment(int $taskId, string $body): array
    {
        $task = Task::findOrFail($taskId);
        $form = $this->form(StoreCommentRequest::class, 'POST', ['body' => $body], ['task' => $task]);

        return $this->compactComment($this->resolve(app(CommentController::class)->store($form, $task)));
    }

    /** @return list<array<string, mixed>> */
    public function projectActivities(int $projectId): array
    {
        $project = Project::findOrFail($projectId);
        $collection = $this->asUser('GET', fn () => app(ActivityController::class)->project($project));

        return $this->rows($collection, fn (array $activity) => $this->compactActivity($activity));
    }

    /** @return list<array<string, mixed>> */
    public function taskActivities(int $taskId): array
    {
        $task = Task::findOrFail($taskId);
        $collection = $this->asUser('GET', fn () => app(ActivityController::class)->task($task));

        return $this->rows($collection, fn (array $activity) => $this->compactActivity($activity));
    }

    /** @return list<array<string, mixed>> */
    public function priorities(): array
    {
        return Priority::query()->orderBy('level')->get(['id', 'name', 'level'])->toArray();
    }

    /**
     * Menjalankan aksi controller yang membaca pelaku dari helper request():
     * request aktif diarahkan ke user ini, lalu dikembalikan seperti semula.
     *
     * @template T
     *
     * @param  callable(): T  $callback
     * @return T
     */
    private function asUser(string $method, callable $callback): mixed
    {
        $previous = app('request');
        app()->instance('request', $this->request($method));
        try {
            return $callback();
        } finally {
            app()->instance('request', $previous);
        }
    }

    /**
     * Baris data dari resource collection (halaman pertama), sudah diringkas.
     *
     * @return list<array<string, mixed>>
     */
    private function rows(mixed $collection, callable $compact): array
    {
        return collect($collection->response($this->request('GET'))->getData(true)['data'] ?? [])
            ->map($compact)
            ->all();
    }

    /** Peran di dalam project hanya manager atau staff. */
    private function projectRoleId(string $role): ?int
    {
        if (! in_array($role, ['manager', 'staff'], true)) {
            return null;
        }

        return Role::where('guard_name', 'web')->where('name', $role)->value('id');
    }

    /** @return array<string, mixed> */
    private function deadlineInfo(Task $task, string $today): array
    {
        $days = (int) Carbon::parse($today)->diffInDays($task->due_date->toDateString(), false);

        return [
            'days_left' => $days,
            'overdue' => $days < 0 && $task->status !== Task::STATUS_DONE,
        ];
    }

    /** Request internal yang membawa user login saat ini. */
    private function request(string $method, array $input = [], array $routeParams = []): Request
    {
        $request = Request::create('/chatbot/internal', $method, $input);
        $request->headers->set('Accept', 'application/json');
        $request->setUserResolver(fn () => $this->user);

        $route = (new Route([$method], 'chatbot/internal', fn () => null))->bind($request);
        foreach ($routeParams as $name => $value) {
            $route->setParameter($name, $value);
        }
        $request->setRouteResolver(fn () => $route);

        return $request;
    }

    /**
     * Membuat dan memvalidasi Form Request seperti saat dipanggil dari HTTP.
     * Melempar AuthorizationException / ValidationException bila ditolak.
     *
     * @template T of FormRequest
     *
     * @param  class-string<T>  $class
     * @return T
     */
    private function form(string $class, string $method, array $input, array $routeParams = []): FormRequest
    {
        $form = $class::createFrom($this->request($method, $input, $routeParams));
        $form->setContainer(app())->setRedirector(app('redirect'));
        $form->validateResolved();

        return $form;
    }

    /** @return array<string, mixed> */
    private function resolve(JsonResource|JsonResponse $resource): array
    {
        if ($resource instanceof JsonResponse) {
            return $resource->getData(true);
        }

        return json_decode(json_encode($resource->resolve($this->request('GET'))), true);
    }

    /** Ringkas agar hemat token: hanya field yang berguna untuk menjawab. */
    private function compactProject(array $project): array
    {
        return array_filter([
            'id' => $project['id'] ?? null,
            'name' => $project['name'] ?? null,
            'description' => $project['description'] ?? null,
            'members_count' => $project['members_count'] ?? null,
            'tasks_count' => $project['tasks_count'] ?? null,
            'can' => $project['permissions'] ?? null,
        ], fn ($value) => $value !== null);
    }

    private function compactTask(array $task, bool $withDescription = false): array
    {
        return array_filter([
            'id' => $task['id'] ?? null,
            'title' => $task['title'] ?? null,
            'description' => $withDescription ? ($task['description'] ?? null) : null,
            'project' => $task['project']['name'] ?? null,
            'project_id' => $task['project_id'] ?? null,
            'status' => $task['status'] ?? null,
            'priority' => $task['priority']['name'] ?? null,
            'due_date' => $task['due_date'] ?? null,
            'assignees' => collect($task['assignees'] ?? [])->pluck('name')->implode(', ') ?: null,
            'can' => $task['can'] ?? null,
        ], fn ($value) => $value !== null);
    }

    private function compactMember(array $member): array
    {
        $member = $member['data'] ?? $member;

        return array_filter([
            'user_id' => $member['user_id'] ?? null,
            'name' => $member['user']['name'] ?? null,
            'role' => $member['role']['name'] ?? null,
            'joined_at' => isset($member['joined_at']) ? substr((string) $member['joined_at'], 0, 10) : null,
        ], fn ($value) => $value !== null);
    }

    private function compactComment(array $comment): array
    {
        $comment = $comment['data'] ?? $comment;

        return array_filter([
            'id' => $comment['id'] ?? null,
            'author' => $comment['author']['name'] ?? null,
            'body' => $comment['body'] ?? null,
            'attachments_count' => count($comment['attachments'] ?? []) ?: null,
            'created_at' => $comment['created_at'] ?? null,
        ], fn ($value) => $value !== null);
    }

    private function compactActivity(array $activity): array
    {
        return array_filter([
            'user' => $activity['user']['name'] ?? null,
            'action' => $activity['action'] ?? null,
            'description' => $activity['description'] ?? null,
            'task_id' => $activity['task_id'] ?? null,
            'created_at' => $activity['created_at'] ?? null,
        ], fn ($value) => $value !== null);
    }
}
