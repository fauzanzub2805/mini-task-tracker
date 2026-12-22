<?php

namespace Tests\Feature;

use App\Ai\Agents\TaskAssistant;
use App\Models\Activity;
use App\Models\Comment;
use App\Models\ProjectMember;
use App\Models\Task;
use App\Models\User;
use Laravel\Ai\Exceptions\ProviderOverloadedException;
use Laravel\Ai\Tools\Request as ToolRequest;

class ChatbotApiTest extends ApiTestCase
{
    private function tool(User $user, string $name, array $args = []): string
    {
        $this->actingAs($user);
        $tool = collect((new TaskAssistant($user))->tools())->first(fn ($t) => $t->name() === $name);

        return (string) $tool->handle(new ToolRequest($args));
    }

    public function test_guest_cannot_use_chatbot(): void
    {
        $this->postJson('/chatbot/messages', ['message' => 'halo'])->assertUnauthorized();
    }

    public function test_returns_503_when_api_key_is_missing(): void
    {
        config(['ai.providers.gemini.key' => null, 'services.chatbot.provider' => 'gemini']);

        $this->actingAs($this->makeUser())
            ->postJson('/chatbot/messages', ['message' => 'halo'])
            ->assertStatus(503);
    }

    public function test_returns_ai_reply_with_history(): void
    {
        config(['ai.providers.gemini.key' => 'test-key', 'services.chatbot.provider' => 'gemini']);
        TaskAssistant::fake(['Halo! Ada yang bisa dibantu?']);

        $this->actingAs($this->makeUser())
            ->postJson('/chatbot/messages', [
                'message' => 'halo',
                'history' => [['role' => 'user', 'content' => 'hai'], ['role' => 'assistant', 'content' => 'hai juga']],
            ])
            ->assertOk()
            ->assertJson(['reply' => 'Halo! Ada yang bisa dibantu?']);

        TaskAssistant::assertPrompted('halo');
    }

    public function test_falls_back_to_second_model_when_provider_is_overloaded(): void
    {
        config(['ai.providers.gemini.key' => 'test-key', 'services.chatbot.provider' => 'gemini', 'services.chatbot.fallback_model' => 'model-cadangan']);
        $calls = 0;
        TaskAssistant::fake(function () use (&$calls) {
            if ($calls++ === 0) {
                throw ProviderOverloadedException::forProvider('gemini');
            }

            return 'Jawaban dari model cadangan';
        });

        $this->actingAs($this->makeUser())
            ->postJson('/chatbot/messages', ['message' => 'halo'])
            ->assertOk()
            ->assertJson(['reply' => 'Jawaban dari model cadangan']);

        $this->assertSame(2, $calls);
    }

    public function test_only_write_tools_block_the_fallback(): void
    {
        $manager = $this->makeUser('manager');
        $project = $this->makeProject($manager);
        $assistant = new TaskAssistant($manager);
        $this->actingAs($manager);
        $run = fn (string $name, array $args) => collect($assistant->tools())
            ->first(fn ($tool) => $tool->name() === $name)->handle(new ToolRequest($args));

        $run('list_projects', []);
        $run('get_project_schedule', ['project_id' => $project->id]);
        $this->assertFalse($assistant->ranWriteTools());

        $run('create_task', ['project_id' => $project->id, 'title' => 'Baru']);
        $this->assertTrue($assistant->ranWriteTools());
    }

    public function test_returns_502_when_fallback_is_overloaded_too(): void
    {
        config(['ai.providers.gemini.key' => 'test-key', 'services.chatbot.provider' => 'gemini']);
        TaskAssistant::fake(fn () => throw ProviderOverloadedException::forProvider('gemini'));

        $this->actingAs($this->makeUser())
            ->postJson('/chatbot/messages', ['message' => 'halo'])
            ->assertStatus(502)
            ->assertJson(['message' => 'Layanan AI sedang sibuk. Coba lagi sebentar lagi.']);
    }

    public function test_validates_history_roles(): void
    {
        $this->actingAs($this->makeUser())
            ->postJson('/chatbot/messages', ['message' => 'x', 'history' => [['role' => 'system', 'content' => 'x']]])
            ->assertUnprocessable();
    }

    public function test_non_member_cannot_read_project_tasks(): void
    {
        $manager = $this->makeUser('manager');
        $project = $this->makeProject($manager);
        $this->makeTask($project, $manager, ['title' => 'Rahasia']);

        $result = $this->tool($this->makeUser(), 'list_tasks', ['project_id' => $project->id]);

        $this->assertStringStartsWith('DITOLAK', $result);
        $this->assertStringNotContainsString('Rahasia', $result);
    }

