@extends('layouts.guest')

@section('title', 'Create your account')

@php
    // Data awal untuk React. Token hanya ada bila undangan masih berlaku dan
    // hanya dipakai untuk POST /auth/register.
    $registerOptions['csrfToken'] = csrf_token();
@endphp

@section('app')
    <div id="register-app" class="min-h-full" data-register-app='@json($registerOptions)'></div>
@endsection
