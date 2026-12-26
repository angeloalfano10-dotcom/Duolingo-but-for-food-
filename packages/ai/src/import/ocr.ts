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
  constructor(message: string) {
    super(message);
    this.name = 'TranscriptionError';
  }
}

export interface TranscribeOptions {
  apiKey?: string;
  model?: string;
  endpoint?: string;
  fetchImpl?: typeof fetch;
}

const DEFAULT_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_MODEL = 'gpt-4o-mini';

const TRANSCRIBE_PROMPT =
  'Transcribe every piece of recipe text in this image exactly as written, line by line: ' +
  'the dish name, servings, times, ingredient lines with amounts and units, and the method. ' +
  'Ignore page chrome, page numbers, timestamps and app controls. ' +
  'If an amount is unreadable, write "...". Output plain text only, no commentary.';

/** Transcribes a recipe photo. Pass the image as base64 with its media type. */
export async function transcribePhoto(
  imageBase64: string,
  mediaType: string,
  options: TranscribeOptions = {},
): Promise<string> {
  const apiKey = options.apiKey ?? '';
  if (apiKey === '') throw new MissingCredentialsError();
  if (imageBase64 === '') throw new TranscriptionError('No image to read.');
  if (imageBase64.length > 14_000_000) throw new TranscriptionError('That photo is too large.');
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(mediaType)) {
    throw new TranscriptionError('Send a JPEG, PNG, WebP or HEIC photo.');
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(options.endpoint ?? DEFAULT_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: options.model ?? DEFAULT_MODEL,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: TRANSCRIBE_PROMPT },
            { type: 'image_url', image_url: { url: `data:${mediaType};base64,${imageBase64}` } },
          ],
        },
      ],
    }),
  });
  if (!response.ok) {
    throw new TranscriptionError(`The vision provider answered ${response.status}.`);
  }
  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = payload.choices?.[0]?.message?.content ?? '';
  if (text.trim() === '') throw new TranscriptionError('The photo had no readable recipe text.');
  return text;
}
