// Photo import: turning a photo of a recipe into text the parser can read.
// The transcription goes through a vision model over an OpenAI-compatible chat completions
// endpoint. No provider is configured in the repo: the function is exercised in CI with a
// fake fetch, and real provider testing waits for credentials (OPENAI_API_KEY).

export class MissingCredentialsError extends Error {
  constructor() {
    super('Photo import needs a vision provider key on the server.');
    this.name = 'MissingCredentialsError';
  }
}

export class TranscriptionError extends Error {
  readonly usage?: TranscribeUsage;
  constructor(message: string, usage?: TranscribeUsage) {
    super(message);
    this.name = 'TranscriptionError';
    if (usage !== undefined) this.usage = usage;
  }
}

export interface TranscribeOptions {
  apiKey?: string;
  model?: string;
  endpoint?: string;
  fetchImpl?: typeof fetch;
  maxOutputTokens?: number;
  maxAttempts?: number;
  timeoutMs?: number;
}

export interface TranscribeUsage {
  promptTokens: number | null;
  completionTokens: number | null;
}

export interface TranscribeResult {
  text: string;
  model: string;
  usage: TranscribeUsage;
}

const DEFAULT_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
export const DEFAULT_VISION_MODEL = 'gpt-4o-mini';

function tokenCount(raw: unknown): number | null {
  return Number.isInteger(raw) && (raw as number) >= 0 && (raw as number) <= 2147483647
    ? (raw as number)
    : null;
}

const TRANSCRIBE_PROMPT =
  'Transcribe every piece of recipe text in this image exactly as written, line by line: ' +
  'the dish name, servings, times, ingredient lines with amounts and units, and the method. ' +
  'Ignore page chrome, page numbers, timestamps and app controls. ' +
  'If an amount is unreadable, write "...". Output plain text only, no commentary.';

/** Transcribes a recipe photo and returns the text along with model and token usage. */
export async function transcribePhotoWithUsage(
  imageBase64: string,
  mediaType: string,
  options: TranscribeOptions = {},
): Promise<TranscribeResult> {
  const apiKey = options.apiKey ?? '';
  if (apiKey === '') throw new MissingCredentialsError();
  if (imageBase64 === '') throw new TranscriptionError('No image to read.');
  if (imageBase64.length > 14_000_000) throw new TranscriptionError('That photo is too large.');
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(mediaType)) {
    throw new TranscriptionError('Send a JPEG, PNG, WebP or HEIC photo.');
  }

  const model = options.model ?? DEFAULT_VISION_MODEL;
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxAttempts = Number.isInteger(options.maxAttempts) && (options.maxAttempts as number) >= 1
    ? Math.min(options.maxAttempts as number, 10)
    : 1;
  const maxOutputTokens = Number.isInteger(options.maxOutputTokens) && (options.maxOutputTokens as number) > 0
    ? (options.maxOutputTokens as number)
    : null;
  const requestBody = JSON.stringify({
    ...(options.endpoint?.startsWith('https://openrouter.ai/') ? { reasoning: { enabled: false } } : {}),
    model,
    ...(maxOutputTokens === null
      ? {}
      : { [options.endpoint?.startsWith('https://openrouter.ai/') ? 'max_tokens' : 'max_completion_tokens']: maxOutputTokens }),
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: TRANSCRIBE_PROMPT },
          { type: 'image_url', image_url: { url: `data:${mediaType};base64,${imageBase64}` } },
        ],
      },
    ],
  });
  let response: Response | undefined;
  let attempt = 0;
  while (attempt < maxAttempts) {
    attempt++;
    try {
      response = await fetchImpl(options.endpoint ?? DEFAULT_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(options.timeoutMs ?? 20000),
        body: requestBody,
      });
    } catch (error) {
      if (attempt < maxAttempts) continue;
      throw error;
    }
    if (!response.ok) {
      const status = response.status;
      try { await response.body?.cancel(); } catch { /* Nothing left to drain. */ }
      if (attempt < maxAttempts && (status === 408 || status === 425 || status === 429 || status >= 500)) {
        continue;
      }
      throw new TranscriptionError(`The vision provider answered ${status}.`);
    }
    break;
  }
  if (!response || !response.ok) throw new TranscriptionError('The vision provider did not answer.');
  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
  };
  const usage = {
    promptTokens: tokenCount(payload.usage?.prompt_tokens),
    completionTokens: tokenCount(payload.usage?.completion_tokens),
  };
  const text = payload.choices?.[0]?.message?.content ?? '';
  if (text.trim() === '') {
    // A retried call may have billed earlier attempts; keep usage unknown so the full hold counts.
    throw new TranscriptionError('The photo had no readable recipe text.', attempt === 1 ? usage : undefined);
  }
  return {
    text,
    model,
    usage: attempt === 1 ? usage : { promptTokens: null, completionTokens: null },
  };
}

/** Transcribes a recipe photo. Pass the image as base64 with its media type. */
export async function transcribePhoto(
  imageBase64: string,
  mediaType: string,
  options: TranscribeOptions = {},
): Promise<string> {
  return (await transcribePhotoWithUsage(imageBase64, mediaType, options)).text;
}