    public function test_member_lists_only_visible_projects_and_tasks(): void
    {
        $manager = $this->makeUser('manager');
        $staff = $this->makeUser();
        $mine = $this->makeProject($manager);
        $this->join($mine, $staff, 'staff');
        $this->makeTask($mine, $manager, ['title' => 'Desain logo']);
        $other = $this->makeProject($this->makeUser('manager'));
        $other->update(['name' => 'Project Lain']);

        $projects = $this->tool($staff, 'list_projects');
        $this->assertStringContainsString((string) $mine->id, $projects);
        $this->assertStringNotContainsString('Project Lain', $projects);

        $this->assertStringContainsString('Desain logo', $this->tool($staff, 'list_tasks', ['project_id' => $mine->id]));
    }

    public function test_staff_can_create_task_but_not_delete_it(): void
    {
        $manager = $this->makeUser('manager');
        $staff = $this->makeUser();
        $project = $this->makeProject($manager);
        $this->join($project, $staff, 'staff');

        $created = $this->tool($staff, 'create_task', ['project_id' => $project->id, 'title' => 'Dari chatbot']);
        $task = Task::where('title', 'Dari chatbot')->firstOrFail();
        $this->assertStringContainsString('Dari chatbot', $created);
        // Default prioritas medium & log aktivitas tetap berjalan lewat controller.
        $this->assertSame('medium', $task->priority->name);
        $this->assertTrue(Activity::where('task_id', $task->id)->where('action', 'task.created')->exists());

        $this->assertStringStartsWith('DITOLAK', $this->tool($staff, 'delete_task', ['task_id' => $task->id]));
        $this->assertModelExists($task);
    }

    public function test_manager_can_update_and_delete_task(): void
    {
        $manager = $this->makeUser('manager');
        $project = $this->makeProject($manager);
        $task = $this->makeTask($project, $manager);

        $this->tool($manager, 'update_task', ['task_id' => $task->id, 'status' => 'in_progress']);
        $this->assertSame('in_progress', $task->fresh()->status);

        $this->assertStringContainsString('berhasil dihapus', $this->tool($manager, 'delete_task', ['task_id' => $task->id]));
        $this->assertModelMissing($task);
    }

    public function test_validation_errors_are_returned_to_the_model(): void
    {
        $manager = $this->makeUser('manager');
        $project = $this->makeProject($manager);

        $result = $this->tool($manager, 'create_task', ['project_id' => $project->id, 'title' => 'X', 'status' => 'bukan-status']);

        $this->assertStringStartsWith('VALIDASI GAGAL', $result);
    }

    public function test_staff_cannot_create_project(): void
    {
        $result = $this->tool($this->makeUser(), 'create_project', ['name' => 'Baru']);

        $this->assertStringStartsWith('DITOLAK', $result);
    }

    public function test_schedule_lists_only_visible_dated_tasks_in_range(): void
    {
        $manager = $this->makeUser('manager');
        $staff = $this->makeUser();
        $project = $this->makeProject($manager);
        $this->join($project, $staff, 'staff');
        $this->makeTask($project, $manager, ['title' => 'Minggu ini', 'due_date' => now()->addDays(2)->toDateString()]);
        $this->makeTask($project, $manager, ['title' => 'Bulan depan', 'due_date' => now()->addDays(40)->toDateString()]);
        $this->makeTask($project, $manager, ['title' => 'Tanpa deadline']);
        $other = $this->makeProject($this->makeUser('manager'));
        $this->makeTask($other, $manager, ['title' => 'Rahasia', 'due_date' => now()->addDay()->toDateString()]);

        $result = $this->tool($staff, 'get_schedule', [
            'from' => now()->toDateString(),
            'to' => now()->addDays(7)->toDateString(),
        ]);

        $this->assertStringContainsString('Minggu ini', $result);
        $this->assertStringContainsString('"days_left":2', $result);
        $this->assertStringNotContainsString('Bulan depan', $result);
        $this->assertStringNotContainsString('Tanpa deadline', $result);
        $this->assertStringNotContainsString('Rahasia', $result);
    }

