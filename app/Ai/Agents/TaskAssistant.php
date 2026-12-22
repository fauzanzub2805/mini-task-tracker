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
#[MaxSteps(10)]
#[Timeout(25)]
class TaskAssistant implements Agent, Conversational, HasTools
{
    use Promptable;

    private AppActions $actions;

    /** Tool yang hanya membaca data; selain ini dianggap mengubah data. */
    private const READ_ONLY_TOOLS = [
        'list_projects', 'get_project', 'list_tasks', 'my_tasks', 'get_task', 'list_priorities',
        'get_schedule', 'get_project_schedule', 'list_project_members', 'search_users',
        'list_task_comments', 'get_project_activity', 'get_task_activity',
    ];

    private int $writeRuns = 0;

    /**
     * @param  list<array{role: string, content: string}>  $history
     */
    public function __construct(private User $user, private array $history = [])
    {
        $this->actions = new AppActions($user);
    }

    public function instructions(): Stringable|string
    {
        $roles = $this->user->getRoleNames()->implode(', ') ?: 'none';
        $statuses = implode(', ', Task::STATUSES);
        $today = now()->toDateString();
        $dayName = now()->locale('en')->isoFormat('dddd');

        // Instruksi ditulis dalam bahasa Inggris supaya model tidak condong ke
        // satu bahasa; bahasa balasan mengikuti pesan terakhir user.
        return <<<PROMPT
        You are the AI assistant inside the Rekayasa Task Tracker app. Be brief and clear.
        Signed-in user: {$this->user->name} (id {$this->user->id}), global role: {$roles}. Today is {$dayName}, {$today}.

        Language (most important rule):
        - Always reply in the language of the user's LATEST message. English message: reply in English. Indonesian message: reply in Indonesian. Any other language: reply in that language.
        - Ignore the language of earlier messages, of tool results, and of project or task data when choosing the reply language. Tool results and error labels are in Indonesian: translate them into the reply language.
        - Never translate names, titles, or descriptions stored in the app; quote them as they are.
        - If the latest message is too short to tell (for example "ok", "1", a bare name), keep the language of your previous reply.

        General rules:
        - Use the tools for all project, task, member, comment, and schedule data. Never invent data, ids, or names.
        - When the user names a project, task, or person, look up its id first with a list/search tool. If more than one matches, ask which one.
        - Valid task statuses: {$statuses}. Dates use the YYYY-MM-DD format.
        - Show lists as short bullet points. After changing data, say briefly what changed.

        Roles and permissions:
        - The server decides permissions from the user's role in each project (admin, manager, staff). You cannot and must not work around them.
        - When a tool result starts with DITOLAK, the action was denied: explain that the user's role does not allow it and do not try another way. TIDAK DITEMUKAN means not found, VALIDASI GAGAL means the input was invalid, GAGAL means the action failed.
        - The "can" field in tool results shows which actions the user may take on that item.

        Schedule and dates:
        - Convert relative dates ("tomorrow", "next Friday", "besok", "akhir bulan") to YYYY-MM-DD based on today's date.
        - For schedule or deadline questions use get_schedule (across projects, optional date range) or get_project_schedule (one project).
        - A project has no date columns of its own: its schedule runs from its creation date to its last task deadline. Changing a project's schedule means changing its task deadlines (update_task one by one, or shift_project_deadlines to move them all).
        - Set a task deadline with update_task (due_date); remove it with clear_due_date.

        Ask for a yes/no confirmation before deleting a project or task, removing a member, or shifting a whole project's deadlines. Only run the action after the user says yes.
        PROMPT;
    }

