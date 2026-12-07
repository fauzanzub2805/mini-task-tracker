// Klien API AI Chatbot. Riwayat percakapan disimpan di browser dan dikirim
// ulang tiap pesan (server tidak menyimpan percakapan).
import { translate } from './i18n.js';
import { ApiError, csrfToken } from './messagingApi.js';

export const MAX_HISTORY = 20;

export async function sendChatMessage(message, history = [], { signal } = {}) {
    const response = await fetch('/chatbot/messages', {
        method: 'POST',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-CSRF-TOKEN': csrfToken(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({ message, history: history.slice(-MAX_HISTORY) }),
        signal,
    });

    let data = null;
    try {
        data = await response.json();
    } catch {
        data = null;
    }

    if (!response.ok) {
        const text = response.status === 401 || response.status === 419
            ? translate('board.chatbot.sessionExpired')
            : response.status === 429
                ? translate('board.chatbot.tooMany')
                // Pesan dari server (mis. belum dikonfigurasi) ditampilkan apa adanya.
                : data?.message || translate('board.chatbot.unavailable');
        throw new ApiError(text, response.status, data);
    }

    return data?.reply ?? '';
}