    public function test_schedule_can_show_only_overdue_tasks(): void
    {
        $manager = $this->makeUser('manager');
        $project = $this->makeProject($manager);
        $this->makeTask($project, $manager, ['title' => 'Telat', 'due_date' => now()->subDays(3)->toDateString()]);
        $this->makeTask($project, $manager, ['title' => 'Telat tapi selesai', 'due_date' => now()->subDays(3)->toDateString(), 'status' => 'done']);
        $this->makeTask($project, $manager, ['title' => 'Masih lama', 'due_date' => now()->addDays(3)->toDateString()]);

        $result = json_decode($this->tool($manager, 'get_schedule', ['overdue_only' => true]), true);

        $this->assertSame(['Telat'], array_column($result['tasks'], 'title'));
        $this->assertTrue($result['tasks'][0]['overdue']);
    }

    public function test_schedule_rejects_other_project_and_bad_dates(): void
    {
        $project = $this->makeProject($this->makeUser('manager'));
        $staff = $this->makeUser();

        $this->assertStringStartsWith('DITOLAK', $this->tool($staff, 'get_schedule', ['project_id' => $project->id]));
        $this->assertStringStartsWith('DITOLAK', $this->tool($staff, 'get_project_schedule', ['project_id' => $project->id]));
        $this->assertStringStartsWith('VALIDASI GAGAL', $this->tool($staff, 'get_schedule', ['from' => 'besok']));
    }

    public function test_project_schedule_summarises_dates_and_overdue(): void
    {
        $manager = $this->makeUser('manager');
        $project = $this->makeProject($manager);
        $this->makeTask($project, $manager, ['title' => 'Telat', 'due_date' => now()->subDay()->toDateString()]);
        $this->makeTask($project, $manager, ['title' => 'Akhir', 'due_date' => now()->addDays(10)->toDateString()]);
        $this->makeTask($project, $manager, ['title' => 'Bebas']);

        $result = json_decode($this->tool($manager, 'get_project_schedule', ['project_id' => $project->id]), true);

        $this->assertSame(now()->toDateString(), $result['start_date']);
        $this->assertSame(now()->addDays(10)->toDateString(), $result['end_date']);
        $this->assertSame(10, $result['days_until_end']);
        $this->assertSame(3, $result['tasks_total']);
        $this->assertSame(1, $result['tasks_without_due_date']);
        $this->assertSame(1, $result['overdue_count']);
        $this->assertSame('Telat', $result['overdue'][0]['title']);
        $this->assertSame('Akhir', $result['upcoming'][0]['title']);
    }

    public function test_task_due_date_can_be_set_and_cleared(): void
    {
        $manager = $this->makeUser('manager');
        $project = $this->makeProject($manager);
        $task = $this->makeTask($project, $manager);

        $this->tool($manager, 'update_task', ['task_id' => $task->id, 'due_date' => '2027-01-15']);
        $this->assertSame('2027-01-15', $task->fresh()->due_date->toDateString());

        $this->tool($manager, 'update_task', ['task_id' => $task->id, 'clear_due_date' => true]);
        $this->assertNull($task->fresh()->due_date);
    }

    public function test_manager_can_shift_project_deadlines_but_staff_cannot(): void
    {
        $manager = $this->makeUser('manager');
        $staff = $this->makeUser();
        $project = $this->makeProject($manager);
        $this->join($project, $staff, 'staff');
        $open = $this->makeTask($project, $manager, ['due_date' => '2027-01-10']);
        $done = $this->makeTask($project, $manager, ['due_date' => '2027-01-10', 'status' => 'done']);
        $undated = $this->makeTask($project, $manager);

        $this->assertStringStartsWith('DITOLAK', $this->tool($staff, 'shift_project_deadlines', ['project_id' => $project->id, 'days' => 7]));
        $this->assertSame('2027-01-10', $open->fresh()->due_date->toDateString());

        $result = json_decode($this->tool($manager, 'shift_project_deadlines', ['project_id' => $project->id, 'days' => 7]), true);

        $this->assertSame(1, $result['changed_count']);
        $this->assertSame('2027-01-17', $open->fresh()->due_date->toDateString());
        $this->assertSame('2027-01-10', $done->fresh()->due_date->toDateString());
        $this->assertNull($undated->fresh()->due_date);
        $this->assertStringStartsWith('VALIDASI GAGAL', $this->tool($manager, 'shift_project_deadlines', ['project_id' => $project->id, 'days' => 0]));
    }

