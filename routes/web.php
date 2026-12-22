<?php

use App\Http\Controllers\ActivityController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\ChatbotController;
use App\Http\Controllers\CommentAttachmentController;
use App\Http\Controllers\CommentController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\DirectMessageController;
use App\Http\Controllers\InvitationController;
use App\Http\Controllers\LoginPageController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\PasswordController;
use App\Http\Controllers\PriorityController;
use App\Http\Controllers\ProjectController;
use App\Http\Controllers\ProjectMemberController;
use App\Http\Controllers\SettingsController;
use App\Http\Controllers\TaskAttachmentController;
use App\Http\Controllers\TaskController;
use App\Http\Controllers\UserController;
use Illuminate\Support\Facades\Route;

// Halaman frontend (host Blade minimal + React + Tailwind)
Route::redirect('/', '/login');
Route::get('/login', LoginPageController::class)->name('login');

// Preview UI saja: tidak memuat data pengguna/project nyata atau endpoint AI.
Route::view('/dashboard/preview', 'dashboard')->name('dashboard.preview');

// Publik
Route::get('/invitations/{token}', [InvitationController::class, 'show']);
// Halaman registrasi dari tautan email undangan (/register?token=...).
Route::get('/register', [InvitationController::class, 'registerPage'])->middleware('throttle:60,1')->name('register');
Route::post('/auth/register', [AuthController::class, 'register'])->middleware('throttle:10,1');
Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:5,1');

// Lupa password: token reset disimpan di cache, bukan tabel (ERD tetap 13 tabel).
Route::get('/forgot-password', [PasswordController::class, 'forgotPage'])->name('password.request');
Route::post('/auth/forgot-password', [PasswordController::class, 'sendResetLink'])
    ->middleware('throttle:5,1')->name('password.email');
Route::get('/reset-password/{token}', [PasswordController::class, 'resetPage'])->name('password.reset');
Route::post('/auth/reset-password', [PasswordController::class, 'reset'])
    ->middleware('throttle:10,1')->name('password.update');

