import type http from 'node:http';
import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { INITIAL_LAW_BOOKS } from '../data/booksData.ts';
import {
  searchAppCatalog,
  type VoiceSearchResultItem,
} from '../utils/appVoiceSearch.ts';
import { booksStructuresStore } from './ottCatalogStore.ts';
import { plansStore } from './plansStore.ts';
import { isAllowedOrigin } from './securityMiddleware.ts';

export const GEMINI_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
export const GEMINI_LIVE_MODEL = 'gemini-3.8-live';
export const DEFAULT_OPENROUTER_MODEL = 'openai/gpt-4o-mini';

export const OPENROUTER_CURATED_MODELS = [
  { id: 'openai/gpt-4o-mini', label: 'GPT-4o Mini', provider: 'OpenAI' },
  { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash', provider: 'Google' },
  { id: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet', provider: 'Anthropic' },
  { id: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B', provider: 'Meta' },
] as const;

export const LIVE_VOICE_OPTIONS = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'] as const;
export type LiveVoiceName = (typeof LIVE_VOICE_OPTIONS)[number];

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/wav',
  'audio/x-wav',
  'audio/mp3',
  'audio/mpeg',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/flac',
  'audio/aac',
]);

const OPENROUTER_MODEL_ID_REGEX = /^[a-zA-Z0-9._:/-]{2,120}$/;
const MAX_AUDIO_BASE64_LENGTH = 20 * 1024 * 1024; // ~15 MB decoded audio
const MAX_CHAT_MESSAGES = 20;
const MAX_CHAT_MESSAGE_CHARS = 8_000;
const MAX_LIVE_CHUNK_CHARS = 256 * 1024;

export interface OpenRouterChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ValidatedOpenRouterChatPayload {
  model: string;
  messages: OpenRouterChatMessage[];
  temperature: number;
}

export interface ValidatedOpenRouterVoiceSearchPayload {
  transcript: string;
  model: string;
  history: OpenRouterChatMessage[];
}

export interface ValidatedTranscribePayload {
  audioBase64: string;
  mimeType: string;
  prompt: string;
}

export function getOpenRouterStatus() {
  const apiKey = (process.env.OPENROUTER_API_KEY ?? '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  const envDefaultModel = (process.env.OPENROUTER_MODEL ?? '').trim();
  const defaultModel = OPENROUTER_MODEL_ID_REGEX.test(envDefaultModel)
    ? envDefaultModel
    : DEFAULT_OPENROUTER_MODEL;

  const hasDefaultInCurated = OPENROUTER_CURATED_MODELS.some((m) => m.id === defaultModel);
  const availableModels = hasDefaultInCurated
    ? [...OPENROUTER_CURATED_MODELS]
    : [
        {
          id: defaultModel,
          label: defaultModel === 'openrouter/free' ? 'OpenRouter Auto (Free)' : defaultModel,
          provider: 'OpenRouter',
        },
        ...OPENROUTER_CURATED_MODELS,
      ];

  return {
    configured: apiKey.length > 0,
    openRouterConfigured: apiKey.length > 0,
    geminiConfigured: geminiKey.length > 0,
    defaultModel,
    availableModels,
  };
}

export function createServerGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export async function searchAllAppContentOnServer(
  query: string,
  limit = 8
): Promise<VoiceSearchResultItem[]> {
  const [plans, ottMasterBooks] = await Promise.all([
    plansStore.listPlans(false).catch(() => []),
    booksStructuresStore.listMasterBooks().catch(() => []),
  ]);

  return searchAppCatalog(query, {
    books: INITIAL_LAW_BOOKS,
    plans,
    ottMasterBooks,
    language: 'en',
    limit,
  });
}

export function normalizeServerAudioMimeType(rawMimeType: unknown): string {
  if (typeof rawMimeType !== 'string') return '';
  const base = rawMimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  return base;
}

export function sanitizeLiveVoiceName(rawVoice: unknown): LiveVoiceName {
  if (typeof rawVoice === 'string') {
    const found = LIVE_VOICE_OPTIONS.find(
      (option) => option.toLowerCase() === rawVoice.trim().toLowerCase()
    );
    if (found) return found;
  }
  return 'Zephyr';
}

export function validateOpenRouterChatPayload(
  body: unknown
): { ok: true; value: ValidatedOpenRouterChatPayload } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const record = body as Record<string, unknown>;
  const rawModel =
    typeof record.model === 'string' && record.model.trim().length > 0
      ? record.model.trim()
      : getOpenRouterStatus().defaultModel;

  if (!OPENROUTER_MODEL_ID_REGEX.test(rawModel)) {
    return { ok: false, error: 'Invalid OpenRouter model identifier.' };
  }

  const rawMessages = record.messages;
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
    return { ok: false, error: 'At least one chat message is required.' };
  }
  if (rawMessages.length > MAX_CHAT_MESSAGES) {
    return {
      ok: false,
      error: `Too many messages in conversation (maximum ${MAX_CHAT_MESSAGES}).`,
    };
  }

  const sanitizedMessages: OpenRouterChatMessage[] = [];
  for (const item of rawMessages) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Each message must be an object with role and content.' };
    }
    const msg = item as Record<string, unknown>;
    const role = msg.role;
    if (role !== 'user' && role !== 'assistant') {
      return { ok: false, error: 'Message role must be "user" or "assistant".' };
    }
    const content = typeof msg.content === 'string' ? msg.content.trim() : '';
    if (!content) {
      return { ok: false, error: 'Message content cannot be empty.' };
    }
    if (content.length > MAX_CHAT_MESSAGE_CHARS) {
      return {
        ok: false,
        error: `Message exceeds the ${MAX_CHAT_MESSAGE_CHARS} character limit.`,
      };
    }
    sanitizedMessages.push({ role, content });
  }

  let temperature = 0.4;
  if (typeof record.temperature === 'number' && Number.isFinite(record.temperature)) {
    temperature = Math.max(0, Math.min(1.5, record.temperature));
  }

  return {
    ok: true,
    value: {
      model: rawModel,
      messages: sanitizedMessages,
      temperature,
    },
  };
}

