<?php

namespace Tests\Feature;

use App\Ai\Agents\TaskAssistant;
use App\Models\Activity;
use App\Models\Task;
use App\Models\User;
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
}
