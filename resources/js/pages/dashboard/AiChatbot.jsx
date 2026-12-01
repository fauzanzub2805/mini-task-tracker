import { useEffect, useRef, useState } from 'react';
import { sendChatMessage } from '../../lib/chatbotApi.js';
import '../../../css/chatbot.css';

const SUGGESTIONS = [
    'Task saya yang deadline-nya paling dekat apa saja?',
    'Tampilkan semua project saya',
    'Buat task baru',
];

// Tampilkan **tebal** sederhana dari jawaban AI tanpa merender HTML mentah.
function renderText(text) {
    return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (
        part.startsWith('**') && part.endsWith('**')
            ? <strong key={i}>{part.slice(2, -2)}</strong>
            : part
    ));
}

export function AiChatbot({ name }) {
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState('');
    const [sending, setSending] = useState(false);
    const [error, setError] = useState('');
    const logRef = useRef(null);
    const inputRef = useRef(null);

    useEffect(() => {
        logRef.current?.scrollTo?.({ top: logRef.current.scrollHeight, behavior: 'smooth' });
    }, [messages, sending]);

    async function send(text) {
        const message = text.trim();
        if (!message || sending) return;

        const history = messages;
        setMessages([...history, { role: 'user', content: message }]);
        setInput('');
        setError('');
        setSending(true);

        try {
            const reply = await sendChatMessage(message, history);
            setMessages(current => [...current, { role: 'assistant', content: reply || '(Tidak ada jawaban.)' }]);
            // Data mungkin berubah lewat chatbot: minta tabel monitoring memuat ulang.
            window.dispatchEvent(new CustomEvent('projects:changed'));
        } catch (failure) {
            setError(failure.message);
            // Kembalikan pesan ke input agar user bisa mengirim ulang.
            setMessages(history);
            setInput(message);
        } finally {
            setSending(false);
            inputRef.current?.focus();
        }
    }

    function onSubmit(event) {
        event.preventDefault();
        send(input);
    }

    const started = messages.length > 0 || sending;

    return <section id="ai-chatbot" className="dashboard-welcome" aria-labelledby="welcome-title">
        <h1 id="welcome-title">Welcome, {name.split(/\s+/)[0]}!</h1>
        <p>Tanya AI tentang project dan task Anda, atau minta AI membuat dan mengubahnya.</p>

        {started && <div className="chatbot-log" ref={logRef} role="log" aria-live="polite" aria-label="Percakapan AI Chatbot">
            {messages.map((message, i) => <div key={i} className={`chatbot-msg is-${message.role}`}>
                <span className="sr-only">{message.role === 'user' ? 'Anda: ' : 'AI: '}</span>
                {renderText(message.content)}
            </div>)}
            {sending && <div className="chatbot-msg is-assistant is-typing">AI sedang mengetik…</div>}
        </div>}

        {!started && <div className="chatbot-suggestions">
            {SUGGESTIONS.map(text => <button key={text} type="button" onClick={() => send(text)}>{text}</button>)}
        </div>}

        {error && <p className="chatbot-error" role="alert">{error}</p>}

        <form className="dashboard-search" onSubmit={onSubmit}>
            <div>
                <input
                    ref={inputRef}
                    aria-label="AI Chatbot"
                    placeholder="Ketik di sini untuk mencari task atau membuat project & task baru..."
                    value={input}
                    maxLength={2000}
                    onChange={event => setInput(event.target.value)}
                    disabled={sending}
                />
                {started && <button type="button" className="chatbot-reset" onClick={() => { setMessages([]); setError(''); }} aria-label="Mulai percakapan baru" title="Percakapan baru">↺</button>}
            </div>
            <button type="submit" disabled={sending || !input.trim()} aria-label="Kirim ke AI">➤</button>
        </form>

        {!started && <img src="/images/login-illustration.png" alt="" className="dashboard-illustration" />}
    </section>;
}
