'use client';

import React, { useState, useRef, useEffect, useCallback, memo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CHATBOT_CONFIG, ChatMessage } from '@/config/chatbot';

// Mesaj balonlarını memoize ederek gereksiz re-render'ları önlüyoruz
const MessageBubble = memo(function MessageBubble({ msg }: { msg: ChatMessage }) {
  const isUser = msg.role === 'user';
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl shadow-sm text-[13px] leading-relaxed whitespace-pre-wrap break-words ${
          isUser
            ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 rounded-tr-sm'
            : 'bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-100 rounded-tl-sm border border-zinc-200/50 dark:border-zinc-700/50'
        }`}
      >
        {msg.content || (
          <span className="inline-flex items-center space-x-1 py-1">
            <span className="w-1.5 h-1.5 bg-zinc-400 rounded-full animate-bounce [animation-delay:-0.3s]"></span>
            <span className="w-1.5 h-1.5 bg-zinc-400 rounded-full animate-bounce [animation-delay:-0.15s]"></span>
            <span className="w-1.5 h-1.5 bg-zinc-400 rounded-full animate-bounce"></span>
          </span>
        )}
      </div>
    </div>
  );
});

export default function ChatBot() {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      role: 'assistant',
      content: CHATBOT_CONFIG.welcomeMessage
    }
  ]);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Performanslı aşağı kaydırma (smooth scroll iptal ve gecikmelerini önler)
  const scrollToBottom = useCallback((smooth = false) => {
    const container = messagesContainerRef.current;
    if (!container) return;
    if (smooth) {
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
    } else {
      container.scrollTop = container.scrollHeight;
    }
  }, []);

  // Pencere ilk açıldığında masaüstünde input'a odaklan ve aşağı kaydır
  useEffect(() => {
    if (isOpen) {
      scrollToBottom(false);
      if (window.matchMedia('(pointer: fine)').matches) {
        const timer = setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 150);
        return () => clearTimeout(timer);
      }
    }
  }, [isOpen, scrollToBottom]);

  // ESC tuşuna basıldığında pencereyi kapat
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const handleSendMessage = async (textToSend?: string) => {
    const messageContent = (textToSend ?? input).trim();
    if (!messageContent || isLoading) return;

    const userMessage: ChatMessage = { role: 'user', content: messageContent };
    const updatedMessages = [...messages, userMessage];

    setMessages(updatedMessages);
    setInput('');
    setIsLoading(true);

    // Kullanıcı mesajı gönderdiğinde yumuşakça kaydır
    requestAnimationFrame(() => scrollToBottom(true));

    // Boş asistan mesajını ekle
    const assistantIndex = updatedMessages.length;
    setMessages((prev) => [...prev, { role: 'assistant', content: '' }]);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // İlk karşılama mesajını hariç tutup son mesajları API'ye ilet
          messages: updatedMessages.filter((_, idx) => idx > 0)
        })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `İstek başarısız oldu (${response.status})`);
      }

      if (!response.body) {
        throw new Error('Yanıt akışı okunamadı.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let streamedContent = '';
      let animFrameId: number | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        streamedContent += chunk;

        // Çok hızlı gelen stream parçalarını ekran yenileme hızında birleştirerek render maliyetini düşür
        if (!animFrameId) {
          animFrameId = requestAnimationFrame(() => {
            setMessages((prev) => {
              const next = [...prev];
              if (next[assistantIndex]) {
                next[assistantIndex] = {
                  ...next[assistantIndex],
                  content: streamedContent
                };
              }
              return next;
            });
            scrollToBottom(false);
            animFrameId = null;
          });
        }
      }

      if (animFrameId) cancelAnimationFrame(animFrameId);

      // Akış bittiğinde son halini garantile
      setMessages((prev) => {
        const next = [...prev];
        if (next[assistantIndex]) {
          next[assistantIndex] = {
            ...next[assistantIndex],
            content: streamedContent.trim() ? streamedContent : CHATBOT_CONFIG.errorMessage
          };
        }
        return next;
      });
      scrollToBottom(false);
    } catch (err: unknown) {
      console.error('Chat stream error (client log):', err);
      setMessages((prev) => {
        const next = [...prev];
        if (next[assistantIndex]) {
          next[assistantIndex] = {
            role: 'assistant',
            content: CHATBOT_CONFIG.errorMessage
          };
        }
        return next;
      });
      scrollToBottom(true);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleSendMessage();
  };

  return (
    <aside aria-label="AI Sohbet Asistanı" className="fixed bottom-5 right-5 z-50 font-sans">
      {/* Sohbet Penceresi */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="mb-4 flex flex-col w-[calc(100vw-2.5rem)] sm:w-[380px] h-[520px] max-h-[80dvh] bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 bg-zinc-100/80 dark:bg-zinc-800/80 border-b border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center space-x-2.5">
                <div className="relative">
                  <div className="w-8 h-8 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 flex items-center justify-center font-bold text-xs shadow-sm">
                    AI
                  </div>
                  <span
                    className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-500 border-2 border-white dark:border-zinc-900 rounded-full"
                    title="Çevrimiçi"
                  />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-white leading-none">
                    Burak AI Asistan
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Burak Sağlık hakkında soru sor
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200/50 dark:hover:bg-zinc-700/50 rounded-lg transition-colors cursor-pointer"
                aria-label="Sohbet penceresini kapat"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Mesaj Listesi (Kaydırılabilir Konteyner) */}
            <div
              ref={messagesContainerRef}
              className="flex-1 p-4 overflow-y-auto space-y-3.5 text-sm will-change-scroll"
            >
              {messages.map((msg, index) => (
                <MessageBubble key={index} msg={msg} />
              ))}

              {/* İlk açılışta önerilen hızlı sorular */}
              {messages.length === 1 && (
                <div className="pt-2">
                  <p className="text-[11px] font-medium text-zinc-400 mb-2 uppercase tracking-wider">
                    Örnek Sorular
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {CHATBOT_CONFIG.suggestedQuestions.map((q, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSendMessage(q)}
                        disabled={isLoading}
                        className="text-left text-xs bg-zinc-50 dark:bg-zinc-800/60 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 py-2 px-3 rounded-xl border border-zinc-200/80 dark:border-zinc-700/80 transition-all hover:border-zinc-400 dark:hover:border-zinc-500 cursor-pointer"
                      >
                        💡 {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Input Alanı */}
            <form
              onSubmit={handleSubmit}
              className="p-3 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 flex items-center gap-2"
            >
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Bir soru yazın (istediğiniz dilde)..."
                disabled={isLoading}
                className="flex-1 min-w-0 bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-white rounded-xl px-3.5 py-2 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-white transition disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!input.trim() || isLoading}
                aria-label="Mesajı gönder"
                className="p-2 bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 rounded-xl hover:opacity-90 transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-sm"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14M12 5l7 7-7 7" />
                </svg>
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sağ Altta Sabit Kalan Minimal Açma / Kapatma Butonu */}
      <motion.button
        type="button"
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => setIsOpen(!isOpen)}
        aria-label={isOpen ? 'Sohbeti Kapat' : 'Burak AI Sohbet Asistanını Aç'}
        className="w-13 h-13 p-3.5 rounded-full bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow-xl hover:shadow-2xl flex items-center justify-center transition-all cursor-pointer border border-zinc-700/20"
      >
        <AnimatePresence mode="wait" initial={false}>
          {isOpen ? (
            <motion.span
              key="close"
              initial={{ rotate: -90, opacity: 0 }}
              animate={{ rotate: 0, opacity: 1 }}
              exit={{ rotate: 90, opacity: 0 }}
              transition={{ duration: 0.15 }}
            >
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </motion.span>
          ) : (
            <motion.span
              key="chat"
              initial={{ scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.7, opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="relative flex items-center justify-center"
            >
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
                />
              </svg>
              {/* Dikkat çekici küçük yanıp sönen yeşil nokta */}
              <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
              </span>
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>
    </aside>
  );
}