export function validateOpenRouterVoiceSearchPayload(
  body: unknown
): { ok: true; value: ValidatedOpenRouterVoiceSearchPayload } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const record = body as Record<string, unknown>;
  const transcript = typeof record.transcript === 'string' ? record.transcript.trim() : '';
  if (!transcript) {
    return { ok: false, error: 'Spoken query (transcript) is required.' };
  }
  if (transcript.length > 2_000) {
    return { ok: false, error: 'Spoken query exceeds the 2000 character limit.' };
  }

  const rawModel =
    typeof record.model === 'string' && record.model.trim().length > 0
      ? record.model.trim()
      : getOpenRouterStatus().defaultModel;

  if (!OPENROUTER_MODEL_ID_REGEX.test(rawModel)) {
    return { ok: false, error: 'Invalid OpenRouter model identifier.' };
  }

  const history: OpenRouterChatMessage[] = [];
  if (Array.isArray(record.history)) {
    for (const item of record.history.slice(-8)) {
      if (!item || typeof item !== 'object') continue;
      const msg = item as Record<string, unknown>;
      if ((msg.role === 'user' || msg.role === 'assistant') && typeof msg.content === 'string') {
        const clean = msg.content.trim().slice(0, 1500);
        if (clean) {
          history.push({ role: msg.role, content: clean });
        }
      }
    }
  }

  return {
    ok: true,
    value: {
      transcript,
      model: rawModel,
      history,
    },
  };
}

