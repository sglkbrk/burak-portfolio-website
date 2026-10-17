export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export const CHATBOT_CONFIG = {
  // OpenRouter üzerinde kullanılacak model
  model: process.env.OPENROUTER_MODEL || 'openrouter/free',

  // Sohbet penceresi ilk açıldığında gösterilecek karşılama mesajı
  welcomeMessage:
    'Merhaba! Ben Burak Sağlık\'ın yapay zeka asistanıyım. Burak\'ın deneyimi, projeleri, kullandığı teknolojiler veya iletişimi hakkında bana dilediğiniz dilde soru sorabilirsiniz! 🚀',

  // Bir hata oluştuğunda kullanıcıya gösterilecek sade ve nazik mesaj
  errorMessage: 'Şu anda kısa bir yoğunluk var, lütfen birkaç saniye sonra tekrar dener misin? 🙏',

  // Kullanıcının hızlıca seçebileceği örnek sorular
  suggestedQuestions: [
    'Burak kimdir ve ne iş yapar?',
    'Hangi teknolojilerde uzman?',
    'Öne çıkan projeleri neler?',
    'Burak ile nasıl iletişime geçebilirim?'
  ]
};
