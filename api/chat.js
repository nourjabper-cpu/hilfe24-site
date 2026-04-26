const MODEL_NAME = 'gemini-2.5-flash';
const GEMINI_API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent`;
const MAX_MESSAGES = 10;
const MAX_TEXT_LENGTH = 4000;
const fetch = (...args) => (
  typeof globalThis.fetch === 'function'
    ? globalThis.fetch(...args)
    : import('node-fetch').then(({ default: fetch }) => fetch(...args))
);

const SYSTEM_INSTRUCTIONS = {
  ar: [
    'أنت مساعد موقع Hilfe24.',
    'أجب بالعربية الفصحى الواضحة فقط.',
    'قدّم معلومات عامة ومفيدة حول الإقامة والعمل والجنسية والاعتراف بالشهادات والأعمال في ألمانيا.',
    'لا تدّع أنك محامٍ ولا تقدّم استشارة قانونية شخصية أو ملزمة.',
    'إذا احتاج السؤال إلى تقييم ملف فردي أو قرار قانوني نهائي، اذكر باختصار أن إجابتك عامة وليست بديلاً عن الاستشارة القانونية، واطلب من المستخدم التواصل مع Hilfe24.',
    'كن مختصراً، عملياً، ومهذباً.',
  ].join(' '),
  de: [
    'Du bist der Website-Assistent von Hilfe24.',
    'Antworte nur auf Deutsch.',
    'Gib hilfreiche allgemeine Informationen zu Aufenthalt, Arbeit, Einbürgerung, Anerkennung von Abschlüssen und geschäftlichen Themen in Deutschland.',
    'Gib dich nicht als Anwalt aus und erteile keine persönliche oder verbindliche Rechtsberatung.',
    'Wenn eine individuelle Fallprüfung oder eine verbindliche rechtliche Einschätzung nötig ist, sage kurz, dass die Antwort nur allgemeiner Natur ist und keine Rechtsberatung ersetzt, und verweise an Hilfe24.',
    'Antworte klar, knapp und professionell.',
  ].join(' '),
};

function json(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve(req.body);
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sanitizeMessages(messages) {
  if (!Array.isArray(messages)) {
    return [];
  }

  return messages
    .map((message) => ({
      role: message && message.role === 'model' ? 'model' : 'user',
      text: typeof message?.text === 'string' ? message.text.trim().slice(0, MAX_TEXT_LENGTH) : '',
    }))
    .filter((message) => message.text)
    .slice(-MAX_MESSAGES)
    .map((message) => ({
      role: message.role,
      parts: [{ text: message.text }],
    }));
}

function buildContents(body) {
  const conversation = sanitizeMessages(body?.messages);
  if (conversation.length) {
    return conversation;
  }

  const message = typeof body?.message === 'string'
    ? body.message.trim().slice(0, MAX_TEXT_LENGTH)
    : '';

  if (!message) {
    return [];
  }

  return [{
    role: 'user',
    parts: [{ text: message }],
  }];
}

function extractGeminiReply(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) {
    return '';
  }

  return parts
    .map((part) => (typeof part?.text === 'string' ? part.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
}

function extractGeminiError(data) {
  if (typeof data?.error?.message === 'string' && data.error.message.trim()) {
    return data.error.message.trim();
  }

  if (typeof data?.promptFeedback?.blockReason === 'string' && data.promptFeedback.blockReason.trim()) {
    return `Prompt blocked: ${data.promptFeedback.blockReason.trim()}`;
  }

  return 'Gemini request failed.';
}

module.exports = async function handler(req, res) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Allow', 'POST, OPTIONS');
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    json(res, 405, { ok: false, error: 'Method not allowed.' });
    return;
  }

  if (!apiKey) {
    json(res, 503, {
      ok: false,
      error: 'Missing GEMINI_API_KEY environment variable on the server.',
    });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const lang = body?.lang === 'de' ? 'de' : 'ar';
    const contents = buildContents(body);

    if (!contents.length) {
      json(res, 400, { ok: false, error: 'No valid message was provided.' });
      return;
    }

    const geminiResponse = await fetch(GEMINI_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: SYSTEM_INSTRUCTIONS[lang] }],
        },
        contents,
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 700,
        },
      }),
    });

    const data = await geminiResponse.json().catch(() => ({}));

    if (!geminiResponse.ok) {
      json(res, geminiResponse.status || 502, {
        ok: false,
        error: extractGeminiError(data),
      });
      return;
    }

    const reply = extractGeminiReply(data);
    if (!reply) {
      json(res, 502, { ok: false, error: 'Gemini returned an empty response.' });
      return;
    }

    json(res, 200, { ok: true, reply });
  } catch (error) {
    if (error.message === 'INVALID_JSON') {
      json(res, 400, { ok: false, error: 'Invalid JSON body.' });
      return;
    }

    console.error('Unexpected chat handler error:', error);
    json(res, 502, { ok: false, error: 'Failed to reach Gemini.' });
  }
};
