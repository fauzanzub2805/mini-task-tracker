<?php

namespace App\Ai;

use App\Http\Controllers\ProjectController;
use App\Http\Controllers\TaskController;
use App\Http\Requests\ListTasksRequest;
use App\Http\Requests\StoreProjectRequest;
use App\Http\Requests\StoreTaskRequest;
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

/**
 * Jembatan antara tools chatbot dan controller yang sudah ada.
 *
 * Setiap aksi dijalankan lewat Form Request + controller yang sama dengan UI,
 * sehingga pagar role (lapis 1 & 2), validasi, log aktivitas, dan notifikasi
 * berlaku persis sama. Chatbot tidak pernah menulis ke database sendiri.
 */
class AppActions
{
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

        // TaskController::destroy membaca pelaku dari helper request(); pastikan
        // request itu membawa user ini, lalu kembalikan seperti semula.
        $previous = app('request');
        app()->instance('request', $this->request('DELETE'));
        try {
            app(TaskController::class)->destroy($task);
        } finally {
            app()->instance('request', $previous);
        }

        return "Task \"{$task->title}\" berhasil dihapus.";
    }

    /** @return list<array<string, mixed>> */
    public function priorities(): array
    {
        return Priority::query()->orderBy('level')->get(['id', 'name', 'level'])->toArray();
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
}
