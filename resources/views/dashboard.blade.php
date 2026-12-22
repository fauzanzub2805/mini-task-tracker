<!DOCTYPE html>
<html lang="{{ request()->user()?->locale ?? 'en' }}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    @php
        $page = match (true) {
            request()->routeIs('profile.messages') => 'messages',
            request()->routeIs('profile') => 'profile',
            request()->routeIs('settings') => 'settings',
            request()->routeIs('kanban') => 'kanban',
            request()->routeIs('calendar') => 'calendar',
            request()->is('projects', 'projects/*') => 'projects',
            request()->routeIs('invitations') => 'invitations',
            default => 'dashboard',
        };
        $isAppPage = request()->routeIs('dashboard', 'profile', 'profile.messages', 'kanban', 'calendar', 'settings', 'invitations') || $page === 'projects';
        $account = $isAppPage ? request()->user() : null;
        $dashboardOptions = [
            'page' => $page,
            'user' => $account ? [
                'id' => $account->id,
                'name' => $account->name,
                'email' => $account->email,
                'roles' => $account->getRoleNames()->values()->all(),
                // Menu Invitation hanya untuk peran yang punya izin undangan (admin).
                'can' => ['invite' => $account->can('invitation.view')],
                'settings' => \App\Http\Controllers\SettingsController::payload($account),
            ] : null,
        ];
        $title = match ($page) {
            'messages' => 'Message',
            'profile' => 'Profile',
            'settings' => 'Settings',
            'projects' => 'Projects',
            'invitations' => 'Invitations',
            'kanban' => 'Kanban Board',
            'calendar' => 'Calendar',
            default => $account ? 'Dashboard' : 'Dashboard Preview',
        };
    @endphp
    <title>{{ $title }} · Rekayasa Task Tracker</title>
    @fonts
    @viteReactRefresh
    @vite(['resources/css/app.css', 'resources/js/dashboard.jsx'])
</head>
<body class="font-sans antialiased">
    <div id="dashboard-app" data-dashboard='@json($dashboardOptions)'></div>
    <noscript>Aktifkan JavaScript untuk melihat halaman ini.</noscript>
</body>
</html>