    public function test_manager_manages_members_through_chatbot(): void
    {
        $manager = $this->makeUser('manager');
        $staff = $this->makeUser();
        $project = $this->makeProject($manager);

        $this->assertStringContainsString($staff->name, $this->tool($manager, 'search_users', ['q' => mb_substr($staff->name, 0, 4)]));

        $added = $this->tool($manager, 'add_project_member', ['project_id' => $project->id, 'user_id' => $staff->id, 'role' => 'staff']);
        $this->assertStringContainsString('"role":"staff"', $added);
        $this->assertTrue(Activity::where('project_id', $project->id)->where('action', 'project.member_added')->exists());
        $this->assertStringContainsString($staff->name, $this->tool($manager, 'list_project_members', ['project_id' => $project->id]));

        $this->tool($manager, 'update_project_member_role', ['project_id' => $project->id, 'user_id' => $staff->id, 'role' => 'manager']);
        $member = ProjectMember::where('project_id', $project->id)->where('user_id', $staff->id)->firstOrFail();
        $this->assertSame('manager', $member->role->name);

        $this->assertStringContainsString('berhasil dikeluarkan', $this->tool($manager, 'remove_project_member', ['project_id' => $project->id, 'user_id' => $staff->id]));
        $this->assertModelMissing($member);

        // Manager terakhir tidak boleh dikeluarkan.
        $this->assertStringStartsWith('GAGAL', $this->tool($manager, 'remove_project_member', ['project_id' => $project->id, 'user_id' => $manager->id]));
        $this->assertStringStartsWith('VALIDASI GAGAL', $this->tool($manager, 'add_project_member', ['project_id' => $project->id, 'user_id' => $staff->id, 'role' => 'admin']));
    }

    public function test_staff_cannot_manage_members(): void
    {
        $manager = $this->makeUser('manager');
        $staff = $this->makeUser();
        $other = $this->makeUser();
        $project = $this->makeProject($manager);
        $this->join($project, $staff, 'staff');

        $this->assertStringStartsWith('DITOLAK', $this->tool($staff, 'add_project_member', ['project_id' => $project->id, 'user_id' => $other->id, 'role' => 'staff']));
        $this->assertStringStartsWith('DITOLAK', $this->tool($staff, 'update_project_member_role', ['project_id' => $project->id, 'user_id' => $staff->id, 'role' => 'manager']));
        $this->assertStringStartsWith('DITOLAK', $this->tool($staff, 'remove_project_member', ['project_id' => $project->id, 'user_id' => $manager->id]));
        $this->assertSame(2, ProjectMember::where('project_id', $project->id)->count());
    }

    public function test_member_can_comment_and_read_history_but_outsider_cannot(): void
    {
        $manager = $this->makeUser('manager');
        $staff = $this->makeUser();
        $project = $this->makeProject($manager);
        $this->join($project, $staff, 'staff');
        $task = $this->makeTask($project, $manager);
        $outsider = $this->makeUser();

        $this->assertStringContainsString('Sudah saya cek', $this->tool($staff, 'add_task_comment', ['task_id' => $task->id, 'body' => 'Sudah saya cek']));
        $this->assertSame($staff->id, Comment::where('task_id', $task->id)->value('author_id'));
        $this->assertStringContainsString('Sudah saya cek', $this->tool($staff, 'list_task_comments', ['task_id' => $task->id]));
        $this->assertStringContainsString('comment.created', $this->tool($staff, 'get_task_activity', ['task_id' => $task->id]));
        $this->assertStringContainsString('comment.created', $this->tool($staff, 'get_project_activity', ['project_id' => $project->id]));

        foreach ([
            ['add_task_comment', ['task_id' => $task->id, 'body' => 'x']],
            ['list_task_comments', ['task_id' => $task->id]],
            ['get_task_activity', ['task_id' => $task->id]],
            ['get_project_activity', ['project_id' => $project->id]],
            ['list_project_members', ['project_id' => $project->id]],
        ] as [$name, $args]) {
            $this->assertStringStartsWith('DITOLAK', $this->tool($outsider, $name, $args), $name);
        }
        $this->assertSame(1, Comment::where('task_id', $task->id)->count());
    }

    public function test_admin_can_do_everything_without_membership(): void
    {
        $manager = $this->makeUser('manager');
        $project = $this->makeProject($manager);
        $task = $this->makeTask($project, $manager, ['due_date' => now()->addDays(5)->toDateString()]);
        $admin = $this->makeUser('admin');

        $this->assertStringContainsString((string) $task->id, $this->tool($admin, 'get_schedule'));
        $this->tool($admin, 'update_task', ['task_id' => $task->id, 'due_date' => '2027-02-01']);
        $this->assertSame('2027-02-01', $task->fresh()->due_date->toDateString());
        $this->assertStringContainsString('berhasil dihapus', $this->tool($admin, 'delete_task', ['task_id' => $task->id]));
    }
}
