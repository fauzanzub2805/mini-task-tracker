@extends('layouts.guest')

@section('title', $passwordOptions['mode'] === 'reset' ? 'Reset password' : 'Forgot password')

@php
    // Data awal untuk React (token reset hanya dipakai untuk POST /auth/reset-password).
    $passwordOptions['csrfToken'] = csrf_token();
@endphp

@section('app')
    <div id="password-app" class="min-h-full" data-password-app='@json($passwordOptions)'></div>
@endsection
