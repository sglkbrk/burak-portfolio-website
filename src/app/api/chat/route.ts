import { NextRequest, NextResponse } from 'next/server';
import { CHATBOT_CONFIG, ChatMessage } from '@/config/chatbot';
import fs from 'fs';
import path from 'path';

export const runtime = 'nodejs';

// Bellek içi prompt önbelleği (mtimeMs değişmediği sürece disk okuması yapılmaz)
let cachedPrompt: { content: string; mtimeMs: number } | null = null;

function getSystemPrompt(): string {
  const promptPath = path.join(process.cwd(), 'prompt.md');
  if (!fs.existsSync(promptPath)) {
    throw new Error('prompt.md dosyası bulunamadı. Lütfen proje kök dizininde prompt.md dosyasının var olduğundan emin olun.');
  }

  const stat = fs.statSync(promptPath);
  if (!cachedPrompt || cachedPrompt.mtimeMs !== stat.mtimeMs) {
    cachedPrompt = {
      content: fs.readFileSync(promptPath, 'utf-8'),
      mtimeMs: stat.mtimeMs
    };
  }

  return cachedPrompt.content;
}

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.OPENROUTER_API_KEY;

    if (!apiKey) {
      console.error('OPENROUTER_API_KEY eksik.');
      return NextResponse.json(
        { error: CHATBOT_CONFIG.errorMessage },
        { status: 500 }
      );
    }

    const body = await req.json();
    const incomingMessages: ChatMessage[] = Array.isArray(body?.messages) ? body.messages : [];

    // Hatalı (⚠️ ile başlayan) veya boş mesajları filtrele ve son 6 mesajı (son 3 soru-cevap) al
    const recentMessages = incomingMessages
      .filter(
        (m) =>
          m &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string' &&
          m.content.trim() !== '' &&
          !m.content.startsWith('⚠️')
      )
      .slice(-6);

    const systemPrompt = getSystemPrompt();

    const messages = [
      {
        role: 'system',
        content: systemPrompt
      },
      ...recentMessages
    ];

    const fetchOpenRouter = async () => {
      return fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': process.env.NEXT_PUBLIC_SITE_URL || 'https://buraksaglik.com',
          'X-Title': 'Burak Saglik Portfolio AI Assistant'
        },
        body: JSON.stringify({
          model: CHATBOT_CONFIG.model,
          messages,
          stream: true
        })
      });
    };

    // İlk deneme
    let openRouterResponse = await fetchOpenRouter();

    // Ücretsiz sağlayıcı geçici bir hata verdiyse (404, 429, 500, 502, 503, 504) 1 kez arka planda tekrar dene
    if (!openRouterResponse.ok && [404, 429, 500, 502, 503, 504].includes(openRouterResponse.status)) {
      console.warn(`OpenRouter ${openRouterResponse.status} hatası verdi, 1 saniye sonra tekrar deneniyor...`);
      await new Promise((res) => setTimeout(res, 1000));
      openRouterResponse = await fetchOpenRouter();
    }

    if (!openRouterResponse.ok) {
      const errorText = await openRouterResponse.text().catch(() => '');
      console.error('OpenRouter API hatası (sunucu logu):', openRouterResponse.status, errorText);
      // Kullanıcıya ham hata metni yerine sade mesaj dön
      return NextResponse.json(
        { error: CHATBOT_CONFIG.errorMessage },
        { status: openRouterResponse.status }
      );
    }

    if (!openRouterResponse.body) {
      console.error('OpenRouter yanıt gövdesi boş döndü.');
      return NextResponse.json({ error: CHATBOT_CONFIG.errorMessage }, { status: 502 });
    }

    // SSE (Server-Sent Events) akışını temiz metin akışına dönüştür
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const reader = openRouterResponse.body.getReader();

    let buffer = '';

    const stream = new ReadableStream({
      async pull(controller) {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              if (buffer.trim()) {
                const lines = buffer.split('\n');
                for (const line of lines) {
                  const trimmed = line.trim();
                  if (trimmed.startsWith('data:')) {
                    const dataStr = trimmed.replace(/^data:\s*/, '');
                    if (dataStr !== '[DONE]') {
                      try {
                        const parsed = JSON.parse(dataStr);
                        const delta = parsed.choices?.[0]?.delta?.content;
                        if (delta) controller.enqueue(encoder.encode(delta));
                      } catch {
                        // ignore
                      }
                    }
                  }
                }
              }
              controller.close();
              break;
            }

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || !trimmed.startsWith('data:')) continue;

              const dataStr = trimmed.replace(/^data:\s*/, '');
              if (dataStr === '[DONE]') {
                controller.close();
                return;
              }

              try {
                const parsed = JSON.parse(dataStr);
                const deltaContent = parsed.choices?.[0]?.delta?.content;
                if (deltaContent) {
                  controller.enqueue(encoder.encode(deltaContent));
                }
              } catch {
                // Parçalı veya geçersiz JSON satırlarını yoksay
              }
            }
          }
        } catch (err) {
          console.error('Stream okuma hatası:', err);
          controller.error(err);
        }
      },
      cancel() {
        reader.cancel();
      }
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive'
      }
    });
  } catch (error: unknown) {
    console.error('Chat API route exception (sunucu logu):', error);
    return NextResponse.json(
      { error: CHATBOT_CONFIG.errorMessage },
      { status: 500 }
    );
  }
}
