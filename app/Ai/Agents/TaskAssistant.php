<?php

namespace App\Ai\Agents;

use App\Ai\AppActions;
use App\Ai\Tools\ActionTool;
use App\Models\Task;
use App\Models\User;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Ai\Attributes\MaxSteps;
use Laravel\Ai\Attributes\Timeout;
use Laravel\Ai\Contracts\Agent;
use Laravel\Ai\Contracts\Conversational;
use Laravel\Ai\Contracts\HasTools;
use Laravel\Ai\Messages\AssistantMessage;
use Laravel\Ai\Messages\UserMessage;
use Laravel\Ai\Promptable;
use Laravel\Ai\Tools\Request;
use Stringable;

/**
 * Asisten chatbot Task Tracker. Riwayat percakapan dikirim dari browser
 * (tidak disimpan di database, sesuai ERD 13 tabel).
 */
#[MaxSteps(8)]
#[Timeout(60)]
class TaskAssistant implements Agent, Conversational, HasTools
{
    use Promptable;

    private AppActions $actions;

    /**
     * @param  list<array{role: string, content: string}>  $history
     */
    public function __construct(private User $user, private array $history = [])
    {
        $this->actions = new AppActions($user);
    }

    public function instructions(): Stringable|string
    {
        $roles = $this->user->getRoleNames()->implode(', ') ?: 'tanpa peran';
        $statuses = implode(', ', Task::STATUSES);
        $today = now()->toDateString();

        return <<<PROMPT
        Kamu adalah asisten AI di aplikasi Rekayasa Task Tracker. Jawab dalam Bahasa Indonesia, singkat dan jelas.
        User yang sedang login: {$this->user->name} (id {$this->user->id}), peran global: {$roles}. Hari ini: {$today}.

        Aturan:
        - Gunakan tools untuk semua data project dan task. Jangan mengarang data, id, atau nama.
        - Kalau user menyebut nama project/task, cari id-nya dulu dengan tool list.
        - Status task yang valid: {$statuses}. Tanggal pakai format YYYY-MM-DD.
        - Sebelum menghapus project atau task, minta konfirmasi user dulu ("ya/tidak"). Hapus hanya setelah user menjawab ya.
        - Kalau tool menjawab DITOLAK, jelaskan bahwa peran user tidak mengizinkan aksi itu. Jangan mencoba jalan lain.
        - Tampilkan daftar dalam bentuk poin singkat.
        PROMPT;
    }

    public function messages(): iterable
    {
        return collect($this->history)
            ->map(fn (array $message) => $message['role'] === 'assistant'
                ? new AssistantMessage($message['content'])
                : new UserMessage($message['content']))
            ->all();
    }

    public function tools(): iterable
    {
        $a = $this->actions;
        $id = fn (JsonSchema $s, string $what) => $s->integer()->description("ID {$what}")->required();
        $taskFields = fn (JsonSchema $s) => [
            'title' => $s->string()->max(200)->description('Judul task'),
            'description' => $s->string()->description('Deskripsi task'),
            'status' => $s->string()->enum(Task::STATUSES),
            'priority_id' => $s->integer()->description('ID prioritas (lihat list_priorities)'),
            'due_date' => $s->string()->description('Deadline, format YYYY-MM-DD'),
            'assignee_ids' => $s->array()->items($s->integer())->description('ID user anggota project yang ditugaskan'),
        ];
        $taskKeys = ['title', 'description', 'status', 'priority_id', 'due_date', 'assignee_ids'];
        $only = fn (Request $r, array $keys) => array_filter($r->all($keys), fn ($v) => $v !== null);

        return [
            new ActionTool('list_projects', 'Daftar project yang boleh dilihat user.',
                fn () => [], fn () => $a->listProjects()),
            new ActionTool('get_project', 'Detail satu project.',
                fn (JsonSchema $s) => ['project_id' => $id($s, 'project')],
                fn (Request $r) => $a->showProject((int) $r['project_id'])),
            new ActionTool('create_project', 'Membuat project baru.',
                fn (JsonSchema $s) => [
                    'name' => $s->string()->max(200)->required(),
                    'description' => $s->string(),
                ],
                fn (Request $r) => $a->createProject($only($r, ['name', 'description']))),
            new ActionTool('update_project', 'Mengubah nama/deskripsi project.',
                fn (JsonSchema $s) => [
                    'project_id' => $id($s, 'project'),
                    'name' => $s->string()->max(200),
                    'description' => $s->string(),
                ],
                fn (Request $r) => $a->updateProject((int) $r['project_id'], $only($r, ['name', 'description']))),
            new ActionTool('delete_project', 'Menghapus project. Wajib konfirmasi user dulu.',
                fn (JsonSchema $s) => ['project_id' => $id($s, 'project')],
                fn (Request $r) => $a->deleteProject((int) $r['project_id'])),

            new ActionTool('list_tasks', 'Daftar task dalam satu project, bisa difilter.',
                fn (JsonSchema $s) => [
                    'project_id' => $id($s, 'project'),
                    'status' => $s->string()->enum(Task::STATUSES),
                    'q' => $s->string()->description('Cari judul task'),
                    'sort' => $s->string()->enum(['priority', 'due_date', 'created_at']),
                ],
                fn (Request $r) => $a->listTasks((int) $r['project_id'], $only($r, ['status', 'q', 'sort']))),
            new ActionTool('my_tasks', 'Task yang ditugaskan ke user ini di semua project, urut deadline.',
                fn (JsonSchema $s) => ['status' => $s->string()->enum(Task::STATUSES)],
                fn (Request $r) => $a->myTasks($r['status'] ?? null)),
            new ActionTool('get_task', 'Detail satu task.',
                fn (JsonSchema $s) => ['task_id' => $id($s, 'task')],
                fn (Request $r) => $a->showTask((int) $r['task_id'])),
            new ActionTool('create_task', 'Membuat task baru di sebuah project.',
                fn (JsonSchema $s) => ['project_id' => $id($s, 'project')] + $taskFields($s),
                fn (Request $r) => $a->createTask((int) $r['project_id'], $only($r, $taskKeys))),
            new ActionTool('update_task', 'Mengubah task (judul, status, prioritas, deadline, assignee).',
                fn (JsonSchema $s) => ['task_id' => $id($s, 'task')] + $taskFields($s),
                fn (Request $r) => $a->updateTask((int) $r['task_id'], $only($r, $taskKeys))),
            new ActionTool('delete_task', 'Menghapus task. Wajib konfirmasi user dulu.',
                fn (JsonSchema $s) => ['task_id' => $id($s, 'task')],
                fn (Request $r) => $a->deleteTask((int) $r['task_id'])),
            new ActionTool('list_priorities', 'Daftar prioritas (id, nama, level).',
                fn () => [], fn () => $a->priorities()),
        ];
    }
}
