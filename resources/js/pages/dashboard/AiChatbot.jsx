import { useEffect, useRef, useState } from 'react';
import { sendChatMessage } from '../../lib/chatbotApi.js';
import { useI18n } from '../../lib/i18n.js';
import '../../../css/chatbot.css';

// Kunci saran pertanyaan; teksnya dikirim ke AI dalam bahasa aktif.
const SUGGESTIONS = ['board.chatbot.suggestion1', 'board.chatbot.suggestion2', 'board.chatbot.suggestion3'];

// Tampilkan **tebal** sederhana dari jawaban AI tanpa merender HTML mentah.
function renderText(text) {
    return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (
        part.startsWith('**') && part.endsWith('**')
            ? <strong key={i}>{part.slice(2, -2)}</strong>
            : part
    ));
}

export function AiChatbot({ name }) {
    const { t } = useI18n();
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
            setMessages(current => [...current, { role: 'assistant', content: reply || t('board.chatbot.noReply') }]);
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
        <h1 id="welcome-title">{t('board.chatbot.welcome', { name: name.split(/\s+/)[0] })}</h1>
        <p>{t('board.chatbot.intro')}</p>

        {started && <div className="chatbot-log" ref={logRef} role="log" aria-live="polite" aria-label={t('board.chatbot.log')}>
            {messages.map((message, i) => <div key={i} className={`chatbot-msg is-${message.role}`}>
                <span className="sr-only">{message.role === 'user' ? t('board.chatbot.you') : t('board.chatbot.ai')}</span>
                {renderText(message.content)}
            </div>)}
            {sending && <div className="chatbot-msg is-assistant is-typing">{t('board.chatbot.typing')}</div>}
        </div>}

        {!started && <div className="chatbot-suggestions">
            {SUGGESTIONS.map(key => t(key)).map(text => <button key={text} type="button" onClick={() => send(text)}>{text}</button>)}
        </div>}

        {error && <p className="chatbot-error" role="alert">{error}</p>}

        <form className="dashboard-search" onSubmit={onSubmit}>
            <div>
                <input
                    ref={inputRef}
                    aria-label={t('board.chatbot.input')}
                    placeholder={t('board.chatbot.placeholder')}
                    value={input}
                    maxLength={2000}
                    onChange={event => setInput(event.target.value)}
                    disabled={sending}
                />
                {started && <button type="button" className="chatbot-reset" onClick={() => { setMessages([]); setError(''); }} aria-label={t('board.chatbot.reset')} title={t('board.chatbot.resetTitle')}>↺</button>}
            </div>
            <button type="submit" disabled={sending || !input.trim()} aria-label={t('board.chatbot.send')}>➤</button>
        </form>

        {!started && <img src="/images/login-illustration.png" alt="" className="dashboard-illustration" />}
    </section>;
}