export async function callOpenRouterChat(
  payload: ValidatedOpenRouterChatPayload,
  refererOrigin?: string,
  customSystemPrompt?: string
): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const apiKey = (process.env.OPENROUTER_API_KEY ?? '').trim();
  if (!apiKey) {
    return {
      status: 503,
      body: {
        error:
          'OpenRouter API key is not configured on the server. Add OPENROUTER_API_KEY in AI Studio Settings > Secrets and reload.',
        configured: false,
      },
    };
  }

  const systemPrompt =
    customSystemPrompt ??
    'You are a knowledgeable Constitutional & Legal Research Companion inside "The Constitution & Law" study app. ' +
      'Provide clear, accurate, neutral explanations of constitutions, statutes, Dr. B. R. Ambedkar’s constitutional philosophy, and landmark judgments. ' +
      'Cite specific Articles, Sections, or case names when relevant, and clarify that your answer is for educational study rather than formal legal advice.';

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    'X-Title': 'The Constitution & Law',
  };
  if (refererOrigin && /^https?:\/\//i.test(refererOrigin)) {
    headers['HTTP-Referer'] = refererOrigin;
  }

  try {
    const upstreamResponse = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: payload.model,
        temperature: payload.temperature,
        messages: [{ role: 'system', content: systemPrompt }, ...payload.messages],
      }),
    });

    const rawText = await upstreamResponse.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }

    if (!upstreamResponse.ok) {
      const nestedError =
        parsed && typeof parsed.error === 'object' && parsed.error !== null
          ? (parsed.error as Record<string, unknown>).message
          : parsed?.error;
      const safeMessage =
        typeof nestedError === 'string' && nestedError.trim().length > 0
          ? nestedError.trim().slice(0, 400)
          : `OpenRouter request failed with HTTP ${upstreamResponse.status}.`;
      return {
        status:
          upstreamResponse.status >= 400 && upstreamResponse.status < 600
            ? upstreamResponse.status
            : 502,
        body: { error: safeMessage },
      };
    }

    const choices = Array.isArray(parsed?.choices) ? parsed.choices : [];
    const firstChoice = choices[0] as Record<string, unknown> | undefined;
    const messageObj = firstChoice?.message as Record<string, unknown> | undefined;
    const reply = typeof messageObj?.content === 'string' ? messageObj.content.trim() : '';

    if (!reply) {
      return {
        status: 502,
        body: { error: 'OpenRouter returned an empty completion.' },
      };
    }

    return {
      status: 200,
      body: {
        reply,
        model: typeof parsed?.model === 'string' ? parsed.model : payload.model,
        usage: parsed?.usage ?? null,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach OpenRouter API.';
    return {
      status: 502,
      body: { error: `OpenRouter network error: ${message}` },
    };
  }
}

export async function callOpenRouterVoiceSearch(
  payload: ValidatedOpenRouterVoiceSearchPayload,
  refererOrigin?: string
): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const results = await searchAllAppContentOnServer(payload.transcript, 8);

  const catalogLines =
    results.length > 0
      ? results
          .map(
            (item, idx) =>
              `${idx + 1}. [${item.kind.toUpperCase()}] ${item.title} (${item.subtitle}) — ${item.snippet}`
          )
          .join('\n')
      : 'No direct local records matched the exact words, so answer concisely from general constitutional & legal knowledge and suggest related Articles or Books available in the app.';

  const availableBooksLine = INITIAL_LAW_BOOKS.map((b) => b.title.en).join(', ');

  const voiceSystemPrompt =
    'You are the Live Voice Assistant inside "The Constitution & Law" mobile study app. ' +
    'Speak in warm, concise, plain spoken sentences (2 to 4 sentences max, NO markdown asterisks or bullet lists because your reply will be spoken aloud!). ' +
    `Books currently in the library include: ${availableBooksLine}. ` +
    'Below are the exact in-app records retrieved for the user’s voice query. Reference the top matching book, article, section, or case law accurately and let the user know they can tap Read or Listen on the cards below.\n\n' +
    `MATCHED IN-APP RECORDS:\n${catalogLines}`;

  const messages: OpenRouterChatMessage[] = [
    ...payload.history,
    { role: 'user', content: payload.transcript },
  ];

  const completion = await callOpenRouterChat(
    {
      model: payload.model,
      messages,
      temperature: 0.35,
    },
    refererOrigin,
    voiceSystemPrompt
  );

  if (completion.status !== 200) {
    return {
      status: completion.status,
      body: {
        ...completion.body,
        query: payload.transcript,
        results,
      },
    };
  }

  return {
    status: 200,
    body: {
      reply: completion.body.reply,
      model: completion.body.model,
      query: payload.transcript,
      results,
    },
  };
}

