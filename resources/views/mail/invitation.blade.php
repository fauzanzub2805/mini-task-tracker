{{-- Sama seperti <x-mail::message>, tetapi kop dan kaki memakai nama produk. --}}
<x-mail::layout>
<x-slot:header>
<x-mail::header :url="config('app.url')">
{{ $brand }}
</x-mail::header>
</x-slot:header>

# {{ $copy['heading'] }}

{{ $copy['intro'] }}

<x-mail::button :url="$url">
{{ $copy['action'] }}
</x-mail::button>

{{ $copy['expiry'] }}

{{ $copy['ignore'] }}

<x-slot:footer>
<x-mail::footer>
© {{ date('Y') }} {{ $brand }}
</x-mail::footer>
</x-slot:footer>
</x-mail::layout>