// Perlu login (guard web, session cookie)
Route::middleware('auth')->group(function () {
    Route::view('/dashboard', 'dashboard')->name('dashboard');
    // Ringkasan angka + daftar task dashboard dalam satu snapshot (mendukung ETag/304).
    Route::get('/dashboard/monitoring', [DashboardController::class, 'monitoring'])->name('dashboard.monitoring');
    Route::view('/calendar', 'dashboard')->name('calendar');
    Route::view('/kanban', 'dashboard')->name('kanban');
    Route::view('/profile', 'dashboard')->name('profile');
    Route::view('/profile/messages', 'dashboard')->name('profile.messages');
    Route::view('/settings', 'dashboard')->name('settings');
    Route::get('/settings/preferences', [SettingsController::class, 'show'])->name('settings.show');
    Route::patch('/settings/preferences', [SettingsController::class, 'update'])->name('settings.update');
    // Ganti password lewat email: tautan dikirim ke email user yang login.
    Route::post('/settings/password/email', [PasswordController::class, 'sendChangeLink'])
        ->middleware('throttle:5,1')->name('settings.password');
    Route::post('/auth/logout', [AuthController::class, 'logout']);
    Route::get('/auth/me', [AuthController::class, 'me']);
    Route::get('/notifications', [NotificationController::class, 'index']);
    Route::post('/notifications/read-all', [NotificationController::class, 'readAll']);
    Route::post('/notifications/{id}/read', [NotificationController::class, 'read'])->whereNumber('id');

    // Halaman Invitation (HTML, khusus admin) dan daftar undangan (JSON) berbagi URL.
    Route::get('/invitations', [InvitationController::class, 'index'])->name('invitations');
    Route::post('/invitations', [InvitationController::class, 'store']);
    Route::delete('/invitations/{invitation}', [InvitationController::class, 'destroy']);

    // AI Chatbot: aksi berjalan lewat policy yang sama dengan UI.
    Route::post('/chatbot/messages', [ChatbotController::class, 'message'])
        ->middleware('throttle:20,1')->name('chatbot.message');

    Route::get('/users', [UserController::class, 'index']);
    Route::get('/priorities', [PriorityController::class, 'index']);

    Route::get('/projects', [ProjectController::class, 'index']);
    Route::post('/projects', [ProjectController::class, 'store']);
    Route::get('/projects/{project}', [ProjectController::class, 'show']);
    Route::patch('/projects/{project}', [ProjectController::class, 'update']);
    Route::get('/projects/{project}/image', [ProjectController::class, 'image'])->name('projects.image');
    Route::delete('/projects/{project}', [ProjectController::class, 'destroy']);

    Route::get('/projects/{project}/members', [ProjectMemberController::class, 'index']);
    Route::post('/projects/{project}/members', [ProjectMemberController::class, 'store']);
    Route::patch('/projects/{project}/members/{userId}', [ProjectMemberController::class, 'update'])->whereNumber('userId');
    Route::delete('/projects/{project}/members/{userId}', [ProjectMemberController::class, 'destroy'])->whereNumber('userId');

    Route::get('/projects/{project}/tasks', [TaskController::class, 'index']);
    Route::post('/projects/{project}/tasks', [TaskController::class, 'store']);
    Route::get('/projects/{project}/tasks/{task}', [TaskController::class, 'page'])->name('tasks.page');
    Route::get('/tasks/{task}', [TaskController::class, 'show']);
    Route::get('/tasks/{task}/image', [TaskController::class, 'image'])->name('tasks.image');
    Route::patch('/tasks/{task}', [TaskController::class, 'update']);
    Route::delete('/tasks/{task}', [TaskController::class, 'destroy']);

    // Lampiran privat: unggah, unduh, dan hapus.
    Route::post('/tasks/{task}/attachments', [TaskAttachmentController::class, 'store'])->name('tasks.attachments.store');
    Route::get('/tasks/{task}/attachments/{attachment}', [TaskAttachmentController::class, 'download'])->name('tasks.attachments.download');
    Route::get('/tasks/{task}/attachments/{attachment}/preview', [TaskAttachmentController::class, 'preview'])->name('tasks.attachments.preview');
    Route::delete('/tasks/{task}/attachments/{attachment}', [TaskAttachmentController::class, 'destroy'])->name('tasks.attachments.destroy');

    Route::get('/tasks/{task}/comments', [CommentController::class, 'index']);
    Route::post('/tasks/{task}/comments', [CommentController::class, 'store']);

    // Lampiran komentar privat: terikat komentar, hanya untuk anggota project.
    Route::get('/tasks/{task}/comments/{comment}/attachments/{attachment}', [CommentAttachmentController::class, 'download'])
        ->name('comments.attachments.download');
    Route::get('/tasks/{task}/comments/{comment}/attachments/{attachment}/preview', [CommentAttachmentController::class, 'preview'])
        ->name('comments.attachments.preview');

    Route::get('/projects/{project}/activities', [ActivityController::class, 'project']);
    Route::get('/tasks/{task}/activities', [ActivityController::class, 'task']);

    // Pesan langsung untuk halaman Profile > Message.
    Route::prefix('messaging')->name('messaging.')->group(function () {
        Route::get('/users', [DirectMessageController::class, 'users'])->name('users.index');
        Route::get('/conversations', [DirectMessageController::class, 'conversations'])->name('conversations.index');
        Route::get('/users/{user}/messages', [DirectMessageController::class, 'messages'])->whereNumber('user')->name('users.messages.index');
        Route::post('/users/{user}/messages', [DirectMessageController::class, 'store'])->whereNumber('user')->name('users.messages.store');
        Route::post('/users/{user}/read', [DirectMessageController::class, 'read'])->whereNumber('user')->name('users.read');
        Route::delete('/messages/{message}', [DirectMessageController::class, 'destroy'])->whereNumber('message')->name('messages.destroy');
        Route::get('/messages/{message}/attachment', [DirectMessageController::class, 'attachment'])->whereNumber('message')->name('messages.attachment');
    });
});