    /** Apakah model sudah menjalankan tool yang mengubah data. */
    public function ranWriteTools(): bool
    {
        return $this->writeRuns > 0;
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

        $tools = [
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
            new ActionTool('update_task', 'Mengubah task: judul, deskripsi, status, prioritas, deadline (due_date), assignee. Hanya kirim field yang diubah.',
                fn (JsonSchema $s) => ['task_id' => $id($s, 'task')] + $taskFields($s) + [
                    'clear_due_date' => $s->boolean()->description('true untuk menghapus deadline task'),
                ],
                fn (Request $r) => $a->updateTask((int) $r['task_id'], $only($r, $taskKeys)
                    + ($this->truthy($r['clear_due_date'] ?? false) ? ['due_date' => null] : []))),
            new ActionTool('delete_task', 'Menghapus task. Wajib konfirmasi user dulu.',
                fn (JsonSchema $s) => ['task_id' => $id($s, 'task')],
                fn (Request $r) => $a->deleteTask((int) $r['task_id'])),
            new ActionTool('list_priorities', 'Daftar prioritas (id, nama, level).',
                fn () => [], fn () => $a->priorities()),

            // Jadwal & tanggal
            new ActionTool('get_schedule', 'Jadwal/deadline task di semua project yang boleh dilihat user, urut tanggal. Bisa difilter rentang tanggal, project, status, hanya yang terlambat, atau hanya task milik user.',
                fn (JsonSchema $s) => [
                    'project_id' => $s->integer()->description('Batasi ke satu project'),
                    'from' => $s->string()->description('Deadline mulai tanggal ini, YYYY-MM-DD'),
                    'to' => $s->string()->description('Deadline sampai tanggal ini, YYYY-MM-DD'),
                    'status' => $s->string()->enum(Task::STATUSES),
                    'overdue_only' => $s->boolean()->description('Hanya task yang terlambat dan belum done'),
                    'mine_only' => $s->boolean()->description('Hanya task yang ditugaskan ke user ini'),
                ],
                fn (Request $r) => $a->schedule($only($r, ['project_id', 'from', 'to', 'status'])
                    + array_filter([
                        'overdue_only' => $this->truthy($r['overdue_only'] ?? false),
                        'mine_only' => $this->truthy($r['mine_only'] ?? false),
                    ]))),
            new ActionTool('get_project_schedule', 'Ringkasan jadwal satu project: tanggal mulai & selesai, sisa hari, jumlah task per status, task terlambat, dan deadline terdekat.',
                fn (JsonSchema $s) => ['project_id' => $id($s, 'project')],
                fn (Request $r) => $a->projectSchedule((int) $r['project_id'])),
            new ActionTool('shift_project_deadlines', 'Menggeser deadline semua task di satu project sekian hari (positif = diundur, negatif = dimajukan). Wajib konfirmasi user dulu.',
                fn (JsonSchema $s) => [
                    'project_id' => $id($s, 'project'),
                    'days' => $s->integer()->description('Jumlah hari, mis. 7 atau -3')->required(),
                    'include_done' => $s->boolean()->description('Ikut geser task yang sudah done (bawaan: tidak)'),
                ],
                fn (Request $r) => $a->shiftProjectDeadlines((int) $r['project_id'], (int) $r['days'], $this->truthy($r['include_done'] ?? false))),

            // Anggota project
            new ActionTool('list_project_members', 'Daftar anggota project beserta perannya di project itu.',
                fn (JsonSchema $s) => ['project_id' => $id($s, 'project')],
                fn (Request $r) => $a->listMembers((int) $r['project_id'])),
            new ActionTool('search_users', 'Cari user aplikasi berdasarkan nama (untuk ditambahkan sebagai anggota project).',
                fn (JsonSchema $s) => ['q' => $s->string()->description('Sebagian nama user')],
                fn (Request $r) => $a->searchUsers($r['q'] ?? null)),
            new ActionTool('add_project_member', 'Menambahkan user sebagai anggota project dengan peran manager atau staff.',
                fn (JsonSchema $s) => [
                    'project_id' => $id($s, 'project'),
                    'user_id' => $id($s, 'user'),
                    'role' => $s->string()->enum(['manager', 'staff'])->required(),
                ],
                fn (Request $r) => $a->addMember((int) $r['project_id'], (int) $r['user_id'], (string) $r['role'])),
            new ActionTool('update_project_member_role', 'Mengubah peran anggota di dalam project (manager atau staff).',
                fn (JsonSchema $s) => [
                    'project_id' => $id($s, 'project'),
                    'user_id' => $id($s, 'user'),
                    'role' => $s->string()->enum(['manager', 'staff'])->required(),
                ],
                fn (Request $r) => $a->updateMemberRole((int) $r['project_id'], (int) $r['user_id'], (string) $r['role'])),
            new ActionTool('remove_project_member', 'Mengeluarkan anggota dari project. Wajib konfirmasi user dulu.',
                fn (JsonSchema $s) => ['project_id' => $id($s, 'project'), 'user_id' => $id($s, 'user')],
                fn (Request $r) => $a->removeMember((int) $r['project_id'], (int) $r['user_id'])),

            // Komentar & riwayat
            new ActionTool('list_task_comments', 'Komentar pada sebuah task, terlama ke terbaru.',
                fn (JsonSchema $s) => ['task_id' => $id($s, 'task')],
                fn (Request $r) => $a->listComments((int) $r['task_id'])),
            new ActionTool('add_task_comment', 'Menambahkan komentar teks pada sebuah task atas nama user.',
                fn (JsonSchema $s) => [
                    'task_id' => $id($s, 'task'),
                    'body' => $s->string()->description('Isi komentar')->required(),
                ],
                fn (Request $r) => $a->addComment((int) $r['task_id'], (string) $r['body'])),
            new ActionTool('get_project_activity', 'Riwayat aktivitas terbaru sebuah project (siapa mengubah apa).',
                fn (JsonSchema $s) => ['project_id' => $id($s, 'project')],
                fn (Request $r) => $a->projectActivities((int) $r['project_id'])),
            new ActionTool('get_task_activity', 'Riwayat aktivitas terbaru sebuah task.',
                fn (JsonSchema $s) => ['task_id' => $id($s, 'task')],
                fn (Request $r) => $a->taskActivities((int) $r['task_id'])),
        ];

        return array_map(fn (ActionTool $tool) => $tool->onRun(function () use ($tool) {
            if (! in_array($tool->name(), self::READ_ONLY_TOOLS, true)) {
                $this->writeRuns++;
            }
        }), $tools);
    }

    /** Model kadang mengirim boolean sebagai string ("true"/"false"). */
    private function truthy(mixed $value): bool
    {
        return filter_var($value, FILTER_VALIDATE_BOOLEAN);
    }
}