export function validateTranscribePayload(
  body: unknown
): { ok: true; value: ValidatedTranscribePayload } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const record = body as Record<string, unknown>;
  const rawBase64 = typeof record.audioBase64 === 'string' ? record.audioBase64.trim() : '';
  if (!rawBase64) {
    return { ok: false, error: 'Audio data (audioBase64) is required.' };
  }

  const base64Body = rawBase64.includes(',')
    ? rawBase64.slice(rawBase64.indexOf(',') + 1).trim()
    : rawBase64;
  if (!base64Body) {
    return { ok: false, error: 'Audio payload is empty.' };
  }
  if (base64Body.length > MAX_AUDIO_BASE64_LENGTH) {
    return { ok: false, error: 'Audio recording is too large (maximum 15 MB).' };
  }
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(base64Body)) {
    return { ok: false, error: 'Audio payload must be valid base64.' };
  }

  const rawMime = typeof record.mimeType === 'string' ? record.mimeType : '';
  const baseRawMime = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!ALLOWED_AUDIO_MIME_TYPES.has(baseRawMime)) {
    return {
      ok: false,
      error: `Unsupported audio format "${baseRawMime || 'unknown'}". Supported formats: WebM, WAV, MP3, OGG, MP4/M4A, FLAC, AAC.`,
    };
  }
  const normalizedMime = normalizeServerAudioMimeType(rawMime);

  const customPrompt =
    typeof record.prompt === 'string' && record.prompt.trim().length > 0
      ? record.prompt.trim().slice(0, 400)
      : 'Transcribe this audio accurately with clear punctuation. Preserve legal terms, Article numbers, and proper names verbatim.';

  return {
    ok: true,
    value: {
      audioBase64: base64Body.replace(/\s+/g, ''),
      mimeType: normalizedMime,
      prompt: customPrompt,
    },
  };
}

export async function transcribeAudioWithGemini(
  payload: ValidatedTranscribePayload
): Promise<{ status: number; body: Record<string, unknown> }> {
  const ai = createServerGeminiClient();
  if (!ai) {
    return {
      status: 503,
      body: {
        error:
          'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in AI Studio Settings > Secrets.',
      },
    };
  }

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_TRANSCRIBE_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: payload.mimeType,
              data: payload.audioBase64,
            },
          },
          { text: payload.prompt },
        ],
      },
    });

    const transcript = (response.text ?? '').trim();
    return {
      status: 200,
      body: {
        transcript,
        model: GEMINI_TRANSCRIBE_MODEL,
        mimeType: payload.mimeType,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Audio transcription failed.';
    return {
      status: 502,
      body: { error: `Gemini transcription error: ${message}` },
    };
  }
}

const LIVE_APP_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'searchAppLibrary',
    description:
      'Searches inside The Constitution & Law app for specific articles, constitutional sections, laws, books, case laws, or Dr. B. R. Ambedkar writings so the user can immediately open, read, and listen to them.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description:
            'The topic, article number, legal section, book title, or case law name to search for (e.g., "Article 21", "Kesavananda Bharati", "Ambedkar", "Magna Carta").',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'listAvailableBooks',
    description:
      'Returns the list of all books currently available in The Constitution & Law library so the user can browse, open, read, and listen to them.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'searchStudyPlans',
    description:
      'Searches available study plans and structured reading/case-law tracks in the app.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Study plan topic or category (e.g., "Criminal Law", "Fundamental Rights", "Case Laws", or "all").',
        },
      },
      required: ['query'],
    },
  },
];

function safeSendWsJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachGeminiLiveWebSocketServer(httpServer: http.Server): WebSocketServer {
  const MAX_CONCURRENT_GLOBAL = 40;
  const MAX_CONCURRENT_PER_IP = 3;
  const MAX_SESSION_MS = 15 * 60 * 1000;
  let activeGlobalSessions = 0;
  const activeSessionsPerIp = new Map<string, number>();

  const wss = new WebSocketServer({
    server: httpServer,
    path: '/api/gemini/live',
    maxPayload: 512 * 1024,
  });

  wss.on('connection', (clientWs, req) => {
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (originHeader && !isAllowedOrigin(originHeader, req.headers.host)) {
      safeSendWsJson(clientWs, {
        type: 'error',
        message: 'Unauthorized WebSocket origin.',
      });
      clientWs.close(1008, 'Origin not allowed');
      return;
    }

    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      typeof forwarded === 'string' && forwarded.trim()
        ? forwarded.split(',')[0].trim().slice(0, 64)
        : (req.socket?.remoteAddress || 'unknown').slice(0, 64);

    const currentIpCount = activeSessionsPerIp.get(clientIp) ?? 0;
    if (activeGlobalSessions >= MAX_CONCURRENT_GLOBAL || currentIpCount >= MAX_CONCURRENT_PER_IP) {
      safeSendWsJson(clientWs, {
        type: 'error',
        message: 'Too many active live voice sessions. Please close an existing session and try again.',
      });
      clientWs.close(1013, 'Too many concurrent sessions');
      return;
    }

    const ai = createServerGeminiClient();
    if (!ai) {
      safeSendWsJson(clientWs, {
        type: 'error',
        message:
          'GEMINI_API_KEY is not configured on the server. Switch to OpenRouter Live Voice or add GEMINI_API_KEY in AI Studio Settings > Secrets.',
      });
      clientWs.close(1011, 'GEMINI_API_KEY missing');
      return;
    }

    activeGlobalSessions += 1;
    activeSessionsPerIp.set(clientIp, currentIpCount + 1);
    let quotaReleased = false;
    const releaseQuota = () => {
      if (quotaReleased) return;
      quotaReleased = true;
      activeGlobalSessions = Math.max(0, activeGlobalSessions - 1);
      const nextCount = (activeSessionsPerIp.get(clientIp) ?? 1) - 1;
      if (nextCount <= 0) {
        activeSessionsPerIp.delete(clientIp);
      } else {
        activeSessionsPerIp.set(clientIp, nextCount);
      }
    };

    const parsedUrl = new URL(req.url ?? '/api/gemini/live', 'http://localhost');
    const voiceName = sanitizeLiveVoiceName(parsedUrl.searchParams.get('voice'));
    const rawTopic = (parsedUrl.searchParams.get('topic') ?? '').trim().slice(0, 120);

    let sessionClosed = false;
    let activeSession: Awaited<ReturnType<typeof ai.live.connect>> | null = null;
    const sessionTimeout = setTimeout(() => {
      safeSendWsJson(clientWs, {
        type: 'error',
        message: 'Live voice session reached the 15-minute safety limit. Tap Start to begin a new session.',
      });
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.close(1000, 'Max session duration reached');
      }
    }, MAX_SESSION_MS);
    if (typeof sessionTimeout.unref === 'function') {
      sessionTimeout.unref();
    }

    const systemInstruction =
      'You are the Live Voice Assistant inside "The Constitution & Law" mobile study app. ' +
      'ALWAYS use your tools (listAvailableBooks, searchAppLibrary, searchStudyPlans) whenever the user asks what books are available, asks to find or open a specific Article, legal Section, Book, Case Law, or Study Plan! ' +
      'When results are returned by a tool, summarize the top matches concisely in 2 to 4 natural spoken sentences and tell the user they can tap Read or Listen on the cards displayed on screen.' +
      (rawTopic ? ` The learner is currently studying: ${rawTopic}.` : '');

    const sessionPromise = ai.live
      .connect({
        model: GEMINI_LIVE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations: LIVE_APP_TOOL_DECLARATIONS }],
          systemInstruction,
        },
        callbacks: {
          onopen: () => {
            safeSendWsJson(clientWs, {
              type: 'ready',
              model: GEMINI_LIVE_MODEL,
              voiceName,
            });
          },
          onmessage: (message: LiveServerMessage) => {
            // Handle function calls from Gemini Live -> search in-app catalog + push UI cards!
            const functionCalls = message.toolCall?.functionCalls ?? [];
            if (functionCalls.length > 0) {
              void (async () => {
                const functionResponses = [];
                for (const call of functionCalls) {
                  const args = (call.args ?? {}) as Record<string, unknown>;
                  let searchQuery = '';
                  if (call.name === 'listAvailableBooks') {
                    searchQuery = 'available books';
                  } else if (call.name === 'searchStudyPlans') {
                    const q = typeof args.query === 'string' ? args.query.trim() : '';
                    searchQuery = !q || q.toLowerCase() === 'all' ? 'available plans' : q;
                  } else {
                    searchQuery = typeof args.query === 'string' ? args.query.trim() : '';
                  }

                  const results = await searchAllAppContentOnServer(
                    searchQuery || 'available books',
                    8
                  );

                  safeSendWsJson(clientWs, {
                    type: 'searchResults',
                    query: searchQuery,
                    results,
                  });

                  functionResponses.push({
                    id: call.id,
                    name: call.name,
                    response: {
                      query: searchQuery,
                      totalFound: results.length,
                      matches: results.map((r) => ({
                        kind: r.kind,
                        title: r.title,
                        subtitle: r.subtitle,
                        snippet: r.snippet,
                      })),
                    },
                  });
                }

                const session = await sessionPromise;
                if (session && !sessionClosed && functionResponses.length > 0) {
                  session.sendToolResponse({ functionResponses });
                }
              })();
            }

            const serverContent = message.serverContent;
            if (!serverContent) return;

            if (serverContent.interrupted) {
              safeSendWsJson(clientWs, { type: 'interrupted' });
            }

            if (serverContent.inputTranscription?.text) {
              safeSendWsJson(clientWs, {
                type: 'inputTranscript',
                text: serverContent.inputTranscription.text,
              });
            }

            if (serverContent.outputTranscription?.text) {
              safeSendWsJson(clientWs, {
                type: 'outputTranscript',
                text: serverContent.outputTranscription.text,
              });
            }

            const parts = serverContent.modelTurn?.parts ?? [];
            for (const part of parts) {
              if (part.inlineData?.data) {
                safeSendWsJson(clientWs, {
                  type: 'audio',
                  data: part.inlineData.data,
                  mimeType: part.inlineData.mimeType ?? 'audio/pcm;rate=24000',
                });
              }
            }

            if (serverContent.turnComplete) {
              safeSendWsJson(clientWs, { type: 'turnComplete' });
            }
          },
          onerror: (err: unknown) => {
            const errMessage =
              err instanceof Error
                ? err.message
                : typeof err === 'object' && err !== null && 'message' in err
                  ? String((err as { message?: unknown }).message ?? 'Live session error')
                  : 'Gemini Live session error.';
            safeSendWsJson(clientWs, {
              type: 'error',
              message: errMessage,
            });
          },
          onclose: () => {
            if (!sessionClosed) {
              sessionClosed = true;
              safeSendWsJson(clientWs, { type: 'closed' });
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.close(1000, 'Gemini Live session closed');
              }
            }
          },
        },
      })
      .then((session) => {
        activeSession = session;
        if (sessionClosed) {
          try {
            session.close();
          } catch {
            // Ignore already-closed session
          }
        }
        return session;
      })
      .catch((err: unknown) => {
        const errMessage =
          err instanceof Error ? err.message : 'Failed to connect to Gemini Live API.';
        safeSendWsJson(clientWs, {
          type: 'error',
          message: errMessage,
        });
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.close(1011, 'Gemini Live connect failed');
        }
        return null;
      });

    clientWs.on('message', (rawData) => {
      if (sessionClosed) return;
      let parsed: Record<string, unknown>;
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf-8');
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = parsed.type;
      if (type === 'audio' && typeof parsed.audio === 'string' && parsed.audio.length > 0) {
        if (parsed.audio.length > MAX_LIVE_CHUNK_CHARS) return;
        const base64Pcm = parsed.audio;
        void sessionPromise.then((session) => {
          if (!session || sessionClosed) return;
          session.sendRealtimeInput({
            audio: {
              data: base64Pcm,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        });
      } else if (type === 'text' && typeof parsed.text === 'string') {
        const promptText = parsed.text.trim().slice(0, 2000);
        if (!promptText) return;
        void sessionPromise.then((session) => {
          if (!session || sessionClosed) return;
          session.sendRealtimeInput({ text: promptText });
        });
      }
    });

    const cleanup = () => {
      clearTimeout(sessionTimeout);
      releaseQuota();
      if (sessionClosed) return;
      sessionClosed = true;
      if (activeSession) {
        try {
          activeSession.close();
        } catch {
          // Ignore close error
        }
        activeSession = null;
      }
    };

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);
  });

  return wss;
}
